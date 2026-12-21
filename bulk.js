// Staff "Admin booking" page at /admin/bulk: close or book many days at once.
// Type a sentence ("we're closed from the 24th, open again Jan 4th") or fill the form, check the
// preview, then confirm. Everything made in one go shares a set id, so a whole set can be removed later.
const { LIVE } = require("./ops");

// ---------------------------------------------------------------- sentence → plan
const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  "ม.ค.": 1, "มกราคม": 1, "ก.พ.": 2, "กุมภาพันธ์": 2, "มี.ค.": 3, "มีนาคม": 3, "เม.ย.": 4, "เมษายน": 4, "พ.ค.": 5, "พฤษภาคม": 5,
  "มิ.ย.": 6, "มิถุนายน": 6, "ก.ค.": 7, "กรกฎาคม": 7, "ส.ค.": 8, "สิงหาคม": 8, "ก.ย.": 9, "กันยายน": 9, "ต.ค.": 10, "ตุลาคม": 10,
  "พ.ย.": 11, "พฤศจิกายน": 11, "ธ.ค.": 12, "ธันวาคม": 12,
};
const MON = Object.keys(MONTHS).sort((a, b) => b.length - a.length).map((k) => k.replace(/\./g, "\\.")).join("|");
const DAYS = [
  [0, /\b(sun(day)?s?)\b|อาทิตย์/], [1, /\b(mon(day)?s?)\b|จันทร์/], [2, /\b(tue(s(day)?)?s?)\b|อังคาร/], [3, /\b(wed(nesday)?s?)\b|พุธ/],
  [4, /\b(thu(r(s(day)?)?)?s?)\b|พฤหัส/], [5, /\b(fri(day)?s?)\b|ศุกร์/], [6, /\b(sat(urday)?s?)\b|เสาร์/],
];
const iso = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const realDate = (y, m, d) => { const s = iso(y, m, d); return new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s; };
const shift = (date, n) => new Date(Date.parse(date + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const year4 = (y) => (y == null ? null : y > 2400 ? y - 543 : y < 100 ? 2000 + y : y); // Thai Buddhist years too

// Every date mentioned, in order of appearance: {d, m?, y?, at}.
function findDates(t) {
  const out = [];
  const take = (re, fn) => { for (const x of t.matchAll(re)) { const v = fn(x); if (v) out.push({ ...v, at: x.index, len: x[0].length }); } };
  take(/\b(20\d\d|25\d\d)-(\d{1,2})-(\d{1,2})\b/g, (x) => ({ y: +x[1], m: +x[2], d: +x[3] }));
  take(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g, (x) => ({ d: +x[1], m: +x[2], y: x[3] ? +x[3] : null }));
  take(new RegExp(`(?:^|[^\\p{L}])(${MON})\\.?\\s*(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])(?:,?\\s*(\\d{4}))?`, "giu"), (x) => ({ m: MONTHS[x[1].toLowerCase()], d: +x[2], y: x[3] ? +x[3] : null }));
  take(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(${MON})(?![\\p{L}])\\.?(?:,?\\s*(\\d{4}))?`, "giu"), (x) => ({ d: +x[1], m: MONTHS[x[2].toLowerCase()], y: x[3] ? +x[3] : null }));
  take(/\b(?:the\s+)?(\d{1,2})(st|nd|rd|th)\b/gi, (x) => ({ d: +x[1] }));
  take(/\bthe\s+(\d{1,2})\b(?![\d:.]|\s*(?:am|pm|h|hours?)\b)/gi, (x) => ({ d: +x[1] }));
  // Drop matches that sit inside a longer one (e.g. "4th" inside "Jan 4th").
  const keep = out.filter((a) => !out.some((b) => b !== a && b.len > a.len && a.at >= b.at && a.at < b.at + b.len))
    .filter((a) => a.d >= 1 && a.d <= 31 && (a.m == null || (a.m >= 1 && a.m <= 12)));
  const seen = new Set();
  return keep.sort((a, b) => a.at - b.at).filter((a) => !seen.has(a.at) && seen.add(a.at));
}

// Turn partial dates into real ones: no month → this month if still ahead, else next; no year → the next one that fits.
function resolveDates(found, today) {
  const out = [];
  let prev = null;
  for (const f of found) {
    const base = prev || today;
    let y = year4(f.y), m = f.m, date = null;
    const [by, bm, bd] = base.split("-").map(Number);
    if (m == null) {
      m = f.d >= bd ? bm : bm + 1;
      y = y || by;
      if (m > 12) { m = 1; y += 1; }
    }
    y = y || by;
    if (!realDate(y, m, f.d)) continue;
    date = iso(y, m, f.d);
    if (!f.y && date < base) { y += 1; if (!realDate(y, m, f.d)) continue; date = iso(y, m, f.d); }
    out.push({ date, at: f.at });
    prev = date;
  }
  return out;
}

const toHour = (h, mer) => { h = +h; if (mer) { mer = mer.toLowerCase(); if (mer === "pm" && h < 12) h += 12; if (mer === "am" && h === 12) h = 0; } return h; };

// Read a staff sentence into a plan. Anything it can't tell keeps the default, and `read` lists what it understood.
function parseText(text, { today, rooms, openHour, closeHour, user }) {
  const t = String(text || "").replace(/[–—]/g, "-");
  const low = t.toLowerCase();
  const read = [];
  const plan = { from: today, to: today, days: [0, 1, 2, 3, 4, 5, 6], rooms: rooms.map((r) => r.id), start: openHour, end: closeHour,
    kind: "block", name: user || "", note: t.trim().slice(0, 120) };

  // Dates
  const dates = resolveDates(findDates(t), today);
  const reopen = low.search(/re-?open|open(?:s|ed|ing)?\s+(?:again|back)|back\s+(?:open|on)|เปิด(?:อีกครั้ง|ใหม่|ทำการ)/);
  const until = /\b(until|till|til|through|thru)\b|ถึง|จนถึง/.test(low);
  if (dates.length) {
    plan.from = dates[0].date;
    plan.to = dates[dates.length - 1].date;
    const last = dates[dates.length - 1];
    if (dates.length === 1 && (until || reopen >= 0) && !/\b(from|on|starting)\s+(the\s+)?$/.test(low.slice(0, last.at))) { plan.from = today; read.push("starting today"); }
    if (reopen >= 0 && reopen < last.at) { plan.to = shift(last.date, -1); read.push(`open again ${last.date}, so the last closed day is ${plan.to}`); }
    if (plan.to < plan.from) plan.to = plan.from;
  }

  // Weekdays: "every Monday", "weekends", "Saturdays and Sundays"
  let days = null;
  if (/\bweekends?\b|เสาร์-?อาทิตย์/.test(low)) days = [0, 6];
  else if (/\bweekdays?\b|จันทร์-?ศุกร์/.test(low)) days = [1, 2, 3, 4, 5];
  else { const hit = DAYS.filter(([, re]) => re.test(low)).map(([d]) => d); if (hit.length) days = hit; }
  if (days) { plan.days = days.sort(); read.push("only on " + days.map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ")); }

  // Rooms
  const pick = new Set();
  const byNum = (n) => rooms.find((r) => r.kind === "studio" && r.num === n)?.id;
  for (const x of low.matchAll(/studios?\s*(\d)(?:\s*(?:-|to|and|&|,)\s*(\d))?/g)) {
    const a = +x[1], b = x[2] ? +x[2] : a;
    for (let n = Math.min(a, b); n <= Math.max(a, b); n++) if (byNum(n)) pick.add(byNum(n));
  }
  for (const r of rooms) if (r.code && low.includes(r.code)) pick.add(r.id);
  if (/meeting\s*room|ห้องประชุม/.test(low)) rooms.filter((r) => r.kind === "meeting").forEach((r) => pick.add(r.id));
  if (/\bclassrooms\b|ห้องเรียนทั้ง/.test(low) || (/\bclassroom\b/.test(low) && !rooms.some((r) => r.code && low.includes(r.code)))) rooms.filter((r) => r.kind === "classroom").forEach((r) => pick.add(r.id));
  if (/\b(all|the)?\s*studios\b(?!\s*\d)/.test(low) && !/yaru\s+studios/.test(low)) rooms.filter((r) => r.kind === "studio").forEach((r) => pick.add(r.id));
  if (pick.size && !/\ball\s+(?:the\s+)?rooms\b|ทุกห้อง/.test(low)) { plan.rooms = rooms.map((r) => r.id).filter((id) => pick.has(id)); read.push("rooms: " + plan.rooms.map((id) => rooms.find((r) => r.id === id).label).join(", ")); }

  // Hours: "7pm", "7-9pm", "18:00 to 22:00", "2 hours", "1 hour before and after"
  const TIME = "(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?";
  const range = low.match(new RegExp(`\\b${TIME}\\s*(?:-|to|until|till)\\s*${TIME}\\b`));
  let start = null, end = null;
  if (range && (range[3] || range[6] || range[2] || range[5])) {
    const mer2 = range[6] || null;
    start = toHour(range[1], range[3] || (mer2 && +range[1] <= +range[4] ? mer2 : null));
    end = toHour(range[4], mer2) + (range[5] && +range[5] > 0 ? 1 : 0);
  } else {
    const one = low.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|\b(\d{1,2}):(\d{2})\b/);
    if (one) {
      start = one[3] ? toHour(one[1], one[3]) : +one[4];
      const dur = low.match(/(\d+(?:\.\d+)?)\s*(?:h|hrs?|hours?)\b(?!\s*(?:before|after|either))/);
      end = start + (dur ? Math.ceil(+dur[1]) : 1);
      if (!dur) read.push("no length given, so 1 hour");
    }
  }
  if (start != null && !/\b(all|full|whole)\s+day\b|ทั้งวัน/.test(low)) {
    const pad = low.match(/(\d+)\s*(?:h|hrs?|hours?)\s*(?:before\s+and\s+after|either\s+side|buffer)/);
    if (pad) { start -= +pad[1]; end += +pad[1]; read.push(`${pad[1]} h added before and after`); }
    plan.start = Math.max(openHour, Math.min(start, closeHour - 1));
    plan.end = Math.min(closeHour, Math.max(end, plan.start + 1));
    read.push(`${String(plan.start).padStart(2, "0")}:00–${String(plan.end).padStart(2, "0")}:00`);
  }

  // Closed, or booked under a name?
  const closing = /\b(clos(e|ed|ing|ure)|block(ed)?|holiday|maintenance|off|shut)\b|ปิด|หยุด/.test(low);
  const booking = /\b(book|reserve|hold)\b|\b(office|event|workshop|class)\b|\bunder\s+/.test(low);
  if (booking && !closing) {
    plan.kind = "book";
    const named = t.match(/\bunder\s+(?!my\b|me\b)([A-Z][\p{L}'-]+(?:\s+[A-Z][\p{L}'-]+)?)/u) || t.match(/\bfor\s+([A-Z][\p{L}'-]+(?:\s+[A-Z][\p{L}'-]+)?)/u);
    if (named && !MONTHS[named[1].toLowerCase()]) plan.name = named[1];
    read.push(`booked under ${plan.name || "your name"}`);
  } else read.push("closed (nobody can book)");
  return { plan, read };
}

// ---------------------------------------------------------------- admin routes
module.exports = function mountBulk(app, x) {
  const { store, CFG, ROOMS, STUDIOS, esc, hhmm, clip, todayBkk, validDate, newRef, checkAdmin, sync, page, flashFrom, staff, roomName, fmtDate } = x;
  const MAX_DAYS = 400;
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const roomInfo = ROOMS.map((r) => {
    const en = r.name.en;
    const num = (en.match(/^studio\s+(\d)/i) || [])[1];
    const code = (en.match(/\b(1[0-9]{3})\b/) || [])[1] || "";
    return { id: r.id, label: roomName(r.id).split(" · ")[0], num: num ? +num : null, code,
      kind: num ? "studio" : /classroom/i.test(en) ? "classroom" : /meeting/i.test(en) ? "meeting" : "other" };
  });
  const list = (v) => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]);

  // Plan from the form (or the sentence), checked and clamped.
  function readPlan(q) {
    const p = {
      from: clip(q.from, 10), to: clip(q.to, 10),
      days: list(q.day).map(Number).filter((d) => d >= 0 && d <= 6),
      rooms: list(q.room).map((r) => clip(r, 10)).filter((r) => STUDIOS.has(r)),
      start: Number(q.start), end: Number(q.end),
      kind: q.kind === "book" ? "book" : "block", name: clip(q.name, 100), note: clip(q.note, 200),
      cal: q.cal !== "0", around: q.around === "1",
    };
    const errs = [];
    if (!validDate(p.from) || !validDate(p.to)) errs.push("Pick a start and end date.");
    else if (p.to < p.from) errs.push("The end date is before the start date.");
    else if ((Date.parse(p.to) - Date.parse(p.from)) / 864e5 >= MAX_DAYS) errs.push(`That's more than ${MAX_DAYS} days. Split it into smaller sets.`);
    if (!p.days.length) errs.push("Tick at least one weekday.");
    if (!p.rooms.length) errs.push("Tick at least one room.");
    if (!Number.isInteger(p.start) || !Number.isInteger(p.end) || p.start < CFG.openHour || p.end > CFG.closeHour || p.end <= p.start) errs.push("Check the hours.");
    if (p.kind === "book" && !p.name) errs.push("Add the name to book it under.");
    return { p, errs };
  }

  // Every room-day in the plan, checked against what's already on the calendar.
  async function preview(p) {
    const busy = (await store.list({ fromDate: p.from })).filter((b) => b.date <= p.to && [...LIVE, "blocked"].includes(b.status));
    const rows = [];
    for (let d = p.from; d <= p.to; d = x.addDays(d, 1)) {
      if (!p.days.includes(new Date(d + "T00:00:00Z").getUTCDay())) continue;
      for (const room of p.rooms) {
        const clash = busy.filter((b) => b.studio === room && b.date === d && b.start_hour < p.end && b.start_hour + b.hours > p.start);
        let segs = clash.length ? [] : [[p.start, p.end]];
        if (clash.length && p.around) {
          let s = null;
          for (let h = p.start; h <= p.end; h++) {
            const free = h < p.end && !clash.some((b) => h >= b.start_hour && h < b.start_hour + b.hours);
            if (free && s == null) s = h;
            if (!free && s != null) { segs.push([s, h]); s = null; }
          }
        }
        rows.push({ date: d, room, clash, segs });
      }
    }
    return rows;
  }

  const roomBoxes = (sel) => roomInfo.map((r) => `<label style="flex-direction:row;align-items:center;gap:5px;color:var(--ink)"><input type="checkbox" name="room" value="${r.id}"${sel.includes(r.id) ? " checked" : ""}>${esc(r.label)}</label>`).join("");
  const dayBoxes = (sel) => [1, 2, 3, 4, 5, 6, 0].map((d) => `<label style="flex-direction:row;align-items:center;gap:5px;color:var(--ink)"><input type="checkbox" name="day" value="${d}"${sel.includes(d) ? " checked" : ""}>${WD[d]}</label>`).join("");
  const hourSel = (name, sel, from, to) => `<select name="${name}">${Array.from({ length: to - from + 1 }, (_, i) => from + i).map((h) => `<option value="${h}"${h === sel ? " selected" : ""}>${hhmm(h)}</option>`).join("")}</select>`;
  const hidden = (p) => [["from", p.from], ["to", p.to], ["start", p.start], ["end", p.end], ["kind", p.kind], ["name", p.name], ["note", p.note], ["cal", p.cal ? "1" : "0"], ["around", p.around ? "1" : ""]]
    .map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("") + p.days.map((d) => `<input type="hidden" name="day" value="${d}">`).join("") + p.rooms.map((r) => `<input type="hidden" name="room" value="${esc(r)}">`).join("");

  // Sets made here that still have days ahead, newest first.
  async function sets() {
    const today = todayBkk();
    const mine = (await store.list({ fromDate: today })).filter((b) => b.params?.series && ["blocked", "confirmed", "completed"].includes(b.status));
    const by = new Map();
    for (const b of mine) {
      const s = by.get(b.params.series) || { id: b.params.series, label: b.params.series_label || "", kind: b.status === "blocked" ? "Closed" : `Booked · ${b.name}`, by: b.params.series_by || "", at: b.params.series_at || "", n: 0, from: b.date, to: b.date, rooms: new Set() };
      s.n++; s.from = b.date < s.from ? b.date : s.from; s.to = b.date > s.to ? b.date : s.to; s.rooms.add(b.studio);
      by.set(s.id, s);
    }
    return [...by.values()].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }

  app.get("/admin/bulk", checkAdmin, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const q = req.query || {};
    const today = todayBkk();
    let p, read = [], errs = [];
    const text = clip(q.text, 500);
    if (text) ({ plan: p, read } = parseText(text, { today, rooms: roomInfo, openHour: CFG.openHour, closeHour: CFG.closeHour, user: staff(req) }));
    else if (q.from) ({ p, errs } = readPlan(q));
    else p = { from: today, to: today, days: [0, 1, 2, 3, 4, 5, 6], rooms: ROOMS.map((r) => r.id), start: CFG.openHour, end: CFG.closeHour, kind: "block", name: staff(req), note: "" };
    if (p.cal == null) p.cal = p.kind === "book" || ((Date.parse(p.to) - Date.parse(p.from)) / 864e5 < 31);
    if (p.around == null) p.around = false;
    if (text) errs = readPlan({ ...p, day: p.days, room: p.rooms, cal: p.cal ? "1" : "0" }).errs;

    let prev = "";
    if (!errs.length && (text || q.from)) {
      const rows = await preview(p);
      const make = rows.reduce((s, r) => s + r.segs.length, 0);
      const clashes = rows.filter((r) => r.clash.length);
      const days = [...new Set(rows.map((r) => r.date))];
      const what = p.kind === "book" ? `booked under <b>${esc(p.name)}</b>` : "<b>closed</b> (nobody can book online)";
      const span = p.start === CFG.openHour && p.end === CFG.closeHour ? "all day" : `${hhmm(p.start)}–${hhmm(p.end)}`;
      prev = `<h2>Preview</h2><div class="box"><p style="margin:0 0 8px"><b>${days.length}</b> day${days.length === 1 ? "" : "s"} (${days.length ? `${fmtDate(days[0])} → ${fmtDate(days[days.length - 1])}` : "none"}), ${span}, ${esc(p.rooms.length === ROOMS.length ? "all rooms" : p.rooms.map((r) => roomInfo.find((i) => i.id === r).label).join(", "))}: ${what}.</p>
        <p style="margin:0 0 8px">That makes <b>${make}</b> ${p.kind === "book" ? "booking" : "block"}${make === 1 ? "" : "s"}${p.cal ? ", each added to Google Calendar" : ", not added to Google Calendar"}.</p>
        ${clashes.length ? `<div class="flash err" style="margin:10px 0"><b>${clashes.length} room-day${clashes.length === 1 ? " is" : "s are"} already booked</b> in those hours. ${p.around ? "Only the free hours around them will be taken." : "Those are skipped. Tick “also take the free hours around them” to fill the rest of those days."}
          <table style="margin-top:8px">${clashes.slice(0, 40).map((r) => `<tr><td>${fmtDate(r.date)}</td><td>${esc(roomName(r.room))}</td><td>${r.clash.map((b) => `<a href="/admin/b/${b.ref}">${b.status === "blocked" ? "Blocked" : esc(b.name)}</a> ${hhmm(b.start_hour)}–${hhmm(b.start_hour + b.hours)}`).join("<br>")}</td></tr>`).join("")}</table>${clashes.length > 40 ? `<p class="mute">…and ${clashes.length - 40} more.</p>` : ""}</div>` : ""}
        <details><summary>Show every day</summary><div class="wrap" style="margin-top:8px"><table><tr><th>Date</th>${p.rooms.map((r) => `<th>${esc(roomInfo.find((i) => i.id === r).label)}</th>`).join("")}</tr>
          ${days.map((d) => `<tr><td>${fmtDate(d)}</td>${p.rooms.map((room) => { const r = rows.find((y) => y.date === d && y.room === room); return `<td>${r.segs.map(([a, b]) => `${hhmm(a)}–${hhmm(b)}`).join(", ") || '<span class="due">skipped</span>'}</td>`; }).join("")}</tr>`).join("")}</table></div></details>
        ${make ? `<form method="post" action="/admin/bulk" style="margin-top:12px" onsubmit="this.querySelector('button').disabled=true;this.querySelector('button').textContent='Working…'">${hidden(p)}<button class="red">Confirm: ${p.kind === "book" ? "book" : "close"} ${make} slot${make === 1 ? "" : "s"}</button></form>` : '<p class="mute">Nothing to add.</p>'}</div>`;
    }

    const list = await sets();
    const body = `<h1>Admin booking</h1><p class="sub">Close the studio, or book rooms for Yaru, across one day or many at once. Type it in a sentence or fill in the form. Nothing changes until you press Confirm.</p>
      <form class="box" method="get" action="/admin/bulk"><h3>Say it</h3>
        <textarea name="text" placeholder="e.g. We're closed from the 24th and open again Jan 4th">${esc(text)}</textarea>
        <p class="mute" style="margin:6px 0">Examples: “closed 24 Dec to 3 Jan” · “book 1702 every Monday 7pm 2 hours, 1 hour before and after, until June 30 2027” · “block studios 1-4 on weekends until 30/6/2027” · “1701 office weekdays 9am-6pm until June 30”</p>
        <button>Read this</button>${read.length ? `<p style="margin:10px 0 0"><b>Understood:</b> ${read.map(esc).join(" · ")}. Check the form below.</p>` : ""}</form>
      ${errs.length ? `<div class="flash err">${errs.map(esc).join("<br>")}</div>` : ""}
      <form class="box" method="get" action="/admin/bulk"><h3>Or fill it in</h3>
        <div class="row" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">
          <label>From<input type="date" name="from" value="${esc(p.from)}" required></label><label>To (last day)<input type="date" name="to" value="${esc(p.to)}" required></label>
          <label>From hour${hourSel("start", p.start, CFG.openHour, CFG.closeHour - 1)}</label><label>Until${hourSel("end", p.end, CFG.openHour + 1, CFG.closeHour)}</label></div>
        <p style="margin:10px 0 4px" class="mute">Which days</p><div style="display:flex;gap:12px;flex-wrap:wrap">${dayBoxes(p.days)}</div>
        <p style="margin:10px 0 4px" class="mute">Which rooms</p><div style="display:flex;gap:12px;flex-wrap:wrap">${roomBoxes(p.rooms)}</div>
        <div class="row" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;margin-top:10px">
          <label>What<select name="kind"><option value="block"${p.kind === "block" ? " selected" : ""}>Closed (nobody can book)</option><option value="book"${p.kind === "book" ? " selected" : ""}>Booked for Yaru, under a name</option></select></label>
          <label>Name (for bookings)<input name="name" value="${esc(p.name)}"></label><label style="flex:1;min-width:220px">Note<input name="note" value="${esc(p.note)}" placeholder="e.g. New Year closure"></label></div>
        <div style="display:flex;gap:16px;flex-wrap:wrap;margin-top:10px">
          <label style="flex-direction:row;align-items:center;gap:6px;color:var(--ink)"><input type="hidden" name="cal" value="0"><input type="checkbox" name="cal" value="1"${p.cal ? " checked" : ""}>Add to Google Calendar</label>
          <label style="flex-direction:row;align-items:center;gap:6px;color:var(--ink)"><input type="checkbox" name="around" value="1"${p.around ? " checked" : ""}>Where a room is already booked, also take the free hours around it</label></div>
        <p style="margin:12px 0 0"><button>Preview</button></p></form>
      ${prev}
      <h2>Sets you've made</h2>${list.length ? `<div class="wrap"><table><tr><th>What</th><th>Dates</th><th>Rooms</th><th class="num">Slots ahead</th><th></th></tr>${list.map((s) => `<tr><td><b>${esc(s.kind)}</b><br><small>${esc(s.label)}${s.by ? " · by " + esc(s.by) : ""}</small></td>
        <td>${fmtDate(s.from)} → ${fmtDate(s.to)}</td><td><small>${[...s.rooms].map((r) => esc(roomInfo.find((i) => i.id === r)?.label || r)).join(", ")}</small></td><td class="num">${s.n}</td>
        <td><form method="post" action="/admin/bulk/${esc(s.id)}/remove" onsubmit="return confirm('Remove all ${s.n} upcoming slots in this set? Those hours become bookable again.')"><button class="small ghost">Remove set</button></form></td></tr>`).join("")}</table></div>` : '<div class="empty">None yet.</div>'}`;
    res.send(page(req, "Admin booking", "/admin/bulk", body, flashFrom(req)));
  });

  app.post("/admin/bulk", checkAdmin, async (req, res) => {
    const { p, errs } = readPlan(req.body || {});
    if (errs.length) return res.redirect(303, `/admin/bulk?err=${encodeURIComponent(errs.join(" "))}`);
    await store.sweep();
    const rows = await preview(p);
    const series = "SET-" + newRef().slice(3);
    const at = new Date().toISOString();
    const label = p.note || (p.kind === "book" ? `Booked for ${p.name}` : "Closed");
    let made = 0, lost = 0;
    for (const r of rows) {
      for (const [a, b] of r.segs) {
        const booking = {
          ref: newRef(), studio: r.room, date: r.date, start_hour: a, hours: b - a,
          name: p.kind === "book" ? p.name : "(blocked)", email: null, phone: null, note: p.note, lang: p.kind === "book" ? "en" : null,
          amount: 0, status: p.kind === "book" ? "confirmed" : "blocked", source: "admin", beam_env: null, hold_until: null,
          params: {
            series, series_label: label, series_by: staff(req), series_at: at, ...(p.cal ? {} : { nocal: true }),
            ...(p.kind === "book" ? { internal: true, payment: { total_thb: 0, deposit_thb: 0, balance_thb: 0 }, payments: [] } : {}),
            history: [{ at, by: staff(req), action: p.kind === "book" ? "created" : "blocked", detail: `admin booking set ${series}` }],
          },
        };
        if (await store.reserve(booking)) { made++; sync(await store.byRef(booking.ref)); } else lost++;
      }
    }
    const msg = `${made} ${p.kind === "book" ? "booking" : "block"}${made === 1 ? "" : "s"} added.` + (lost ? ` ${lost} couldn't be added because someone booked those hours in the meantime.` : "");
    res.redirect(303, `/admin/bulk?ok=${encodeURIComponent(msg)}`);
  });

  app.post("/admin/bulk/:series/remove", checkAdmin, async (req, res) => {
    const series = clip(req.params.series, 30);
    const today = todayBkk();
    const mine = (await store.list({ fromDate: today })).filter((b) => b.params?.series === series && ["blocked", "confirmed"].includes(b.status));
    const at = new Date().toISOString();
    for (const b of mine) {
      const to = b.status === "blocked" ? "unblocked" : "cancelled";
      if (await store.release(b.ref, to, [b.status])) {
        await store.mergeParams(b.ref, { prev_status: b.status, history: [...(b.params?.history || []), { at, by: staff(req), action: to, detail: `removed with set ${series}` }] });
        sync(await store.byRef(b.ref));
      }
    }
    res.redirect(303, `/admin/bulk?ok=${encodeURIComponent(`Removed ${mine.length} upcoming slot${mine.length === 1 ? "" : "s"}. Those hours can be booked again.`)}`);
  });
};
module.exports.parseText = parseText;
