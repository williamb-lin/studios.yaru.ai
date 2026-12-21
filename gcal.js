// Puts bookings on the "Yaru Studio Bookings" Google Calendar, so staff see them in their own
// calendar app (with "New events" alerts switched on for that calendar).
//
// Env: GOOGLE_CALENDAR_ID  – the calendar's ID (Calendar settings → Integrate calendar)
//      GOOGLE_CALENDAR_KEY – the service account's JSON key (whole file contents)
// The calendar must be shared with the service account's email ("Make changes to events").
// Each booking has one event (its ID comes from the booking number), so changes update it in place.
const crypto = require("crypto");
const { money, statusInfo } = require("./ops");

const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token"; // overridable for local tests only
const API = process.env.GOOGLE_CALENDAR_API || "https://www.googleapis.com/calendar/v3";

// Google colour IDs: 10 basil green, 2 sage, 9 blueberry, 5 banana, 11 tomato, 8 graphite.
function look(b, m) {
  const s = statusInfo(b, m).label;
  if (b.status === "blocked") return { tag: "BLOCKED", color: "8" };
  if (b.params?.internal && ["confirmed", "completed"].includes(b.status)) return { tag: "YARU", color: "5" };
  if (b.status === "no_show") return { tag: "NO-SHOW", color: "8" };
  if (b.status === "conflict") return { tag: "PAYMENT CONFLICT", color: "11" };
  if (b.status === "completed") return { tag: m.balance ? "CHECKED IN · BALANCE DUE" : "CHECKED IN · PAID", color: "2" };
  if (s === "Paid in full") return { tag: "PAID IN FULL", color: "10" };
  if (s === "Deposit paid") return { tag: "DEPOSIT PAID", color: "10" };
  if (b.status === "confirmed") return { tag: "PAY AT STUDIO", color: "9" };
  return null;
}
// On the calendar: real bookings, blocks and no-shows (kept for the record). Cancelled/expired are removed.
const shown = (b) => ["paid", "confirmed", "completed", "conflict", "blocked", "no_show"].includes(b.status) && !b.params?.nocal;

function createCalendar({ STUDIOS, CFG, siteUrl }) {
  let key = null;
  try { key = process.env.GOOGLE_CALENDAR_KEY ? JSON.parse(process.env.GOOGLE_CALENDAR_KEY) : null; } catch { console.warn("[gcal] GOOGLE_CALENDAR_KEY is not valid JSON"); }
  const calendarId = process.env.GOOGLE_CALENDAR_ID || "";
  const ready = Boolean(key?.client_email && key?.private_key && calendarId);
  let token = null, tokenExp = 0, queue = Promise.resolve();

  const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
  async function accessToken() {
    if (token && Date.now() < tokenExp - 60e3) return token;
    const now = Math.floor(Date.now() / 1000);
    const head = b64({ alg: "RS256", typ: "JWT" });
    const claims = b64({ iss: key.client_email, scope: "https://www.googleapis.com/auth/calendar.events", aud: TOKEN_URL, iat: now, exp: now + 3600 });
    const sig = crypto.sign("RSA-SHA256", Buffer.from(`${head}.${claims}`), key.private_key).toString("base64url");
    const res = await fetch(TOKEN_URL, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claims}.${sig}` }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) throw new Error(`token ${res.status} ${data.error || ""} ${data.error_description || ""}`.trim());
    token = data.access_token;
    tokenExp = Date.now() + (data.expires_in || 3600) * 1000;
    return token;
  }
  async function call(method, path, body) {
    const res = await fetch(`${API}/calendars/${encodeURIComponent(calendarId)}/events${path}`, {
      method, headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
    });
    if (res.status === 404 || res.status === 410) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${method} ${res.status} ${data?.error?.message || ""}`.trim());
    return data;
  }

  // Event ID: letters a–v and digits only, so "studio" + the booking number's hex.
  const eventId = (b) => "studio" + b.ref.replace(/^YS-/, "").toLowerCase();
  const room = (id) => STUDIOS.get(id)?.name.en.replace(/^./, (c) => c.toUpperCase()) || id;
  const shortRoom = (id) => room(id).split(" · ")[0];
  const addonName = (id) => (CFG.addons || []).find((a) => a.id === id)?.name.en || id;
  const at = (date, h) => `${date}T${String(h).padStart(2, "0")}:00:00+07:00`;

  function event(b) {
    const m = money(b);
    const l = look(b, m);
    const add = (b.params?.addons?.items || []).map((i) => addonName(i.id) + (i.n > 1 ? " ×" + i.n : "")).join(", ");
    const who = b.status === "blocked" ? (b.note || "Blocked") : b.name;
    const lines = b.status === "blocked" ? [`Blocked by staff${b.note ? ": " + b.note : ""}`] : [
      `Booking ${b.ref}`, `${room(b.studio)} · ${b.hours} h`, "",
      `Client: ${b.name}`, b.phone ? `Phone: ${b.phone}` : "", b.email ? `Email: ${b.email}` : "",
      add ? `Add-ons: ${add}` : "", b.note ? `Client note: ${b.note}` : "", "",
      `Total ฿${m.total.toLocaleString("en-US")} · Paid ฿${m.paid.toLocaleString("en-US")} · Balance due ฿${m.balance.toLocaleString("en-US")}`,
      b.params?.invoice?.requested ? "Tax invoice requested" : "",
      "", `Open in admin: ${siteUrl}/admin/b/${b.ref}`,
    ];
    return {
      summary: `[${l.tag}] ${shortRoom(b.studio)}${b.status === "blocked" ? "" : " Booking"} - ${who}`,
      description: lines.filter((x, i, a) => x || (a[i - 1] && a[i + 1])).join("\n"),
      location: room(b.studio),
      colorId: l.color,
      start: { dateTime: at(b.date, b.start_hour), timeZone: "Asia/Bangkok" },
      end: { dateTime: at(b.date, b.start_hour + b.hours), timeZone: "Asia/Bangkok" },
      status: "confirmed",
      transparency: "opaque",
    };
  }

  async function push(b) {
    const id = eventId(b);
    if (!shown(b) || !look(b, money(b))) {
      await call("DELETE", `/${id}`); // already gone is fine
      return;
    }
    const body = event(b);
    // Update in place (this also brings back an event that was deleted earlier); create if new.
    if (!(await call("PUT", `/${id}`, body))) await call("POST", "", { id, ...body });
  }

  function sync(b) {
    if (!ready || !b) return;
    if (b.status === "pending" || b.status === "error" || (b.status === "expired" && !b.paid_at)) return; // never on the calendar
    queue = queue.then(() => push(b)).catch((e) => console.warn(`[gcal] ${b.ref}: ${e.message}`));
  }
  return { ready, calendarId, sync, serviceEmail: key?.client_email || "" };
}

// Read-only .ics feed for "Add calendar → From URL" (Apple / Google). Slow to refresh in Google.
function icsFeed(bookings, { STUDIOS, siteUrl }) {
  const esc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (c) => "\\" + c);
  const fold = (line) => { const out = []; let s = line; while (s.length > 70) { out.push(s.slice(0, 70)); s = " " + s.slice(70); } out.push(s); return out.join("\r\n"); };
  const stamp = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const utc = (date, h) => stamp(new Date(Date.parse(date + "T00:00:00Z") + (h - 7) * 3600e3));
  const room = (id) => STUDIOS.get(id)?.name.en.replace(/^./, (c) => c.toUpperCase()) || id;
  const now = stamp(new Date());
  const events = bookings.filter((b) => shown(b) && look(b, money(b))).map((b) => {
    const m = money(b);
    const l = look(b, m);
    const who = b.status === "blocked" ? (b.note || "Blocked") : b.name;
    return ["BEGIN:VEVENT", `UID:${b.ref}@studios.yaru.ai`, `DTSTAMP:${now}`, `DTSTART:${utc(b.date, b.start_hour)}`, `DTEND:${utc(b.date, b.start_hour + b.hours)}`,
      `SUMMARY:${esc(`[${l.tag}] ${room(b.studio).split(" · ")[0]}${b.status === "blocked" ? "" : " Booking"} - ${who}`)}`, `LOCATION:${esc(room(b.studio))}`,
      `DESCRIPTION:${esc(b.status === "blocked" ? "Blocked by staff" : `Booking ${b.ref}\nPhone: ${b.phone || "-"}\nBalance due ฿${m.balance.toLocaleString("en-US")}\n${siteUrl}/admin/b/${b.ref}`)}`,
      "END:VEVENT"].map(fold).join("\r\n");
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Yaru Studio//Bookings//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:Yaru Studio Bookings", "X-WR-TIMEZONE:Asia/Bangkok", "REFRESH-INTERVAL;VALUE=DURATION:PT15M", "X-PUBLISHED-TTL:PT15M",
    ...events, "END:VCALENDAR"].join("\r\n") + "\r\n";
}

module.exports = { createCalendar, icsFeed };
