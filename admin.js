// Staff backend at /admin: today's sessions, schedule, bookings, balances, and one page per
// booking to check in, mark no-shows, reschedule, take balance payments and track tax invoices.
// Every change is written to the booking's history and copied to Airtable (when configured).
const { LIVE, money, statusInfo } = require("./ops");

module.exports = function mountAdmin(app, x) {
  const { store, CFG, ROOMS, STUDIOS, esc, hhmm, clip, todayBkk, addDays, validDate, newRef, pickAddons, roomPrice,
    checkAdmin, BEAM, beamRequest, siteBase, sync, airtable, gcal, icsToken, peak } = x;

  // ---------------------------------------------------------------- helpers
  const thb = (n) => (n < 0 ? "−฿" : "฿") + Math.abs(Number(n || 0)).toLocaleString("en-US", { maximumFractionDigits: 2 });
  const roomName = (id) => STUDIOS.get(id)?.name.en.replace(/^./, (c) => c.toUpperCase()) || id;
  const addonName = (id) => (CFG.addons || []).find((a) => a.id === id)?.name.en || id;
  const addonsText = (b) => (b.params?.addons?.items || []).map((i) => addonName(i.id) + (i.n > 1 ? " ×" + i.n : "")).join(" · ");
  const fmtDate = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const fmtAt = (iso) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }) : "");
  const time = (b) => `${hhmm(b.start_hour)}–${hhmm(b.start_hour + b.hours)}`;
  const byTime = (a, b) => (a.date + hhmm(a.start_hour) + a.studio).localeCompare(b.date + hhmm(b.start_hour) + b.studio);
  const badge = (b, m) => { const s = statusInfo(b, m); return `<span class="badge" style="--c:${s.color}">${esc(s.label)}</span>`; };
  const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(sel) ? " selected" : ""}>${esc(l)}</option>`).join("");
  const hourOpts = (sel, from = CFG.openHour, to = CFG.closeHour) => opts(Array.from({ length: to - from }, (_, i) => [from + i, hhmm(from + i)]), sel);
  const lenOpts = (sel) => opts(Array.from({ length: CFG.closeHour - CFG.openHour }, (_, i) => [i + 1, `${i + 1} h`]), sel);
  const roomOpts = (sel) => opts(ROOMS.map((r) => [r.id, roomName(r.id)]), sel);
  const METHODS = ["Cash", "Bank transfer", "PromptPay", "Card at studio", "Beam link", "Other"];
  const staff = (req) => req.adminUser || "staff";
  const weekStart = (d) => addDays(d, -((new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7));
  const bkkDate = (iso) => todayBkk(Date.parse(iso));

  // Save extra fields on a booking (params are merged at the top level) and log what happened.
  async function note(b, req, action, detail = "", extra = {}) {
    const history = [...(b.params?.history || []), { at: new Date().toISOString(), by: staff(req), action, detail }];
    await store.mergeParams(b.ref, { ...extra, history });
    const fresh = await store.byRef(b.ref);
    sync(fresh);
    return fresh;
  }

  // POSTs must come from this site (Basic auth is sent automatically, so block cross-site forms).
  app.use("/admin", (req, res, next) => {
    if (req.method !== "POST") return next();
    const from = req.get("origin") || req.get("referer") || "";
    try { if (from && new URL(from).host !== req.get("host")) return res.status(403).send("Blocked: form came from another site"); } catch { return res.status(403).send("Blocked"); }
    next();
  });

  // ---------------------------------------------------------------- layout
  const NAV = [["/admin", "Today"], ["/admin/schedule", "Schedule"], ["/admin/bulk", "Admin booking"], ["/admin/bookings", "Bookings"], ["/admin/balances", "Balances"]];
  const page = (req, title, active, body, flash = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)} · Yaru Studio staff</title><style>
:root{--red:#D12D40;--ink:#1F150B;--mute:#8a8178;--line:#ece6dd;--bg:#faf7f2}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 -apple-system,system-ui,"Segoe UI",sans-serif;color:var(--ink);background:var(--bg)}
a{color:var(--red);text-decoration:none}a:hover{text-decoration:underline}
header{background:var(--ink);color:#F9F3EA;padding:10px 16px;display:flex;gap:16px;align-items:center;flex-wrap:wrap;position:sticky;top:0;z-index:5}
header b{font-size:15px;margin-right:8px}header nav{display:flex;gap:4px;flex-wrap:wrap}
header nav a{color:#F9F3EA;padding:6px 10px;border-radius:999px;opacity:.75}header nav a.on{background:#ffffff1f;opacity:1}
header .new{margin-left:auto;background:var(--red);color:#fff;padding:7px 14px;border-radius:999px;font-weight:600}
main{max-width:1100px;margin:0 auto;padding:20px 16px 60px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 10px}h3{font-size:14px;margin:0 0 8px}
.sub{color:var(--mute);margin:0 0 16px}small,.mute{color:var(--mute)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:16px 0}
.stat{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 14px}.stat b{display:block;font-size:22px}
.box{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:12px}
.cards{display:grid;gap:10px}.card{background:#fff;border:1px solid var(--line);border-left:4px solid var(--c,#ccc);border-radius:10px;padding:12px 14px;display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.card .when{font-weight:700;min-width:105px}.card .who{flex:1;min-width:200px}.card .act{display:flex;gap:6px;flex-wrap:wrap}
.badge{display:inline-block;font-size:12px;font-weight:600;color:var(--c);background:color-mix(in srgb,var(--c) 12%,#fff);border-radius:999px;padding:2px 9px;white-space:nowrap}
table{border-collapse:collapse;width:100%;background:#fff}th,td{border-bottom:1px solid var(--line);padding:8px 10px;text-align:left;vertical-align:top}
th{font-size:12px;color:var(--mute);font-weight:600;background:#fdfbf8}.num{text-align:right;white-space:nowrap}
.wrap{overflow-x:auto;border:1px solid var(--line);border-radius:12px}
.grid td{height:30px;min-width:120px;padding:4px 6px;font-size:12px}.grid .t{width:54px;color:var(--mute)}
.grid td.b{background:color-mix(in srgb,var(--c) 14%,#fff);border-left:3px solid var(--c)}
form.row{display:flex;gap:8px;flex-wrap:wrap;align-items:end}label{display:flex;flex-direction:column;font-size:12px;gap:3px;color:var(--mute)}
input,select,textarea,button{font:inherit;padding:7px 9px;border:1px solid #d9d2c7;border-radius:8px;background:#fff;color:var(--ink)}
textarea{width:100%;min-height:70px}button,.btn{background:var(--ink);color:#fff;border:0;cursor:pointer;border-radius:8px;padding:8px 12px;font-weight:600;display:inline-block}
button.red{background:var(--red)}button.ghost{background:#fff;color:var(--ink);border:1px solid #d9d2c7}button.small{padding:5px 9px;font-size:12px}
.two{display:grid;grid-template-columns:1.2fr 1fr;gap:14px}@media(max-width:820px){.two{grid-template-columns:1fr}}
.flash{background:#e9f6ee;border:1px solid #b7e0c4;padding:10px 14px;border-radius:10px;margin-bottom:14px}.flash.err{background:#fdecee;border-color:#f3b8c0}
.kv{display:grid;grid-template-columns:130px 1fr;gap:4px 12px}.kv dt{color:var(--mute)}.kv dd{margin:0}
.total td{font-weight:700}.due{color:var(--red);font-weight:700}details summary{cursor:pointer;font-weight:600;margin:4px 0}
.empty{color:var(--mute);padding:14px;background:#fff;border:1px dashed var(--line);border-radius:10px}
</style></head><body><header><b>Yaru Studio · staff</b><nav>${NAV.map(([h, l]) => `<a href="${h}"${active === h ? ' class="on"' : ""}>${l}</a>`).join("")}</nav>
<a class="new" href="/admin/new">+ New booking</a></header><main>${flash}${body}</main></body></html>`;
  const flashFrom = (req) => (req.query.ok ? `<div class="flash">${esc(req.query.ok)}</div>` : req.query.err ? `<div class="flash err">${esc(req.query.err)}</div>` : "");

  // One session as a card (Today / Tomorrow lists), with quick actions for today.
  function card(b, quick) {
    const m = money(b);
    const s = statusInfo(b, m);
    const act = quick && ["paid", "confirmed", "conflict"].includes(b.status)
      ? `<div class="act"><form method="post" action="/admin/b/${b.ref}/checkin"><button class="small">Checked in</button></form>
         <form method="post" action="/admin/b/${b.ref}/noshow" onsubmit="return confirm('Mark as no-show? The hours are released and the deposit is kept.')"><button class="small ghost">No-show</button></form></div>` : "";
    return `<div class="card" style="--c:${s.color}"><div class="when">${time(b)}<br><small>${esc(roomName(b.studio))}</small></div>
      <div class="who"><a href="/admin/b/${b.ref}"><b>${esc(b.name)}</b></a> ${badge(b, m)}<br><small>${esc(b.phone || "")}${addonsText(b) ? " · + " + esc(addonsText(b)) : ""}</small></div>
      <div class="num">${m.balance ? `<span class="due">${thb(m.balance)} due</span>` : `<small>${thb(m.total)} paid</small>`}</div>${act}</div>`;
  }
  const cards = (list, quick, empty) => (list.length ? `<div class="cards">${list.map((b) => card(b, quick)).join("")}</div>` : `<div class="empty">${empty}</div>`);

  // PEAK invoice + receipt links for each payment (deposit, balance). Small for the Bookings table.
  const kindName = { deposit: "Deposit", balance: "Balance" };
  const docLink = (d, label) => (d?.code ? (d.link ? `<a href="${esc(d.link)}" target="_blank" rel="noopener">${esc(label || d.code)}</a>` : esc(label || d.code)) : "");
  function peakCell(b) {
    const rows = peak.docsFor(b);
    if (!rows.length) return '<small class="mute">–</small>';
    return rows.map((e) => {
      const d = e.doc;
      const st = !d ? '<small class="mute">not sent</small>' : d.state === "done" ? `${docLink(d.invoice, "Invoice")} · ${docLink(d.receipt, d.receipt?.tax ? "Tax invoice" : "Receipt")}${d.receipt?.draft ? ' <small class="due">draft</small>' : ""}`
        : d.state === "failed" ? '<small class="due">failed</small>' : '<small class="mute">sending…</small>';
      return `<small>${kindName[e.kind]}:</small> ${st}`;
    }).join("<br>");
  }

  function bookingTable(list, empty = "No bookings.") {
    if (!list.length) return `<div class="empty">${empty}</div>`;
    const docs = peak.ready || list.some((b) => b.params?.peak_docs);
    return `<div class="wrap"><table><tr><th>Date</th><th>Time</th><th>Room</th><th>Client</th><th>Status</th><th class="num">Total</th><th class="num">Paid</th><th class="num">Balance</th>${docs ? "<th>PEAK documents</th>" : ""}</tr>${list.map((b) => {
      const m = money(b);
      return `<tr><td>${fmtDate(b.date)}</td><td>${time(b)}</td><td>${esc(roomName(b.studio))}</td>
        <td><a href="/admin/b/${b.ref}"><b>${esc(b.name)}</b></a><br><small>${esc(b.ref)}${b.phone ? " · " + esc(b.phone) : ""}</small></td>
        <td>${badge(b, m)}</td><td class="num">${thb(m.total)}</td><td class="num">${thb(m.paid)}</td><td class="num">${m.balance ? `<span class="due">${thb(m.balance)}</span>` : "–"}</td>${docs ? `<td>${peakCell(b)}</td>` : ""}</tr>`;
    }).join("")}</table></div>`;
  }

  // ---------------------------------------------------------------- Today
  app.get("/admin", checkAdmin, async (req, res) => {
    res.set("Cache-Control", "no-store");
    await store.sweep();
    const all = await store.list();
    const today = todayBkk();
    const live = all.filter((b) => LIVE.includes(b.status));
    const todays = live.filter((b) => b.date === today).sort(byTime);
    const tomorrow = live.filter((b) => b.date === addDays(today, 1)).sort(byTime);
    const week = weekStart(today);
    const collected = all.flatMap((b) => money(b).ledger).filter((e) => e.at && bkkDate(e.at) >= week).reduce((s, e) => s + e.amount, 0);
    const upcoming = live.filter((b) => b.date >= today && b.date <= addDays(today, 6));
    const owed = live.filter((b) => b.date <= today && b.status !== "pending" && money(b).balance > 0);
    const taxes = all.filter((b) => b.params?.invoice?.requested && !b.params.invoice.number && !["cancelled", "expired"].includes(b.status));
    const conflicts = all.filter((b) => b.status === "conflict");
    const holds = live.filter((b) => b.status === "pending");
    const attention = [
      ...conflicts.map((b) => [b, "Paid after the hold ran out and the hours were taken: rebook or refund"]),
      ...owed.map((b) => [b, `Balance not collected: ${thb(money(b).balance)}`]),
      ...taxes.map((b) => [b, "Tax invoice requested"]),
    ];
    const body = `<h1>Today · ${fmtDate(today)}</h1><p class="sub">Everything Fon needs for the day. Tap a name to open the booking.</p>
      <div class="stats">
        <div class="stat"><small>Sessions today</small><b>${todays.length}</b></div>
        <div class="stat"><small>Next 7 days</small><b>${upcoming.length}</b></div>
        <div class="stat"><small>Collected this week</small><b>${thb(collected)}</b></div>
        <div class="stat"><small>Balance to collect (next 7 days)</small><b>${thb(upcoming.reduce((s, b) => s + money(b).balance, 0))}</b></div>
      </div>
      ${attention.length ? `<h2>Needs attention (${attention.length})</h2><div class="wrap"><table>${attention.map(([b, why]) => `<tr><td>${fmtDate(b.date)} ${time(b)}</td><td><a href="/admin/b/${b.ref}"><b>${esc(b.name)}</b></a> <small>${esc(roomName(b.studio))}</small></td><td>${esc(why)}</td></tr>`).join("")}</table></div>` : ""}
      <h2>Today's sessions</h2>${cards(todays, true, "No sessions today.")}
      ${holds.length ? `<h2>Someone is paying right now (${holds.length})</h2><p class="sub">These hours are held until the payment finishes or the hold runs out.</p>${cards(holds, false, "")}` : ""}
      <h2>Tomorrow · ${fmtDate(addDays(today, 1))}</h2>${cards(tomorrow, false, "Nothing booked tomorrow.")}
      <p class="mute" style="margin-top:30px">Storage: ${store.kind} · Payments: ${BEAM.ready ? "Beam " + BEAM.env : "Beam not connected"} · Airtable: ${airtable.ready ? "syncing" : "not connected (add AIRTABLE_TOKEN)"} · Google Calendar: ${gcal.ready ? "syncing" : "not connected"} · <a href="/admin/bookings.csv">Download all bookings (CSV)</a></p>
      ${icsToken() ? `<details class="mute"><summary>Calendar subscribe link (read-only, for phones)</summary><p>In Google or Apple Calendar choose <b>Add calendar → From URL</b> and paste this. Keep it private: anyone with the link can see bookings.</p><input readonly onclick="this.select()" style="width:100%" value="${esc(siteBase(req))}/calendar/${icsToken()}.ics"></details>` : ""}`;
    res.send(page(req, "Today", "/admin", body, flashFrom(req)));
  });

  // ---------------------------------------------------------------- Schedule (day grid)
  app.get("/admin/schedule", checkAdmin, async (req, res) => {
    res.set("Cache-Control", "no-store");
    await store.sweep();
    const date = validDate(clip(req.query.date, 10)) ? req.query.date : todayBkk();
    const day = (await store.list()).filter((b) => b.date === date && [...LIVE, "blocked"].includes(b.status));
    const at = (room, h) => day.find((b) => b.studio === room && h >= b.start_hour && h < b.start_hour + b.hours);
    const rows = [];
    for (let h = CFG.openHour; h < CFG.closeHour; h++) {
      rows.push(`<tr><td class="t">${hhmm(h)}</td>${ROOMS.map((r) => {
        const b = at(r.id, h);
        if (!b) return "<td></td>";
        const s = statusInfo(b);
        const label = b.status === "blocked" ? `Blocked${b.note ? " · " + esc(b.note) : ""}` : `<b>${esc(b.name)}</b><br>${esc(s.label)}`;
        return `<td class="b" style="--c:${s.color}">${h === b.start_hour ? `<a href="/admin/b/${b.ref}" style="color:inherit">${label}</a>` : ""}</td>`;
      }).join("")}</tr>`);
    }
    const body = `<h1>Schedule · ${fmtDate(date)}</h1>
      <form class="row" method="get" style="margin:12px 0"><a class="btn" href="?date=${addDays(date, -1)}">←</a>
        <input type="date" name="date" value="${esc(date)}" onchange="this.form.submit()"><a class="btn" href="?date=${addDays(date, 1)}">→</a>
        <a href="?date=${todayBkk()}">Today</a></form>
      <div class="wrap"><table class="grid"><tr><th></th>${ROOMS.map((r) => `<th>${esc(roomName(r.id))}</th>`).join("")}</tr>${rows.join("")}</table></div>
      <h2>Block hours</h2><p class="sub">For maintenance, internal shoots or anything that isn't a client booking. Blocked hours can't be booked online. To close or book many days at once, use <a href="/admin/bulk">Admin booking</a>. To book a client, use <a href="/admin/new?date=${esc(date)}">New booking</a>.</p>
      <form class="row box" method="post" action="/admin/block">
        <label>Room<select name="studio">${roomOpts()}</select></label><label>Date<input type="date" name="date" value="${esc(date)}" required></label>
        <label>Start<select name="start">${hourOpts(CFG.openHour)}</select></label><label>Length<select name="hours">${lenOpts(1)}</select></label>
        <label style="flex:1">Reason<input name="note" placeholder="e.g. lighting maintenance"></label><button>Block</button></form>`;
    res.send(page(req, "Schedule", "/admin/schedule", body, flashFrom(req)));
  });

  app.post("/admin/block", checkAdmin, async (req, res) => {
    const want = { studio: clip(req.body?.studio, 10), date: clip(req.body?.date, 10), start: Number(req.body?.start), hours: Number(req.body?.hours) };
    if (!STUDIOS.get(want.studio) || !validDate(want.date) || !Number.isInteger(want.start) || !Number.isInteger(want.hours) || want.hours < 1 ||
        want.start < CFG.openHour || want.start + want.hours > CFG.closeHour) return res.redirect(303, `/admin/schedule?err=${encodeURIComponent("Those hours aren't valid.")}`);
    await store.sweep();
    const ok = await store.reserve({
      ref: newRef(), studio: want.studio, date: want.date, start_hour: want.start, hours: want.hours, name: "(blocked)",
      email: null, phone: null, note: clip(req.body?.note, 200), lang: null, amount: 0, status: "blocked", source: "admin",
      beam_env: null, hold_until: null, params: { history: [{ at: new Date().toISOString(), by: staff(req), action: "blocked", detail: "" }] },
    });
    if (ok) sync((await store.list({ fromDate: want.date })).find((b) => b.status === "blocked" && b.studio === want.studio && b.start_hour === want.start && b.date === want.date));
    const to = `/admin/schedule?date=${want.date}&`;
    res.redirect(303, to + (ok ? "ok=Hours blocked." : `err=${encodeURIComponent("Some of those hours are already booked.")}`));
  });

  // ---------------------------------------------------------------- Bookings list + search
  app.get("/admin/bookings", checkAdmin, async (req, res) => {
    res.set("Cache-Control", "no-store");
    await store.sweep();
    const show = ["upcoming", "past", "cancelled", "all"].includes(req.query.show) ? req.query.show : "upcoming";
    const q = clip(req.query.q, 80).toLowerCase();
    const today = todayBkk();
    let list = (await store.list()).filter((b) => b.status !== "blocked" && b.status !== "unblocked" && !(b.status === "expired" && !b.paid_at));
    if (q) list = list.filter((b) => [b.ref, b.name, b.email, b.phone, b.params?.invoice?.company].some((v) => String(v || "").toLowerCase().includes(q)));
    else if (show === "upcoming") list = list.filter((b) => LIVE.includes(b.status) && b.date >= today);
    else if (show === "past") list = list.filter((b) => b.date < today && !["cancelled"].includes(b.status));
    else if (show === "cancelled") list = list.filter((b) => ["cancelled", "no_show", "expired"].includes(b.status));
    list.sort(byTime);
    if (show === "past" || show === "cancelled") list.reverse();
    const tab = (k, l) => `<a class="${show === k && !q ? "btn" : ""}" href="?show=${k}" style="padding:6px 10px">${l}</a>`;
    const body = `<h1>Bookings</h1>
      <form class="row" method="get" style="margin:12px 0 16px"><input name="q" value="${esc(q)}" placeholder="Search name, phone, email, booking no., company" style="flex:1;min-width:240px"><button>Search</button></form>
      <p>${tab("upcoming", "Upcoming")} ${tab("past", "Past")} ${tab("cancelled", "Cancelled & no-shows")} ${tab("all", "All")}</p>
      <p><small><a href="/admin/bookings.csv">Download bookings (CSV)</a> · <a href="/admin/peak.csv">Download PEAK documents (CSV)</a> · <a href="/admin/peak">PEAK setup</a></small></p>
      ${bookingTable(list, q ? "No bookings match that search." : "No bookings here yet.")}`;
    res.send(page(req, "Bookings", "/admin/bookings", body, flashFrom(req)));
  });

  // ---------------------------------------------------------------- Balances
  app.get("/admin/balances", checkAdmin, async (req, res) => {
    res.set("Cache-Control", "no-store");
    await store.sweep();
    const today = todayBkk();
    const list = (await store.list()).filter((b) => LIVE.includes(b.status) && b.status !== "pending" && money(b).balance > 0).sort(byTime);
    const past = list.filter((b) => b.date <= today), next = list.filter((b) => b.date > today);
    const sum = (l) => thb(l.reduce((s, b) => s + money(b).balance, 0));
    const body = `<h1>Balances</h1><p class="sub">Money still to collect. Deposits are paid online; the rest is paid at the studio or with a Beam balance link.</p>
      <div class="stats"><div class="stat"><small>Overdue (session today or earlier)</small><b class="due">${sum(past)}</b></div><div class="stat"><small>Upcoming sessions</small><b>${sum(next)}</b></div></div>
      <h2>Overdue (${past.length})</h2>${bookingTable(past, "Nothing overdue.")}
      <h2>Upcoming (${next.length})</h2>${bookingTable(next, "No upcoming balances.")}`;
    res.send(page(req, "Balances", "/admin/balances", body, flashFrom(req)));
  });

  // ---------------------------------------------------------------- New booking (phone, LINE, walk-in)
  function addonFields(room, chosen = {}) {
    return (CFG.addons || []).filter((a) => !a.hidden).map((a) => {
      const studioOnly = a.studiosOnly ? " <small>(studios only)</small>" : "";
      const free = room && (STUDIOS.get(room)?.included || []).includes(a.id) ? " <small>(included in this room)</small>" : "";
      const unit = { hour: "/h", each: " each", booking: "" }[a.unit] || "";
      const control = a.qty
        ? `<select name="addon_${a.id}">${opts([[0, "–"], ...a.qty.map((n) => [n, "× " + n])], chosen[a.id] || 0)}</select>`
        : `<input type="checkbox" name="addon_${a.id}" value="1"${chosen[a.id] ? " checked" : ""} style="width:auto">`;
      return `<label style="flex-direction:row;align-items:center;gap:8px;color:var(--ink)">${control} ${esc(a.name.en)} · ฿${a.price.toLocaleString()}${unit}${studioOnly}${free}</label>`;
    }).join("");
  }
  const wantedAddons = (body) => Object.fromEntries((CFG.addons || []).map((a) => [a.id, Number(body?.["addon_" + a.id]) || 0]).filter(([, n]) => n));

  app.get("/admin/new", checkAdmin, (req, res) => {
    const date = validDate(clip(req.query.date, 10)) ? req.query.date : todayBkk();
    const body = `<h1>New booking</h1><p class="sub">For bookings made by phone, LINE or walk-in. The hours are taken off the website straight away.</p>
      <form method="post" action="/admin/new" class="two">
        <div class="box"><h3>When & where</h3><div class="row" style="display:flex;gap:8px;flex-wrap:wrap">
          <label>Room<select name="studio">${roomOpts(req.query.studio)}</select></label><label>Date<input type="date" name="date" value="${esc(date)}" required></label>
          <label>Start<select name="start">${hourOpts(10)}</select></label><label>Length<select name="hours">${lenOpts(2)}</select></label></div>
          <h3 style="margin-top:16px">Add-ons</h3><div style="display:grid;gap:6px">${addonFields()}</div></div>
        <div class="box"><h3>Client</h3><div style="display:grid;gap:8px">
          <label>Name<input name="name" required></label><label>Phone<input name="phone" required></label><label>Email (for receipts)<input type="email" name="email"></label>
          <label>Booked via<select name="source">${opts([["line", "LINE"], ["phone", "Phone"], ["walkin", "Walk-in"], ["admin", "Other"]], "line")}</select></label>
          <label>Client note<textarea name="note" placeholder="What are they shooting, guests, special requests"></textarea></label></div>
          <h3 style="margin-top:16px">Price & payment</h3><div style="display:grid;gap:8px">
          <label>Total price (leave empty to use the website price)<input name="total" inputmode="decimal" placeholder="auto"></label>
          <div class="row" style="display:flex;gap:8px;flex-wrap:wrap"><label>Already received (฿)<input name="paid" inputmode="decimal" placeholder="0"></label>
          <label>How<select name="method">${opts(METHODS.map((m) => [m, m]), "Bank transfer")}</select></label></div>
          <button class="red" style="margin-top:6px">Create booking</button></div></div></form>`;
    res.send(page(req, "New booking", "", body, flashFrom(req)));
  });

  app.post("/admin/new", checkAdmin, async (req, res) => {
    const b0 = req.body || {};
    const want = { studio: clip(b0.studio, 10), date: clip(b0.date, 10), start: Number(b0.start), hours: Number(b0.hours) };
    const room = STUDIOS.get(want.studio);
    const name = clip(b0.name, 100), phone = clip(b0.phone, 30).replace(/[^\d+]/g, ""), email = clip(b0.email, 254).toLowerCase();
    const back = (msg) => res.redirect(303, `/admin/new?date=${encodeURIComponent(want.date)}&studio=${encodeURIComponent(want.studio)}&err=${encodeURIComponent(msg)}`);
    if (!room || !validDate(want.date) || !Number.isInteger(want.start) || !Number.isInteger(want.hours) || want.hours < 1 || want.start < CFG.openHour || want.start + want.hours > CFG.closeHour) return back("Check the room, date and hours.");
    if (!name || phone.replace(/\D/g, "").length < 9) return back("Name and a phone number are needed.");
    const picked = pickAddons(room, want.hours, wantedAddons(b0));
    const auto = roomPrice(want.studio, want.date, want.hours) + picked.reduce((s, i) => s + i.fee, 0);
    const override = String(b0.total || "").trim() === "" ? null : Number(String(b0.total).replace(/[^\d.]/g, ""));
    const total = Number.isFinite(override) && override >= 0 ? override : auto;
    const paidNow = Number(String(b0.paid || "").replace(/[^\d.]/g, "")) || 0;
    const ref = newRef();
    const at = new Date().toISOString();
    const params = {
      addons: { items: picked.map(({ id, n, fee }) => ({ id, n, fee })) },
      payment: { total_thb: total, deposit_thb: 0, balance_thb: total, deposit_rate: CFG.depositRate, ...(total !== auto ? { list_price_thb: auto } : {}) },
      payments: paidNow > 0 ? [{ id: `${ref}-P1`, type: paidNow >= total ? "balance" : "deposit", amount: paidNow, method: clip(b0.method, 30) || "Other", at, by: staff(req) }] : [],
      history: [{ at, by: staff(req), action: "created", detail: `by ${staff(req)} (${clip(b0.source, 10) || "staff"})${total !== auto ? `, price set to ${thb(total)} (website price ${thb(auto)})` : ""}` }],
    };
    await store.sweep();
    const ok = await store.reserve({
      ref, studio: want.studio, date: want.date, start_hour: want.start, hours: want.hours, name, email: email || null, phone,
      note: clip(b0.note, 500), lang: "en", amount: 0, status: "confirmed", source: ["line", "phone", "walkin"].includes(b0.source) ? b0.source : "admin",
      beam_env: null, hold_until: null, params,
    });
    if (!ok) return back("Some of those hours are already booked. Check the schedule.");
    sync(await store.byRef(ref));
    res.redirect(303, `/admin/b/${ref}?ok=${encodeURIComponent("Booking created.")}`);
  });

  // ---------------------------------------------------------------- PEAK box on a booking
  // Tax invoices made in PEAK for this booking, with links to open / download them.
  function taxDocs(b) {
    const list = peak.docsFor(b).filter((e) => e.doc?.state === "done" && e.doc.receipt?.tax);
    if (!list.length) return "";
    return `<table style="margin-top:10px">${list.map((e) => { const r = e.doc.receipt; return `<tr><td><b>${kindName[e.kind]}</b><br><small>${thb(e.amount)}</small></td><td>${esc(r.code || "")}${r.draft ? ' <small class="due">draft</small>' : ' <small class="ok">approved</small>'}<br>
      ${r.link ? `<a href="${esc(r.link)}" target="_blank" rel="noopener">Open</a>` : ""}${r.view && r.view !== r.link ? ` · <a href="${esc(r.view)}" target="_blank" rel="noopener">Download PDF</a>` : ""}</td></tr>`; }).join("")}</table>
      <p class="mute" style="margin:6px 0 0">Download, stamp/sign if needed, and email it to the client.</p>`;
  }
  // What "Save & generate tax invoice" will do, for the confirm box.
  function taxConfirm(b) {
    const rows = peak.docsFor(b);
    if (!rows.length) return "There are no payments yet. The tax invoice will be made when the client pays. Save the details?";
    const plain = rows.filter((e) => e.doc?.state === "done" && !e.doc.receipt?.tax).map((e) => e.doc.receipt?.code).filter(Boolean);
    return `Make the tax invoice in PEAK for this booking?${plain.length ? `\n\nThe plain receipt${plain.length > 1 ? "s" : ""} ${plain.join(", ")} (and ${plain.length > 1 ? "their invoices" : "its invoice"}) will be voided in PEAK and replaced with a tax invoice.` : ""}`;
  }

  function peakBox(b) {
    const rows = peak.docsFor(b);
    if (!peak.ready && !b.params?.peak_docs) return "";
    const btn = (label) => `<form method="post" action="/admin/b/${b.ref}/peak" style="display:inline"><button class="small ghost">${label}</button></form>`;
    const body = rows.length ? `<table>${rows.map((e) => {
      const d = e.doc;
      const docs = d?.state === "done" ? `Invoice ${docLink(d.invoice)}<br>${d.receipt?.tax ? "Receipt / tax invoice" : "Receipt"} ${docLink(d.receipt)}${d.receipt?.draft ? '<br><small class="due">Draft: check the client’s details in the Tax invoice box, then press “Save & generate tax invoice” to approve it.</small>' : ""}`
        : d?.state === "failed" ? `<span class="due">Failed</span><br><small>${esc(d.error || "")}</small>${d.invoice?.code ? `<br><small>Invoice ${docLink(d.invoice)} made, receipt missing</small>` : ""}`
        : d ? '<small class="mute">Sending to PEAK…</small>' : '<small class="mute">Not sent to PEAK</small>';
      return `<tr><td><b>${kindName[e.kind]}</b><br><small>${thb(e.amount)} · ${esc(e.method || "")}</small></td><td>${docs}</td></tr>`;
    }).join("")}</table>` : '<p class="mute">No payments yet. Documents are made in PEAK when the deposit and the balance are paid.</p>';
    const missing = rows.some((e) => e.doc?.state !== "done");
    return `<div class="box"><h3>PEAK documents</h3>${body}${peak.ready && missing && rows.length ? `<p style="margin:10px 0 0">${btn(rows.some((e) => e.doc?.state === "failed") ? "Try again" : "Create in PEAK now")}</p>` : ""}
      ${peak.ready ? "" : '<p class="mute">PEAK isn\'t connected on this server.</p>'}</div>`;
  }

  // ---------------------------------------------------------------- One booking
  app.get("/admin/b/:ref", checkAdmin, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const b = await store.byRef(clip(req.params.ref, 20));
    if (!b) return res.status(404).send(page(req, "Not found", "", `<h1>Booking not found</h1><p><a href="/admin/bookings">Back to bookings</a></p>`));
    const m = money(b);
    const inv = b.params?.invoice || {};
    const live = LIVE.includes(b.status);
    const items = b.params?.addons?.items || [];
    const links = b.params?.balance_links || [];
    const kv = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : "");
    const action = (a, label, cls = "", confirmMsg = "") => `<form method="post" action="/admin/b/${b.ref}/${a}"${confirmMsg ? ` onsubmit="return confirm('${esc(confirmMsg)}')"` : ""} style="display:inline"><button class="${cls}">${label}</button></form>`;

    const session = b.status === "blocked"
      ? action("cancel", "Unblock these hours", "red", "Unblock these hours?")
      : live
        ? `<div style="display:flex;gap:8px;flex-wrap:wrap">${b.status !== "completed" && b.status !== "pending" ? action("checkin", "Checked in") : ""}
           ${["paid", "confirmed", "conflict"].includes(b.status) ? action("noshow", "No-show", "ghost", "Mark as no-show? The hours are released and the deposit is kept (non-refundable).") : ""}
           ${action("cancel", "Cancel booking", "ghost", "Cancel this booking and free the hours? The deposit is non-refundable. Any refund is done in Beam.")}</div>
           <details style="margin-top:14px"><summary>Reschedule (moved ${b.params?.rescheduled || 0}×, limit 3)</summary><form method="post" action="/admin/b/${b.ref}/move" class="row" style="margin-top:8px">
             <label>Room<select name="studio">${roomOpts(b.studio)}</select></label><label>Date<input type="date" name="date" value="${esc(b.date)}" required></label>
             <label>Start<select name="start">${hourOpts(b.start_hour)}</select></label><label>Length<select name="hours">${lenOpts(b.hours)}</select></label>
             <label style="flex-direction:row;align-items:center;gap:6px;color:var(--ink)"><input type="checkbox" name="reprice" value="1" checked style="width:auto"> Update the price for the new time</label>
             ${(b.params?.rescheduled || 0) >= 3 ? `<label style="flex-direction:row;align-items:center;gap:6px;color:var(--red)"><input type="checkbox" name="override" value="1" style="width:auto"> Allow anyway (already moved 3 times)</label>` : ""}
             <button>Move booking</button></form></details>`
        : ["cancelled", "no_show"].includes(b.status) ? action("restore", "Restore this booking", "ghost", "Put this booking back on the schedule (if the hours are still free)?") : "";

    const ledgerRows = m.ledger.map((e) => `<tr><td>${fmtAt(e.at)}</td><td>${esc({ deposit: "Deposit", balance: "Balance", refund: "Refund", other: "Other" }[e.type] || e.type)}${e.online ? " <small>(online)</small>" : ""}</td><td>${esc(e.method || "")}${e.note ? `<br><small>${esc(e.note)}</small>` : ""}${e.by ? `<br><small>by ${esc(e.by)}</small>` : ""}</td><td class="num">${thb(e.amount)}</td></tr>`).join("");
    const body = `<p><a href="/admin/bookings">← Bookings</a></p>
      <h1>${esc(b.name)} ${badge(b, m)}</h1><p class="sub">${esc(roomName(b.studio))} · ${fmtDate(b.date)} · ${time(b)} (${b.hours} h) · ${esc(b.ref)}</p>
      <div class="two"><div>
        <div class="box"><h3>Money</h3><table>
          <tr><td>${esc(roomName(b.studio))} · ${b.hours} h</td><td class="num">${thb(m.room)}</td></tr>
          ${items.map((i) => `<tr><td>${esc(addonName(i.id))}${i.n > 1 ? " ×" + i.n : ""}</td><td class="num">${i.fee ? thb(i.fee) : "included"}</td></tr>`).join("")}
          <tr class="total"><td>Total</td><td class="num">${thb(m.total)}</td></tr></table>
          <h3 style="margin-top:14px">Payments</h3>${m.ledger.length ? `<table>${ledgerRows}<tr class="total"><td colspan="3">Paid so far</td><td class="num">${thb(m.paid)}</td></tr></table>` : `<p class="mute">Nothing paid yet.</p>`}
          <p style="font-size:16px;margin:12px 0 4px">Balance due: <b class="${m.balance ? "due" : ""}">${thb(m.balance)}</b></p>
          ${m.balance ? `<details open><summary>Record a payment</summary><form method="post" action="/admin/b/${b.ref}/pay" class="row" style="margin-top:8px">
              <label>Amount (฿)<input name="amount" value="${m.balance}" inputmode="decimal" required style="width:110px"></label>
              <label>Type<select name="type">${opts([["balance", "Balance"], ["deposit", "Deposit"], ["other", "Other"]], "balance")}</select></label>
              <label>How<select name="method">${opts(METHODS.map((x) => [x, x]), "Cash")}</select></label>
              <label style="flex:1">Note<input name="note" placeholder="optional"></label><button>Save payment</button></form></details>
            <details${links.length ? " open" : ""}><summary>Send a Beam payment link for the balance</summary>
              ${links.map((l) => `<p><small>${fmtAt(l.created_at)} · ${thb(l.amount_thb)} · <b>${esc(l.status)}</b></small><br>${l.status === "open" ? `<input readonly value="${esc(l.url)}" onclick="this.select()" style="width:100%">` : ""}</p>`).join("")}
              ${BEAM.ready ? action("link", `Create link for ${thb(m.balance)}`) + `<p class="mute">Send it to the client on LINE. It's marked paid here automatically.</p>` : `<p class="mute">Beam isn't connected on this server yet, so links can't be made here. Record the payment by hand instead.</p>`}</details>` : ""}
          <details><summary>Change the total price</summary><form method="post" action="/admin/b/${b.ref}/total" class="row" style="margin-top:8px">
            <label>New total (฿)<input name="total" value="${m.total}" inputmode="decimal" required style="width:120px"></label><label style="flex:1">Reason<input name="reason" placeholder="e.g. 10% returning-client discount" required></label><button>Save</button></form></details>
          ${m.paid > 0 ? `<details><summary>Record a refund</summary><p class="mute">Deposits are non-refundable. Only use this when a refund was made outside Beam (Beam refunds show up here by themselves).</p><form method="post" action="/admin/b/${b.ref}/pay" class="row">
            <input type="hidden" name="type" value="refund"><label>Amount refunded (฿)<input name="amount" inputmode="decimal" required style="width:110px"></label>
            <label>How<select name="method">${opts(METHODS.map((x) => [x, x]), "Bank transfer")}</select></label><label style="flex:1">Reason<input name="note" required></label><button class="red">Save refund</button></form></details>` : ""}
        </div>
        <div class="box"><h3>Session</h3>${session || '<p class="mute">Nothing to do.</p>'}</div>
      </div><div>
        ${peakBox(b)}
        <div class="box"><h3>Client</h3><dl class="kv">
          ${kv("Name", esc(b.name))}${kv("Phone", b.phone ? `<a href="tel:${esc(b.phone)}">${esc(b.phone)}</a>` : "")}${kv("Email", b.email ? `<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>` : "")}
          ${kv("Booked via", esc({ web: "Website", line: "LINE", phone: "Phone", walkin: "Walk-in", admin: "Staff", tablet: b.params?.staff ? "Tablet (staff, free)" : "Tablet" }[b.source] || b.source))}${kv("Booked on", fmtAt(b.created_at))}
          ${kv("Their note", b.note ? `“${esc(b.note)}”` : "")}</dl></div>
        <div class="box"><h3>Tax invoice</h3><form method="post" action="/admin/b/${b.ref}/invoice" style="display:grid;gap:8px">
          <label style="flex-direction:row;align-items:center;gap:6px;color:var(--ink)"><input type="checkbox" name="requested" value="1"${inv.requested ? " checked" : ""} style="width:auto"> Client asked for a tax invoice</label>
          ${inv.from === "checkout" ? `<p class="mute" style="margin:0">Asked for at checkout${inv.requested_at ? " " + fmtAt(inv.requested_at) : ""}. Receipts for this booking are made in PEAK as draft tax invoices. Check the details below, then press “Save & generate tax invoice” to approve and download.</p>` : ""}
          <label>Issue to<select name="kind"><option value="company"${inv.kind !== "person" ? " selected" : ""}>Company</option><option value="person"${inv.kind === "person" ? " selected" : ""}>Individual</option></select></label>
          <label>Company name / full name<input name="company" value="${esc(inv.company || "")}"></label><label>Tax ID (13 digits)<input name="tax_id" value="${esc(inv.tax_id || "")}"></label>
          <label>Branch (head office = 00000)<input name="branch" value="${esc(inv.branch || "")}" placeholder="00000"></label>
          <label>Address<textarea name="address">${esc(inv.address || "")}</textarea></label>
          <label>Tax invoice number${peak.ready ? " (filled in for you when PEAK makes it)" : " (fill in once issued)"}<input name="number" value="${esc(inv.number || "")}" placeholder="e.g. RE-202612-0001"></label>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="ghost">Save</button>${peak.ready ? `<button formaction="/admin/b/${b.ref}/taxinvoice" onclick="return confirm(${esc(JSON.stringify(taxConfirm(b)))})">Save &amp; generate tax invoice</button>` : ""}</div></form>
          ${taxDocs(b)}</div>
        <div class="box"><h3>Staff notes</h3><form method="post" action="/admin/b/${b.ref}/notes"><textarea name="staff_note" placeholder="Only staff see this">${esc(b.params?.staff_note || "")}</textarea><button style="margin-top:6px">Save notes</button></form></div>
        <div class="box"><h3>History</h3>${(b.params?.history || []).length ? `<table>${b.params.history.slice().reverse().map((h) => `<tr><td><small>${fmtAt(h.at)}</small></td><td><b>${esc(h.action)}</b> ${esc(h.detail || "")}<br><small>${esc(h.by || "")}</small></td></tr>`).join("")}</table>` : '<p class="mute">No staff changes yet.</p>'}
          ${b.paid_at ? `<p class="mute">Deposit paid online ${fmtAt(b.paid_at)}${b.payment_method ? " by " + esc(b.payment_method) : ""}.</p>` : ""}</div>
      </div></div>`;
    res.send(page(req, b.name, "", body, flashFrom(req)));
  });

  // ---------------------------------------------------------------- Booking actions
  const done = (res, b, msg, err) => res.redirect(303, `/admin/b/${b.ref}?${err ? "err" : "ok"}=${encodeURIComponent(msg)}`);
  const amountOf = (v) => Number(String(v || "").replace(/[^\d.]/g, ""));

  app.post("/admin/b/:ref/:action", checkAdmin, async (req, res) => {
    const b = await store.byRef(clip(req.params.ref, 20));
    if (!b) return res.status(404).send("Not found");
    const body = req.body || {};
    const live = LIVE.includes(b.status);
    switch (req.params.action) {
      case "checkin": {
        if (!["paid", "confirmed", "conflict"].includes(b.status)) return done(res, b, "This booking can't be checked in.", true);
        await store.update(b.ref, { status: "completed" });
        const fresh = await note(await store.byRef(b.ref), req, "checked in", "", { checked_in_at: new Date().toISOString(), prev_status: b.status });
        const due = money(fresh).balance;
        return done(res, b, due ? `Checked in. Collect the balance: ${thb(due)}.` : "Checked in. Fully paid.");
      }
      case "noshow": {
        if (!["paid", "confirmed", "conflict"].includes(b.status)) return done(res, b, "Only bookings that haven't checked in can be marked as no-show.", true);
        await store.release(b.ref, "no_show");
        await note(await store.byRef(b.ref), req, "no-show", "hours released, deposit kept", { prev_status: b.status });
        return done(res, b, "Marked as no-show. The hours are free again.");
      }
      case "cancel": {
        const blocked = b.status === "blocked";
        if (!blocked && !live) return done(res, b, "This booking is already closed.", true);
        await store.release(b.ref, blocked ? "unblocked" : "cancelled");
        await note(await store.byRef(b.ref), req, blocked ? "unblocked" : "cancelled", "", { prev_status: b.status });
        if (blocked) return res.redirect(303, `/admin/schedule?date=${b.date}&ok=Unblocked.`);
        return done(res, b, "Cancelled. The hours are free again. Refunds (if any) are done in Beam.");
      }
      case "restore": {
        if (!["cancelled", "no_show"].includes(b.status)) return done(res, b, "Nothing to restore.", true);
        const ok = await store.move(b.ref, { studio: b.studio, date: b.date, start_hour: b.start_hour, hours: b.hours });
        if (!ok) return done(res, b, "Those hours have been booked by someone else. Reschedule it instead.", true);
        const back = LIVE.includes(b.params?.prev_status) ? b.params.prev_status : "confirmed";
        await store.update(b.ref, { status: back });
        await note(await store.byRef(b.ref), req, "restored", "");
        return done(res, b, "Booking restored.");
      }
      case "move": {
        if (!live) return done(res, b, "Only active bookings can be moved.", true);
        const to = { studio: clip(body.studio, 10), date: clip(body.date, 10), start_hour: Number(body.start), hours: Number(body.hours) };
        const room = STUDIOS.get(to.studio);
        if (!room || !validDate(to.date) || !Number.isInteger(to.start_hour) || !Number.isInteger(to.hours) || to.hours < 1 || to.start_hour < CFG.openHour || to.start_hour + to.hours > CFG.closeHour) return done(res, b, "Check the new room, date and hours.", true);
        // Policy: up to 3 reschedules per booking (shown to customers in the FAQ and at checkout).
        const moves = b.params?.rescheduled || 0;
        if (moves >= 3 && body.override !== "1") return done(res, b, "This booking has already been rescheduled 3 times, the most allowed. Tick \"Allow anyway\" to move it regardless.", true);
        if (!(await store.move(b.ref, to))) return done(res, b, "Some of those hours are already booked. Check the schedule.", true);
        const from = `${roomName(b.studio)} ${fmtDate(b.date)} ${time(b)}`;
        const extra = {};
        let detail = `from ${from} to ${roomName(to.studio)} ${fmtDate(to.date)} ${hhmm(to.start_hour)}–${hhmm(to.start_hour + to.hours)}`;
        if (body.reprice) {
          const wanted = Object.fromEntries((b.params?.addons?.items || []).map((i) => [i.id, i.n]));
          const picked = pickAddons(room, to.hours, wanted);
          const total = roomPrice(to.studio, to.date, to.hours) + picked.reduce((s, i) => s + i.fee, 0);
          const old = money(b).total;
          extra.addons = { items: picked.map(({ id, n, fee }) => ({ id, n, fee })) };
          extra.payment = { ...(b.params?.payment || {}), total_thb: total };
          if (total !== old) detail += `; price ${thb(old)} → ${thb(total)}`;
        }
        await note(await store.byRef(b.ref), req, "rescheduled", detail, { ...extra, rescheduled: (b.params?.rescheduled || 0) + 1 });
        return done(res, b, `Booking moved (${moves + 1}× so far, limit 3).`);
      }
      case "pay": {
        const type = ["balance", "deposit", "other", "refund"].includes(body.type) ? body.type : "other";
        let amount = amountOf(body.amount);
        if (!(amount > 0)) return done(res, b, "Enter an amount.", true);
        if (type === "refund") amount = -amount;
        const list = b.params?.payments || [];
        const entry = { id: `${b.ref}-P${list.length + 1}`, type, amount, method: clip(body.method, 30) || "Other", note: clip(body.note, 200), at: new Date().toISOString(), by: staff(req) };
        const fresh = await note(b, req, type === "refund" ? "refund recorded" : "payment recorded", `${thb(amount)} ${entry.method}`, { payments: [...list, entry] });
        const due = money(fresh).balance;
        return done(res, b, type === "refund" ? "Refund saved." : due ? `Payment saved. Still due: ${thb(due)}.` : "Payment saved. Fully paid.");
      }
      case "link": {
        const due = money(b).balance;
        if (!BEAM.ready) return done(res, b, "Beam isn't connected on this server.", true);
        if (!(due > 0)) return done(res, b, "Nothing left to pay.", true);
        const links = b.params?.balance_links || [];
        const refId = `${b.ref}-B${links.length + 1}`;
        const expires = new Date(Date.now() + 7 * 864e5);
        try {
          const link = await beamRequest("POST", "/api/v1/payment-links", {
            order: {
              currency: "THB", netAmount: Math.round(due * 100), referenceId: refId,
              description: `Yaru Studio – balance – ${roomName(b.studio)} – ${b.date} ${time(b)}`,
              orderItems: [{ itemName: `Balance · ${roomName(b.studio)} · ${b.date} ${time(b)}`, price: Math.round(due * 100), quantity: 1, productId: b.studio }],
            },
            linkSettings: { card: { isEnabled: true }, qrPromptPay: { isEnabled: true }, eWallets: { isEnabled: true }, mobileBanking: { isEnabled: true }, cardInstallments: { isEnabled: false }, buyNowPayLater: { isEnabled: false } },
            redirectUrl: `${siteBase(req)}/booking?ref=${b.ref}`,
            expiresAt: expires.toISOString(),
          }, refId);
          await note(b, req, "balance link created", thb(due), { balance_links: [...links.map((l) => (l.status === "open" ? { ...l, status: "replaced" } : l)), { id: link.id, url: link.url, ref_id: refId, amount_thb: due, status: "open", created_at: new Date().toISOString(), expires_at: expires.toISOString() }] });
          return done(res, b, "Payment link created. Copy it and send it on LINE.");
        } catch (e) {
          console.error(`[admin] ${b.ref} balance link failed:`, e.message);
          return done(res, b, "Beam couldn't make the link. Try again, or record the payment by hand.", true);
        }
      }
      case "total": {
        const total = amountOf(body.total);
        const reason = clip(body.reason, 200);
        if (!(total >= 0) || String(body.total || "").trim() === "") return done(res, b, "Enter the new total.", true);
        if (!reason) return done(res, b, "Add a reason for the change.", true);
        const old = money(b).total;
        await note(b, req, "price changed", `${thb(old)} → ${thb(total)}: ${reason}`, { payment: { ...(b.params?.payment || {}), total_thb: total, list_price_thb: b.params?.payment?.list_price_thb ?? old } });
        return done(res, b, "Total updated.");
      }
      case "invoice":
      case "taxinvoice": {
        const gen = req.params.action === "taxinvoice"; // "Save & generate tax invoice"
        const was = b.params?.invoice || {};
        const inv = { ...was, requested: gen || Boolean(body.requested), kind: body.kind === "person" ? "person" : "company", company: clip(body.company, 200), tax_id: clip(body.tax_id, 30).replace(/\D/g, ""),
          branch: body.kind === "person" ? "" : clip(body.branch, 5).replace(/\D/g, ""), address: clip(body.address, 500), number: clip(body.number, 40) };
        if (inv.number && !was.number) inv.issued_at = new Date().toISOString();
        else if (was.issued_at) inv.issued_at = was.issued_at;
        if (!gen) {
          await note(b, req, "tax invoice", inv.number && !was.number ? `issued ${inv.number}` : "details updated", { invoice: inv });
          return done(res, b, "Tax invoice details saved.");
        }
        if (!peak.ready) return done(res, b, "PEAK isn't connected on this server, so the tax invoice can't be made from here.", true);
        if (!inv.company || inv.tax_id.length !== 13 || !inv.address) return done(res, b, "Fill in the name, the 13-digit tax ID and the address first.", true);
        await note(b, req, "tax invoice", "details updated", { invoice: inv });
        try {
          const made = await peak.issueTaxInvoice(b.ref);
          const codes = made.map((x) => x.code).filter(Boolean).join(", ");
          const fresh = await store.byRef(b.ref);
          await note(fresh, req, "tax invoice", `issued in PEAK: ${codes}`, { invoice: { ...fresh.params.invoice, number: codes, issued_at: fresh.params.invoice?.issued_at || new Date().toISOString() } });
          return done(res, b, `Tax invoice ready in PEAK: ${codes}. Download it below.`);
        } catch (err) {
          return done(res, b, String(err.message || err).slice(0, 300), true);
        }
      }
      case "peak": {
        if (!peak.ready) return done(res, b, "PEAK isn't connected on this server.", true);
        await peak.sync(b, { force: true });
        const after = peak.docsFor(await store.byRef(b.ref));
        const bad = after.find((e) => e.doc?.state === "failed");
        return done(res, b, bad ? `PEAK: ${bad.doc.error}` : "Documents created in PEAK.", Boolean(bad));
      }
      case "notes": {
        await note(b, req, "notes updated", "", { staff_note: clip(body.staff_note, 2000) });
        return done(res, b, "Notes saved.");
      }
      default:
        return res.status(404).send("Unknown action");
    }
  });

  // ---------------------------------------------------------------- CSV + Airtable resync
  app.get("/admin/bookings.csv", checkAdmin, async (_req, res) => {
    const cols = ["ref", "status", "room", "date", "start", "end", "hours", "name", "email", "phone", "note", "total_thb", "paid_thb", "balance_due_thb", "add_ons", "payment_method", "source", "tax_invoice_company", "tax_id", "invoice_no", "staff_note", "created_at", "paid_at"];
    const rows = (await store.list()).filter((b) => !(b.status === "expired" && !b.paid_at)).map((b) => {
      const m = money(b);
      return { ...b, status: statusInfo(b, m).label, room: roomName(b.studio), start: hhmm(b.start_hour), end: hhmm(b.start_hour + b.hours),
        total_thb: m.total, paid_thb: m.paid, balance_due_thb: m.balance, add_ons: addonsText(b), tax_invoice_company: b.params?.invoice?.company,
        tax_id: b.params?.invoice?.tax_id, invoice_no: b.params?.invoice?.number, staff_note: b.params?.staff_note };
    });
    res.set("Content-Type", "text/csv; charset=utf-8").set("Content-Disposition", 'attachment; filename="yaru-studio-bookings.csv"');
    res.send("﻿" + [cols.join(","), ...rows.map((r) => cols.map((c) => x.csvCell(r[c])).join(","))].join("\n"));
  });

  // Every PEAK document, one row per payment, for the accountant.
  app.get("/admin/peak.csv", checkAdmin, async (_req, res) => {
    const cols = ["payment_date", "booking", "client", "room", "session_date", "type", "amount_thb", "method", "invoice_no", "invoice_pdf", "receipt_no", "receipt_pdf", "status", "error"];
    const rows = [];
    for (const b of await store.list()) {
      for (const e of peak.docsFor(b)) {
        const d = e.doc || {};
        rows.push({ payment_date: todayBkk(Date.parse(e.at)), booking: b.ref, client: b.name, room: roomName(b.studio), session_date: b.date, type: kindName[e.kind], amount_thb: e.amount,
          method: e.method, invoice_no: d.invoice?.code, invoice_pdf: d.invoice?.link, receipt_no: d.receipt?.code, receipt_pdf: d.receipt?.link,
          status: d.state === "done" ? "done" : d.state || "not sent", error: d.error });
      }
    }
    rows.sort((a, c) => String(c.payment_date).localeCompare(String(a.payment_date)));
    res.set("Content-Type", "text/csv; charset=utf-8").set("Content-Disposition", 'attachment; filename="yaru-studio-peak-documents.csv"');
    res.send("\ufeff" + [cols.join(","), ...rows.map((r) => cols.map((c) => x.csvCell(r[c])).join(","))].join("\n"));
  });

  // Setup check: is PEAK connected, which settings are in use, and the payment method codes to put in Replit Secrets.
  app.get("/admin/peak", checkAdmin, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const s = peak.setup();
    let methods = "";
    if (peak.ready) {
      try {
        const list = await peak.paymentMethods();
        methods = list.length ? `<div class="wrap"><table><tr><th>Code</th><th>Name</th><th>Bank / account</th></tr>${list.map((m) => `<tr><td><b>${esc(m.code)}</b></td><td>${esc(m.name)}</td><td>${esc([m.bankName, m.accountNumber].filter(Boolean).join(" · "))}</td></tr>`).join("")}</table></div>` : '<p class="mute">PEAK returned no payment methods.</p>';
      } catch (e) { methods = `<div class="flash err">Couldn't reach PEAK: ${esc(e.message)}</div>`; }
    }
    const row = (k, v) => `<tr><td>${k}</td><td>${v || '<span class="due">not set</span>'}</td></tr>`;
    const body = `<p><a href="/admin/bookings">← Bookings</a></p><h1>PEAK</h1>
      <p class="sub">Each paid deposit and balance gets an invoice and a receipt in PEAK. If the client asked for a tax invoice (at checkout, or you ticked it on the booking with their details), the receipt is made as a <b>draft tax invoice</b> for you to check, approve and send in PEAK; otherwise it's a plain receipt, approved straight away. Prices include VAT${s.vat ? " (7% is worked out inside the price)" : " — VAT is OFF"}.</p>
      <div class="box"><h3>Status</h3><table>${row("Connected", peak.ready ? `yes (${s.env})` : "")}${row("Payments sent from", esc(s.from.slice(0, 10)))}
        ${row("Receipt is a tax invoice", s.taxInvoice ? "yes" : "no")}${row("Beam payments → PEAK_PAY_BEAM", esc(s.pay.beam))}${row("Cash → PEAK_PAY_CASH", esc(s.pay.cash) || (s.pay.bank ? `<small class="mute">uses PEAK_PAY_BANK</small>` : ""))}
        ${row("Transfer / PromptPay → PEAK_PAY_BANK", esc(s.pay.bank))}${row("Card at studio → PEAK_PAY_CARD", esc(s.pay.card) || (s.pay.bank ? `<small class="mute">uses PEAK_PAY_BANK</small>` : ""))}
        ${row("Revenue account (optional)", esc(s.account) || '<small class="mute">PEAK default</small>')}${row("Product code (optional)", esc(s.product) || '<small class="mute">none</small>')}</table></div>
      ${peak.ready ? `<h2>Payment methods in your PEAK account</h2><p class="sub">Put the right codes into Replit Secrets (PEAK_PAY_BEAM, PEAK_PAY_CASH, PEAK_PAY_BANK, PEAK_PAY_CARD), then republish.</p>${methods}`
        : `<div class="box"><h3>To connect</h3><p>Add these in Replit → Secrets, then republish: <b>PEAK_CONNECT_ID</b>, <b>PEAK_PASSWORD</b>, <b>PEAK_USER_TOKEN</b> (from PEAK), and <b>PEAK_PAY_BEAM</b>. PEAK_PASSWORD is the connect key/password PEAK emails you; the User Token comes from PEAK → Settings → Connect Apps Setting → Connect Non-Partner App.</p></div>`}
      <p><a href="/admin/peak.csv">Download all PEAK documents (CSV)</a></p>`;
    res.send(page(req, "PEAK", "", body, flashFrom(req)));
  });

  app.post("/admin/airtable/resync", checkAdmin, async (_req, res) => {
    if (!airtable.ready) return res.redirect(303, "/admin?err=Airtable isn't connected.");
    const all = await store.list();
    all.forEach((b) => sync(b));
    res.redirect(303, `/admin?ok=${encodeURIComponent(`Sending ${all.length} bookings to Airtable in the background.`)}`);
  });

  require("./bulk")(app, { ...x, page, flashFrom, staff, roomName, fmtDate });

  return { addonName };
};
