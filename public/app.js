(() => {
  const $ = (s) => document.querySelector(s);
  const st = {
    lang: getLang(), cfg: null, studio: null, date: null, week: 0,
    avail: {}, start: null, end: null, hint: null, busy: false,
    addons: {}, // picked add-ons: id -> quantity (1 for a tick box)
    openSecs: {}, // add-on sections the customer has expanded
  };
  const t = (k, v) => fmt(I18N[st.lang][k] ?? k, v);
  // Every bookable room: studios, then classrooms and the meeting room.
  const rooms = () => [...st.cfg.studios, ...(st.cfg.classrooms || [])];
  const studio = () => rooms().find((s) => s.id === st.studio);
  // Weekend (Sat/Sun) rate: same rule as the server's rateFor().
  const isWeekend = (d) => [0, 6].includes(new Date(d + "T00:00:00Z").getUTCDay());
  const weekendPrice = (n) => Math.round((n * (1 + (st.cfg.weekendUplift || 0))) / 10) * 10;
  const weekendRate = (s) => weekendPrice(s.rate);
  // Price table on room cards: weekday (Mon–Fri) row and weekend (Sat–Sun) row.
  const priceTable = (s) => {
    const cols = [["rate", t("price.hour")]].concat(s.halfDay ? [["halfDay", t("class.half")], ["fullDay", t("class.full")]] : []);
    const row = (label, days, f) => `<tr><th scope="row">${label}<small>${days}</small></th>${cols.map(([k]) => `<td>${thb(f(s[k]))}</td>`).join("")}</tr>`;
    return `<table class="prices"><thead><tr><td></td>${cols.map(([, h]) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>
      ${row(t("price.weekday"), t("price.weekdayDays"), (n) => n)}
      ${st.cfg.weekendUplift ? row(t("price.weekend"), t("price.weekendDays"), weekendPrice) : ""}
    </tbody></table>${s.minHours > 1 ? `<p class="price-note">${t("studios.min", { n: s.minHours })}</p>` : ""}`;
  };
  // Equipment list, with capacity first and free Wi-Fi last in every room.
  const featureList = (s) => `<ul>${[(s.onCamera ? t("studios.crew", { n: s.capacity, cam: s.onCamera, crew: s.capacity - s.onCamera }) : t("studios.people", { n: s.capacity })), ...(s.features || []).map((f) => f[st.lang]), t("feat.wifi")].map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  // Price for h hours on date d: hourly, capped by the half-day (≤4 hr) and full-day price. Same rule as server roomPrice().
  const quote = (s, d, h) => {
    const on = (n) => (d && isWeekend(d) && st.cfg.weekendUplift ? weekendPrice(n) : n);
    let q = { total: on(s.rate) * h, kind: "hour" };
    if (s.halfDay && h <= 4 && on(s.halfDay) < q.total) q = { total: on(s.halfDay), kind: "half" };
    if (s.fullDay && on(s.fullDay) < q.total) q = { total: on(s.fullDay), kind: "full" };
    return q;
  };
  const rateOn = (s, d) => (d && isWeekend(d) && st.cfg.weekendUplift ? weekendRate(s) : s.rate);
  const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const el = (tag, attrs = {}, html = "") => Object.assign(document.createElement(tag), attrs, html ? { innerHTML: html } : {});
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // ---- static copy -------------------------------------------------------
  function renderCopy() {
    document.documentElement.lang = st.lang;
    document.querySelectorAll("[data-i18n]").forEach((n) => (n.textContent = t(n.dataset.i18n)));
    document.querySelectorAll("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === st.lang)));
    $("#year").textContent = new Date().getFullYear();
    if (!st.cfg) return;
    const c = st.cfg;
    $("#fact-from").textContent = thb(Math.min(...rooms().map((s) => s.rate))); // cheapest room of all (meeting room ฿800)
    $("#fact-hours").textContent = `${hhmm(c.openHour)}–${hhmm(c.closeHour)}`;
    $('[data-i18n="visit.hours"]').textContent = t("visit.hours", { open: hhmm(c.openHour), close: hhmm(c.closeHour) });
    $("#faq-list").innerHTML = I18N[st.lang].faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("");
    $("#studio-cards").innerHTML = c.studios.map((s, i) => `
      <article class="studio">
        ${gallery(s, i)}
        <div class="body">
          <h3>${esc(s.name[st.lang])}</h3>
          <p>${esc(s.summary[st.lang])}</p>
          ${priceTable(s)}
          ${featureList(s)}
          <button class="btn btn-red" type="button" data-pick="${s.id}">${t("studios.book")}</button>
        </div>
      </article>`).join("");
    $("#class-cards").innerHTML = (c.classrooms || []).map((s, i) => `
      <article class="studio">
        ${gallery(s, i)}
        <div class="body">
          <h3>${esc(s.name[st.lang])}</h3>
          <p>${esc(s.summary[st.lang])}</p>
          ${s.rate ? priceTable(s) : ""}
          ${featureList(s)}
          <button class="btn btn-red" type="button" data-pick="${s.id}">${t("class.book")}</button>
          <a class="class-ask" href="https://lin.ee/6txlE5N" target="_blank" rel="noopener">${t("class.ask")}</a>
        </div>
      </article>`).join("");
    $("#svc-cards").innerHTML = (c.services || []).map((s) => `
      <article class="svc">
        <div class="svc-kicker">${esc(s.kicker[st.lang])}</div>
        <h3>${esc(s.name[st.lang])}</h3>
        <p>${esc(s.summary[st.lang])}</p>
        <a class="svc-ask" href="https://lin.ee/6txlE5N" target="_blank" rel="noopener">${t("svc.ask")}</a>
      </article>`).join("");
  }

  // ---- booking widget ----------------------------------------------------
  function renderPills() {
    const pill = (s) =>
      `<button class="pill" type="button" data-studio="${s.id}" aria-pressed="${s.id === st.studio}">${esc(s.name[st.lang])}<small>${thb(rateOn(s, st.date))} ${t("studios.perHour")}${st.date && isWeekend(st.date) && st.cfg.weekendUplift ? " · " + t("studios.weekendShort") : ""}</small></button>`;
    $("#studio-pills").innerHTML = `<p class="pill-group">${t("book.groupStudios")}</p>${st.cfg.studios.map(pill).join("")}`
      + (st.cfg.classrooms?.length ? `<p class="pill-group">${t("book.groupRooms")}</p>${st.cfg.classrooms.map(pill).join("")}` : "");
  }

  function renderDays() {
    const first = addDays(st.cfg.today, st.week * 7);
    const last = addDays(st.cfg.today, st.cfg.bookAheadDays);
    const days = Array.from({ length: 7 }, (_, i) => addDays(first, i));
    $("#days").innerHTML = days.map((d) =>
      `<button class="day" type="button" data-date="${d}" aria-pressed="${d === st.date}" ${d > last ? "disabled" : ""}>
        ${fmtDate(d, st.lang, { weekday: st.lang === "th" ? "narrow" : "short" })}<b>${Number(d.slice(8))}</b></button>`).join("");
    $("#month-label").textContent = fmtDate(first, st.lang, { month: "long", year: "numeric" });
    $("#days-prev").disabled = st.week === 0;
    $("#days-next").disabled = addDays(first, 7) > last;
  }

  const freeHour = (h) => {
    const a = st.avail[st.date];
    return a && !a.past.includes(h) && !(a.taken[st.studio] || []).includes(h);
  };
  const rangeFree = (from, to) => { for (let h = from; h <= to; h++) if (!freeHour(h)) return false; return true; };

  function renderSlots() {
    const a = st.avail[st.date];
    const box = $("#slots");
    if (!a) { box.innerHTML = ""; return; }
    let html = "", any = false;
    for (let h = st.cfg.openHour; h < st.cfg.closeHour; h++) {
      const free = freeHour(h);
      any = any || free;
      const on = st.start != null && h >= st.start && h <= st.end;
      const cls = ["slot", on ? "in" : "", h === st.start ? "start" : "", h === st.end ? "end" : ""].join(" ");
      html += `<button class="${cls}" type="button" data-hour="${h}" ${free ? "" : "disabled"}>${hhmm(h)}</button>`;
    }
    box.innerHTML = html;
    const s = studio();
    $("#slot-hint").textContent = !any ? t("slot.none")
      : st.hint ? st.hint
      : st.start != null ? t("slot.picked", { from: hhmm(st.start), to: hhmm(st.end + 1), h: st.end - st.start + 1 })
      : s.minHours > 1 ? t("slot.pickStart") + " · " + t("slot.min", { n: s.minHours })
      : t("slot.pickStart");
  }

  function renderSummary() {
    const s = studio();
    const hours = st.start != null ? st.end - st.start + 1 : 0;
    $("#sum-studio").textContent = s.name[st.lang];
    // Photo preview of the chosen studio, so people can see what they're booking.
    // Only rebuilt when the studio or language changes, so the gallery keeps its place.
    const pic = $("#sum-pic"), key = s.id + st.lang;
    if (pic && pic.dataset.key !== key) { pic.dataset.key = key; pic.innerHTML = gallery(s, rooms().indexOf(s)); }
    $("#sum-date").textContent = fmtDate(st.date, st.lang, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    $("#sum-time").textContent = hours ? `${hhmm(st.start)}–${hhmm(st.end + 1)}` : "—";
    const q = quote(s, st.date, hours), wkd = isWeekend(st.date) && st.cfg.weekendUplift;
    $("#sum-calc").textContent = !hours ? ""
      : q.kind === "hour" ? t(wkd ? "book.calcWeekend" : "book.calc", { h: hours, rate: thb(rateOn(s, st.date)) })
      : t(q.kind === "half" ? "book.calcHalf" : "book.calcFull", { h: hours }) + (wkd ? " · " + t("studios.weekendShort") : "");
    // Add-ons: one summary line each, added to the total once hours are picked.
    const picked = pickAddons(s, Math.max(hours, 1));
    $("#sum-addons").innerHTML = picked.map((x) => `<div class="sum-row"><span>${esc(x.name[st.lang])}${x.n > 1 ? " ×" + x.n : ""}</span><span>${x.fee ? "+" + thb(x.fee) : x.unit === 0 && x.price ? t("addon.incl") : t("addon.free")}</span></div>`).join("");
    if (hours) q.total += picked.reduce((sum, x) => sum + x.fee, 0);
    $("#sum-total").textContent = thb(q.total);
    // 50% non-refundable deposit online, balance at the studio. Same rounding as the server (whole baht, up).
    const rate = st.cfg.depositRate > 0 && st.cfg.depositRate < 1 ? st.cfg.depositRate : 1;
    const deposit = rate < 1 ? Math.ceil(q.total * rate) : q.total;
    $("#sum-deposit").innerHTML = rate < 1 && hours
      ? `<div class="sum-row dep"><span>${t("book.deposit", { p: Math.round(rate * 100) })}</span><b>${thb(deposit)}</b></div>
         <div class="sum-row"><span>${t("book.balance")}</span><span>${thb(q.total - deposit)}</span></div>` : "";
    $("#terms-row").hidden = rate >= 1;
    const agreed = rate >= 1 || $("#checkout").agree.checked;
    const btn = $("#pay-btn");
    btn.disabled = !hours || st.busy || !agreed;
    btn.textContent = st.busy ? t("form.wait") : hours ? t(rate < 1 ? "form.payDeposit" : "form.pay", { amount: thb(deposit) }) : t("form.choose");
  }

  // ---- add-ons --------------------------------------------------------------
  const roomAddons = (s) => (st.cfg.addons || []).filter((a) => !a.hidden && (!a.studiosOnly || st.cfg.studios.includes(s)));
  const included = (s, a) => (s.included || []).includes(a.id);
  // Same rule as server.js pickAddons(): price × hours for hourly ones, × quantity, free if the room includes it.
  function pickAddons(s, hours) {
    const items = [];
    for (const a of roomAddons(s)) {
      const n = st.addons[a.id] || 0;
      if (!n) continue;
      const unit = included(s, a) ? 0 : a.price * (a.unit === "hour" ? hours : 1);
      items.push({ ...a, n, unit, fee: unit * n });
    }
    return items;
  }
  function renderAddons() {
    const s = studio(), list = roomAddons(s);
    for (const id of Object.keys(st.addons)) if (!list.some((a) => a.id === id)) delete st.addons[id];
    const price = (a) => included(s, a) ? t("addon.incl")
      : !a.price ? t("addon.free")
      : "+" + thb(a.price) + (a.unit === "hour" ? " " + t("studios.perHour") : a.unit === "each" ? " " + t("addon.each") : "");
    const row = (a) => {
      const n = st.addons[a.id] || 0;
      const ctl = a.qty
        ? `<select data-addon="${a.id}" aria-label="${esc(a.name[st.lang])}"><option value="0">${t("addon.none")}</option>${a.qty.map((q) => `<option value="${q}"${q === n ? " selected" : ""}>×${q}</option>`).join("")}</select>`
        : `<input type="checkbox" data-addon="${a.id}"${n ? " checked" : ""}>`;
      return `<label class="check${a.qty ? " qty" : ""}">${ctl}<span><b>${esc(a.name[st.lang])}</b> <em>${price(a)}</em><small>${esc(a.note[st.lang])}</small></span></label>`;
    };
    // Equipment and editing fold away (closed until opened, or while something in them is picked); free extras always show.
    $("#addons").innerHTML = `<legend>${t("addon.title")}</legend>` + ["kit", "post", "free"].map((sec) => {
      const items = list.filter((a) => a.section === sec);
      if (!items.length) return "";
      if (sec === "free") return `<p class="addon-sec">${t("addon.free")}</p>${items.map(row).join("")}`;
      const picked = items.filter((a) => st.addons[a.id]).length;
      return `<details class="addon-fold" data-sec="${sec}"${st.openSecs[sec] ? " open" : ""}>
        <summary><span>${t("addon." + sec)}</span><small>${picked ? t("addon.picked", { n: picked }) : t("addon.count", { n: items.length })}</small></summary>
        ${items.map(row).join("")}</details>`;
    }).join("");
    $("#addons").querySelectorAll("details").forEach((d) => d.addEventListener("toggle", () => { st.openSecs[d.dataset.sec] = d.open; }));
  }

  function renderBooking() { renderPills(); renderDays(); renderSlots(); renderAddons(); renderSummary(); }

  async function loadAvail(date, force) {
    if (st.avail[date] && !force) return;
    $("#picker").classList.add("loading");
    try {
      const r = await fetch(`/api/availability?date=${date}`);
      if (!r.ok) throw new Error(r.status);
      st.avail[date] = await r.json();
    } catch {
      $("#slot-hint").textContent = t("err.load");
    } finally {
      $("#picker").classList.remove("loading");
    }
  }

  const clearPick = () => { st.start = st.end = null; st.hint = null; };

  async function setDate(d, force) {
    st.date = d; clearPick();
    renderPills(); renderDays(); renderSummary();
    await loadAvail(d, force);
    renderSlots(); renderSummary();
  }

  function pickHour(h) {
    const s = studio();
    st.hint = null;
    const extend = st.start != null && h > st.end;
    if (extend) {
      if (h - st.start + 1 > st.cfg.maxHours) st.hint = t("slot.max", { n: st.cfg.maxHours });
      else if (!rangeFree(st.start, h)) st.hint = t("slot.blocked");
      else st.end = h;
    } else {
      const end = h + (s.minHours || 1) - 1;
      if (end >= st.cfg.closeHour || !rangeFree(h, end)) { clearPick(); st.hint = t("slot.min", { n: s.minHours || 1 }); }
      else { st.start = h; st.end = end; }
    }
    renderSlots(); renderSummary();
  }

  // ---- card photo gallery (swipe / arrows / dots) ---------------------------
  function gallery(s, i) {
    const ph = s.photos?.length ? s.photos : s.photo ? [s.photo] : [];
    if (!ph.length) return `<div class="ph"><span>0${i + 1}</span></div>`;
    const name = esc(s.name[st.lang]);
    const many = ph.length > 1;
    return `<div class="ph gal">
      <div class="track" tabindex="0" aria-label="${name}">${ph.map((u, j) =>
        `<img src="${esc(u)}" alt="${esc(s.alts?.[st.lang]?.[j] || s.alts?.en?.[j] || `${s.name[st.lang]} ${j + 1}/${ph.length}`)}" decoding="async" ${i === 0 && j === 0 ? 'fetchpriority="high"' : 'loading="lazy"'}>`).join("")}</div>
      ${many ? `<button type="button" class="nav prev" data-gal="-1" aria-label="Previous photo">‹</button>
      <button type="button" class="nav next" data-gal="1" aria-label="Next photo">›</button>
      <div class="dots">${ph.map((_, j) => `<button type="button" data-dot="${j}" aria-label="Photo ${j + 1}"${j ? "" : ' aria-current="true"'}></button>`).join("")}</div>` : ""}
    </div>`;
  }
  const galIndex = (tr) => Math.round(tr.scrollLeft / tr.clientWidth);
  function galGo(gal, n) {
    const tr = gal.querySelector(".track"), max = tr.children.length - 1;
    n = n < 0 ? max : n > max ? 0 : n;
    tr.scrollTo({ left: n * tr.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  document.addEventListener("scroll", (e) => {
    const tr = e.target;
    if (!(tr instanceof Element) || !tr.classList.contains("track")) return;
    const k = galIndex(tr);
    tr.parentElement.querySelectorAll("[data-dot]").forEach((d, j) => d.toggleAttribute("aria-current", j === k));
  }, true);
  document.addEventListener("keydown", (e) => {
    const tr = e.target.closest?.(".track");
    if (!tr || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault(); galGo(tr.parentElement, galIndex(tr) + (e.key === "ArrowRight" ? 1 : -1));
  });

  // ---- events --------------------------------------------------------------
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.gal || b.dataset.dot) { const g = b.closest(".gal"); galGo(g, b.dataset.dot ? Number(b.dataset.dot) : galIndex(g.querySelector(".track")) + Number(b.dataset.gal)); }
    else if (b.dataset.lang) { st.lang = b.dataset.lang; saveLang(st.lang); renderCopy(); if (st.cfg) renderBooking(); }
    else if (b.dataset.pick) { st.studio = b.dataset.pick; clearPick(); renderBooking(); $("#book").scrollIntoView({ behavior: "smooth" }); }
    else if (b.dataset.studio) { st.studio = b.dataset.studio; clearPick(); renderBooking(); }
    else if (b.dataset.date) setDate(b.dataset.date);
    else if (b.dataset.hour) pickHour(Number(b.dataset.hour));
    else if (b.id === "days-prev" && st.week > 0) { st.week--; renderDays(); }
    else if (b.id === "days-next") { st.week++; renderDays(); }
  });

  $("#checkout").addEventListener("change", (e) => {
    const el = e.target;
    if (el.dataset.addon) {
      const a = st.cfg.addons.find((x) => x.id === el.dataset.addon);
      const n = el.type === "checkbox" ? (el.checked ? 1 : 0) : Number(el.value);
      if (n && a.group) for (const o of st.cfg.addons) if (o.group === a.group && o.id !== a.id) delete st.addons[o.id];
      if (n) st.addons[a.id] = n; else delete st.addons[a.id];
      renderAddons(); renderSummary();
    } else if (el.name === "agree") renderSummary();
    else if (el.name === "tax" || el.name === "tax_kind") {
      const f = $("#checkout");
      $("#tax-fields").hidden = !f.tax.checked;
      $("#tax-branch").hidden = f.tax_kind.value === "person";
    }
  });

  $("#checkout").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const err = $("#form-err");
    err.textContent = "";
    const name = f.get("name").trim(), email = f.get("email").trim(), phone = f.get("phone").trim();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || phone.replace(/\D/g, "").length < 9) { err.textContent = t("err.contact"); return; }
    let tax = null;
    if (e.target.tax.checked) {
      tax = { kind: f.get("tax_kind"), name: f.get("tax_name").trim(), id: f.get("tax_id").replace(/\D/g, ""), branch: f.get("tax_branch").replace(/\D/g, ""), address: f.get("tax_address").trim() };
      if (!tax.name || tax.id.length !== 13 || !tax.address) { err.textContent = t("err.tax"); return; }
    }
    if (st.start == null || st.busy) return;
    st.busy = true; renderSummary();
    try {
      const r = await fetch("/api/book", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studio: st.studio, date: st.date, start: st.start, hours: st.end - st.start + 1, name, email, phone, note: f.get("note"), tax, lang: st.lang,
          addons: st.addons, agree: e.target.agree.checked, referrer: document.referrer }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.url) { location.href = data.url; return; }
      if (data.code === "taken" || data.code === "invalid_slot") { err.textContent = t("err.taken"); await setDate(st.date, true); }
      else if (data.code === "invalid_contact") err.textContent = t("err.contact");
      else if (data.code === "invalid_tax") err.textContent = t("err.tax");
      else err.textContent = t("err.generic");
    } catch {
      err.textContent = t("err.generic");
    }
    st.busy = false; renderSummary();
  });

  // ---- start ------------------------------------------------------------------
  renderCopy();
  // The home page carries the config inline (seo.js); other pages fetch it.
  (window.__CFG ? Promise.resolve(window.__CFG) : fetch("/api/config").then((r) => r.json())).then(async (cfg) => {
    st.cfg = cfg;
    const q = new URLSearchParams(location.search);
    st.studio = rooms().some((s) => s.id === q.get("studio")) ? q.get("studio") : cfg.studios[0].id;
    renderCopy(); renderPills(); renderAddons();
    await setDate(cfg.today);
  }).catch(() => { $("#slot-hint").textContent = t("err.load"); });
})();

// Top nav: highlight the section currently on screen.
(() => {
  const links = [...document.querySelectorAll(".top nav a")];
  const secs = links.map((a) => document.querySelector(a.getAttribute("href"))).filter(Boolean);
  const mark = () => {
    const y = window.scrollY + window.innerHeight * 0.35;
    let cur = null;
    for (const s of secs) if (s.offsetTop <= y) cur = s;
    for (const a of links) {
      const on = !!cur && a.getAttribute("href") === "#" + cur.id;
      a.toggleAttribute("aria-current", on); if (on) a.setAttribute("aria-current", "true");
      if (on && window.matchMedia("(max-width: 760px)").matches) a.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  };
  addEventListener("scroll", mark, { passive: true }); addEventListener("load", mark);
})();
