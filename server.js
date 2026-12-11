// Yaru Studio (studios.yaru.ai): hourly studio booking with Beam payment.
//
// Flow: the site asks /api/availability for a date, the customer picks studio + start + hours,
// /api/book holds those hours (one row per studio/date/hour, unique, so two people can never
// hold the same hour) and creates a Beam payment link that expires when the hold does. Beam's
// webhook (or a direct check from /booking) marks it paid. Unpaid holds are released after
// they expire. /admin (admin.js) is the staff backend; every booking is copied to Airtable (airtable.js).
//
// Env: DATABASE_URL (Postgres, required when deployed), BEAM_ENV (production|playground),
// BEAM_MERCHANT_ID, BEAM_API_KEY, BEAM_WEBHOOK_HMAC_KEY, ADMIN_PASSWORD, PUBLIC_BASE_URL,
// AIRTABLE_TOKEN (optional, turns on the Airtable copy).

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const express = require("express");
const CFG = require("./studios");
const { money } = require("./ops");
const { createSync } = require("./airtable");
const mountAdmin = require("./admin");
const { createCalendar, icsFeed } = require("./gcal");
const { createSeo } = require("./seo");
const compression = require("compression");
const { createPeak } = require("./peak");

const PORT = Number(process.env.PORT) || 3000;
const IS_DEPLOYED = process.env.REPLIT_DEPLOYMENT === "1";
const PUBLIC_DIR = path.join(__dirname, "public");
const LOCAL_FILE = path.join(__dirname, "data", "bookings.local.json");
const SITE_URL = "https://studios.yaru.ai";

const BEAM = {
  env: process.env.BEAM_ENV === "production" ? "production" : "playground",
  merchantId: process.env.BEAM_MERCHANT_ID || "",
  apiKey: process.env.BEAM_API_KEY || "",
  hmacKey: process.env.BEAM_WEBHOOK_HMAC_KEY || "",
};
BEAM.api =
  process.env.BEAM_API_BASE || // local testing against a mock only
  (BEAM.env === "production" ? "https://api.beamcheckout.com" : "https://playground.api.beamcheckout.com");
BEAM.ready = Boolean(BEAM.merchantId && BEAM.apiKey);
// Without Beam keys, local runs use a fake checkout (/booking?…&devpay=1). Never when deployed.
const DEV_PAY = !BEAM.ready && !IS_DEPLOYED;

const LINK_STATUS = { ACTIVE: "pending", PAID: "paid", EXPIRED: "expired", DISABLED: "expired", VOIDED: "refunded", REFUNDED: "refunded" };
const REF_RE = /^YS-[0-9A-F]{10}$/;
// Every bookable room: the 4 studios, then the classrooms and meeting room.
const ROOMS = [...CFG.studios, ...(CFG.classrooms || [])];
const STUDIOS = new Map(ROOMS.map((s) => [s.id, s]));
// Statuses that occupy hours on the calendar.
const HOLDING = ["pending", "paid", "confirmed", "completed", "blocked"];
// Copy of every booking in Airtable (no-op until AIRTABLE_TOKEN is set).
const isWeekendDate = (date) => [0, 6].includes(new Date(date + "T00:00:00Z").getUTCDay());
const airtable = createSync({
  STUDIOS, isWeekend: isWeekendDate,
  slotStartMs: (date, hour) => Date.parse(date + "T00:00:00Z") + hour * 3600e3 - 7 * 3600e3,
  addonName: (id) => (CFG.addons || []).find((a) => a.id === id)?.name.en || id,
});
// Google Calendar copy (no-op until GOOGLE_CALENDAR_ID + GOOGLE_CALENDAR_KEY are set).
const gcal = createCalendar({ STUDIOS, CFG, siteUrl: (process.env.PUBLIC_BASE_URL || SITE_URL).replace(/\/+$/, "") });
// PEAK invoices + receipts (peak.js); made in main() once the database is ready. Off until the PEAK_* secrets are set.
let peak = null;
const sync = (b) => { airtable.sync(b); gcal.sync(b); peak?.sync(b); };
// Private link for the read-only calendar feed. Changes when ADMIN_PASSWORD changes.
const icsToken = () => (process.env.ADMIN_PASSWORD ? crypto.createHash("sha256").update("ics|" + process.env.ADMIN_PASSWORD).digest("hex").slice(0, 24) : "");
// Release unpaid holds a little after Beam's link expires, in case a payment is mid-flight.
const HOLD_GRACE_MS = 2 * 60 * 1000;

// ---------------------------------------------------------------------------
// Time (Bangkok is UTC+7 all year)
// ---------------------------------------------------------------------------
const OFFSET_MS = 7 * 3600 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const todayBkk = (now = Date.now()) => new Date(now + OFFSET_MS).toISOString().slice(0, 10);
const addDays = (date, n) => new Date(Date.parse(date + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const slotStartMs = (date, hour) => Date.parse(date + "T00:00:00Z") + hour * 3600e3 - OFFSET_MS;
const validDate = (d) => DATE_RE.test(d) && new Date(d + "T00:00:00Z").toISOString().slice(0, 10) === d;
const hhmm = (h) => String(h).padStart(2, "0") + ":00";

// Why a studio/date/start/hours request can't be booked (null if it can).
// walkIn (the /tablet kiosk outside the rooms): the hour that is already running can still be booked.
function bookingProblem({ studio, date, start, hours }, now = Date.now(), { walkIn = false } = {}) {
  const s = STUDIOS.get(studio);
  if (!s) return "unknown studio";
  if (!validDate(date)) return "invalid date";
  if (date < todayBkk(now) || date > addDays(todayBkk(now), CFG.bookAheadDays)) return "date out of range";
  if (!Number.isInteger(start) || !Number.isInteger(hours)) return "invalid time";
  if (start < CFG.openHour || start + hours > CFG.closeHour) return "outside opening hours";
  if (hours < s.minHours || hours > CFG.maxHours) return "invalid duration";
  if (walkIn ? slotStartMs(date, start) + 3600e3 <= now : slotStartMs(date, start) < now + CFG.minLeadMinutes * 60e3) return "too soon";
  return null;
}
// Hourly rate for a date: weekday rate, or the weekend rate on Saturday/Sunday (rounded to ฿10).
const isWeekend = (date) => [0, 6].includes(new Date(date + "T00:00:00Z").getUTCDay());
const onDate = (n, date) => (isWeekend(date) && CFG.weekendUplift ? Math.round((n * (1 + CFG.weekendUplift)) / 10) * 10 : n);
const rateFor = (studio, date) => onDate(STUDIOS.get(studio).rate, date);
// Total in THB. Rooms with half/full-day prices never cost more than those:
// a half day covers up to 4 hours, a full day covers any longer booking. Same rule as app.js quote().
const roomPrice = (studio, date, hours) => {
  const s = STUDIOS.get(studio);
  let p = rateFor(studio, date) * hours;
  if (s.halfDay && hours <= 4) p = Math.min(p, onDate(s.halfDay, date));
  if (s.fullDay) p = Math.min(p, onDate(s.fullDay, date));
  return p;
};
const priceSatang = (studio, date, hours) => roomPrice(studio, date, hours) * 100;
// Add-ons picked for a booking, priced (THB). Unknown, unavailable or bad quantities are dropped, and
// only the dearest of a group (edit tiers) is kept. Same rule as app.js pickAddons().
function pickAddons(room, hours, wanted) {
  const isStudio = CFG.studios.includes(room);
  const items = [];
  for (const a of CFG.addons || []) {
    if (a.hidden || (a.studiosOnly && !isStudio)) continue;
    const want = Number(wanted?.[a.id]) || 0;
    const n = a.qty ? (a.qty.includes(want) ? want : 0) : want ? 1 : 0;
    if (!n) continue;
    const unit = (room.included || []).includes(a.id) ? 0 : a.price * (a.unit === "hour" ? hours : 1);
    items.push({ id: a.id, n, unit, fee: unit * n, group: a.group, name: a.name });
  }
  return items.filter((x) => !x.group || !items.some((y) => y.group === x.group && y !== x && (y.fee > x.fee || (y.fee === x.fee && items.indexOf(y) < items.indexOf(x)))));
}

// ---------------------------------------------------------------------------
// Storage: Postgres when DATABASE_URL is set; a local JSON file otherwise (local testing
// only: Replit deployments don't keep files written at runtime).
// Every held hour is a row in `slots` with primary key (studio, date, hour): that key is
// what makes double-booking impossible.
// ---------------------------------------------------------------------------
function createStore() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.PG_POOL_MAX) || 10 });
    // A dropped idle connection (database restart, network blip) must not crash the server.
    pool.on("error", (e) => console.warn("[db] idle client error:", e.message));
    const tx = async (fn) => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const out = await fn(c);
        await c.query("COMMIT");
        return out;
      } catch (e) {
        await c.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    };
    const insertSlots = (c, b) =>
      c.query("INSERT INTO slots (studio, date, hour, ref) SELECT $1, $2, h, $4 FROM generate_series($3::int, $3::int + $5::int - 1) h",
        [b.studio, b.date, b.start_hour, b.ref, b.hours]);
    return {
      kind: "postgres",
      async init() {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS bookings (
            id              SERIAL PRIMARY KEY,
            ref             TEXT NOT NULL UNIQUE,
            studio          TEXT NOT NULL,
            date            TEXT NOT NULL,
            start_hour      INTEGER NOT NULL,
            hours           INTEGER NOT NULL,
            name            TEXT NOT NULL,
            email           TEXT,
            phone           TEXT,
            note            TEXT,
            lang            TEXT,
            amount          INTEGER NOT NULL,
            currency        TEXT NOT NULL DEFAULT 'THB',
            status          TEXT NOT NULL DEFAULT 'pending',
            source          TEXT NOT NULL DEFAULT 'web',
            beam_env        TEXT,
            payment_link_id TEXT,
            payment_method  TEXT,
            hold_until      TIMESTAMPTZ,
            params          JSONB,
            created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
            paid_at         TIMESTAMPTZ
          );
          CREATE INDEX IF NOT EXISTS bookings_date ON bookings (date);
          CREATE INDEX IF NOT EXISTS bookings_link ON bookings (payment_link_id);
          CREATE TABLE IF NOT EXISTS slots (
            studio TEXT NOT NULL,
            date   TEXT NOT NULL,
            hour   INTEGER NOT NULL,
            ref    TEXT NOT NULL,
            PRIMARY KEY (studio, date, hour)
          );
          CREATE INDEX IF NOT EXISTS slots_ref ON slots (ref);
        `);
      },
      // Expire unpaid holds and free their hours.
      async sweep(now = Date.now()) {
        await tx(async (c) => {
          const r = await c.query(
            "UPDATE bookings SET status = 'expired' WHERE status = 'pending' AND hold_until < $1 RETURNING ref",
            [new Date(now - HOLD_GRACE_MS)]
          );
          if (r.rowCount) await c.query("DELETE FROM slots WHERE ref = ANY($1)", [r.rows.map((x) => x.ref)]);
        });
      },
      // Save the booking and hold its hours, all or nothing. False if any hour is taken.
      async reserve(b) {
        try {
          await tx(async (c) => {
            await c.query(
              `INSERT INTO bookings (ref, studio, date, start_hour, hours, name, email, phone, note, lang, amount, status,
                                     source, beam_env, hold_until, params)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
              [b.ref, b.studio, b.date, b.start_hour, b.hours, b.name, b.email, b.phone, b.note, b.lang, b.amount,
                b.status, b.source, b.beam_env, b.hold_until, b.params || {}]
            );
            await insertSlots(c, b);
          });
          return true;
        } catch (e) {
          if (e.code === "23505") return false;
          throw e;
        }
      },
      async taken(date) {
        const r = await pool.query(
          "SELECT s.studio, s.hour, b.status FROM slots s JOIN bookings b ON b.ref = s.ref WHERE s.date = $1", [date]);
        return r.rows;
      },
      async update(ref, fields) {
        const keys = Object.keys(fields);
        await pool.query(`UPDATE bookings SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")} WHERE ref = $1`,
          [ref, ...keys.map((k) => fields[k])]);
      },
      async mergeParams(ref, obj) {
        await pool.query("UPDATE bookings SET params = COALESCE(params, '{}'::jsonb) || $2::jsonb WHERE ref = $1", [ref, JSON.stringify(obj)]);
      },
      // PEAK documents per payment live in params.peak_docs[key]. claimPeak sets one only if it is missing,
      // failed, or stuck "working" for 10+ minutes — atomically, so a payment never gets documents twice.
      async claimPeak(ref, key, obj) {
        const r = await pool.query(
          `UPDATE bookings SET params = COALESCE(params, '{}'::jsonb) || jsonb_build_object('peak_docs', COALESCE(params->'peak_docs', '{}'::jsonb) || jsonb_build_object($2::text, $3::jsonb))
           WHERE ref = $1 AND (params->'peak_docs'->$2 IS NULL OR params->'peak_docs'->$2->>'state' = 'failed'
             OR (params->'peak_docs'->$2->>'state' = 'working' AND (params->'peak_docs'->$2->>'at')::timestamptz < now() - interval '10 minutes'))
           RETURNING ref`, [ref, key, JSON.stringify(obj)]);
        return r.rowCount === 1;
      },
      async setPeakDoc(ref, key, obj) {
        await pool.query(`UPDATE bookings SET params = COALESCE(params, '{}'::jsonb) || jsonb_build_object('peak_docs', COALESCE(params->'peak_docs', '{}'::jsonb) || jsonb_build_object($2::text, $3::jsonb)) WHERE ref = $1`,
          [ref, key, JSON.stringify(obj)]);
      },
      async byRef(ref) {
        return (await pool.query("SELECT * FROM bookings WHERE ref = $1", [ref])).rows[0] || null;
      },
      async byLink(id) {
        return (await pool.query("SELECT * FROM bookings WHERE payment_link_id = $1", [id])).rows[0] || null;
      },
      // Paid, once. A pending hold just becomes paid. An expired one (paid after its hold ran
      // out) gets its hours back if they're still free, else becomes 'conflict' for the team
      // to rebook or refund. Returns the updated row, or null if it was already settled.
      async markPaid(ref, fields, paidAt) {
        return tx(async (c) => {
          const b = (await c.query("SELECT * FROM bookings WHERE ref = $1 FOR UPDATE", [ref])).rows[0];
          if (!b || !["pending", "expired"].includes(b.status)) return null;
          let status = "paid";
          if (b.status === "expired") {
            await c.query("SAVEPOINT reclaim");
            try {
              await insertSlots(c, b);
            } catch (e) {
              if (e.code !== "23505") throw e;
              await c.query("ROLLBACK TO SAVEPOINT reclaim");
              status = "conflict";
            }
          }
          const keys = Object.keys(fields);
          const r = await c.query(
            `UPDATE bookings SET status = $2, paid_at = COALESCE(paid_at, $3)${keys.map((k, i) => `, ${k} = $${i + 4}`).join("")}
             WHERE ref = $1 RETURNING *`,
            [ref, status, paidAt, ...keys.map((k) => fields[k])]
          );
          return r.rows[0];
        });
      },
      // Free a booking's hours and set its status (cancel, unblock, customer abandoned checkout).
      async release(ref, status, onlyFrom) {
        return tx(async (c) => {
          const r = await c.query(
            `UPDATE bookings SET status = $2 WHERE ref = $1 ${onlyFrom ? "AND status = ANY($3)" : ""} RETURNING ref`,
            onlyFrom ? [ref, status, onlyFrom] : [ref, status]
          );
          if (r.rowCount) await c.query("DELETE FROM slots WHERE ref = $1", [ref]);
          return r.rowCount === 1;
        });
      },
      // Move a booking's hours (reschedule / restore), all or nothing. False if any new hour is taken.
      async move(ref, to) {
        try {
          await tx(async (c) => {
            await c.query("DELETE FROM slots WHERE ref = $1", [ref]);
            const r = await c.query("UPDATE bookings SET studio = $2, date = $3, start_hour = $4, hours = $5 WHERE ref = $1 RETURNING *",
              [ref, to.studio, to.date, to.start_hour, to.hours]);
            await insertSlots(c, r.rows[0]);
          });
          return true;
        } catch (e) {
          if (e.code === "23505") return false;
          throw e;
        }
      },
      async list({ fromDate } = {}) {
        const r = fromDate
          ? await pool.query("SELECT * FROM bookings WHERE date >= $1 ORDER BY date, start_hour, studio", [fromDate])
          : await pool.query("SELECT * FROM bookings ORDER BY created_at DESC");
        return r.rows;
      },
    };
  }

  if (IS_DEPLOYED) throw new Error("DATABASE_URL is not set. Create a PostgreSQL database in Replit before deploying.");
  console.warn("[bookings] DATABASE_URL not set — saving to", LOCAL_FILE, "(local testing only)");
  const read = () => (fs.existsSync(LOCAL_FILE) ? JSON.parse(fs.readFileSync(LOCAL_FILE, "utf8")) : { bookings: [], slots: [] });
  const write = (db) => fs.writeFileSync(LOCAL_FILE, JSON.stringify(db, null, 2));
  const hoursOf = (b) => Array.from({ length: b.hours }, (_, i) => b.start_hour + i);
  const free = (db, b) => !db.slots.some((s) => s.studio === b.studio && s.date === b.date && hoursOf(b).includes(s.hour));
  const hold = (db, b) => hoursOf(b).forEach((hour) => db.slots.push({ studio: b.studio, date: b.date, hour, ref: b.ref }));
  return {
    kind: "local-file",
    async init() {
      fs.mkdirSync(path.dirname(LOCAL_FILE), { recursive: true });
    },
    async sweep(now = Date.now()) {
      const db = read();
      const gone = db.bookings.filter((b) => b.status === "pending" && Date.parse(b.hold_until) < now - HOLD_GRACE_MS);
      if (!gone.length) return;
      gone.forEach((b) => (b.status = "expired"));
      const refs = new Set(gone.map((b) => b.ref));
      db.slots = db.slots.filter((s) => !refs.has(s.ref));
      write(db);
    },
    async reserve(b) {
      const db = read();
      if (!free(db, b)) return false;
      db.bookings.push({ id: db.bookings.length + 1, currency: "THB", created_at: new Date().toISOString(), paid_at: null, ...b });
      hold(db, b);
      write(db);
      return true;
    },
    async taken(date) {
      const db = read();
      return db.slots.filter((s) => s.date === date)
        .map((s) => ({ studio: s.studio, hour: s.hour, status: db.bookings.find((b) => b.ref === s.ref)?.status }));
    },
    async update(ref, fields) {
      const db = read();
      Object.assign(db.bookings.find((b) => b.ref === ref) || {}, fields);
      write(db);
    },
    async mergeParams(ref, obj) {
      const db = read();
      const b = db.bookings.find((x) => x.ref === ref);
      if (b) b.params = { ...(b.params || {}), ...obj };
      write(db);
    },
    async byRef(ref) {
      return read().bookings.find((b) => b.ref === ref) || null;
    },
    async claimPeak(ref, key, obj) {
      const db = read();
      const b = db.bookings.find((x) => x.ref === ref);
      const cur = b?.params?.peak_docs?.[key];
      if (!b || (cur && !(cur.state === "failed" || (cur.state === "working" && Date.parse(cur.at) < Date.now() - 600e3)))) return false;
      b.params = { ...(b.params || {}), peak_docs: { ...(b.params?.peak_docs || {}), [key]: obj } };
      write(db);
      return true;
    },
    async setPeakDoc(ref, key, obj) {
      const db = read();
      const b = db.bookings.find((x) => x.ref === ref);
      if (b) b.params = { ...(b.params || {}), peak_docs: { ...(b.params?.peak_docs || {}), [key]: obj } };
      write(db);
    },
    async byLink(id) {
      return read().bookings.find((b) => b.payment_link_id === id) || null;
    },
    async markPaid(ref, fields, paidAt) {
      const db = read();
      const b = db.bookings.find((x) => x.ref === ref);
      if (!b || !["pending", "expired"].includes(b.status)) return null;
      let status = "paid";
      if (b.status === "expired") {
        if (free(db, b)) hold(db, b);
        else status = "conflict";
      }
      Object.assign(b, fields, { status, paid_at: b.paid_at || paidAt });
      write(db);
      return { ...b };
    },
    async release(ref, status, onlyFrom) {
      const db = read();
      const b = db.bookings.find((x) => x.ref === ref);
      if (!b || (onlyFrom && !onlyFrom.includes(b.status))) return false;
      b.status = status;
      db.slots = db.slots.filter((s) => s.ref !== ref);
      write(db);
      return true;
    },
    async move(ref, to) {
      const db = read();
      const b = db.bookings.find((x) => x.ref === ref);
      if (!b) return false;
      const others = { ...db, slots: db.slots.filter((s) => s.ref !== ref) };
      const next = { ...b, ...to };
      if (!free(others, next)) return false;
      Object.assign(b, to);
      db.slots = others.slots;
      hold(db, b);
      write(db);
      return true;
    },
    async list({ fromDate } = {}) {
      const all = read().bookings;
      return fromDate
        ? all.filter((b) => b.date >= fromDate).sort((a, b) => (a.date + hhmm(a.start_hour) + a.studio).localeCompare(b.date + hhmm(b.start_hour) + b.studio))
        : all.slice().reverse();
    },
  };
}

// ---------------------------------------------------------------------------
// Beam API (same account and conventions as start.yaru.ai)
// ---------------------------------------------------------------------------
async function beamRequest(method, urlPath, body, idempotencyKey) {
  const headers = {
    Authorization: "Basic " + Buffer.from(`${BEAM.merchantId}:${BEAM.apiKey}`).toString("base64"),
    "Content-Type": "application/json",
  };
  if (idempotencyKey) headers["x-beam-idempotency-key"] = idempotencyKey;
  const res = await fetch(BEAM.api + urlPath, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`Beam ${method} ${urlPath} -> ${res.status} ${data?.error?.errorCode || ""} ${data?.error?.errorMessage || ""}`.trim());
    err.status = res.status;
    throw err;
  }
  return data;
}

// Beam signs the raw request body with HMAC-SHA256 (base64 key, base64 signature).
function validBeamSignature(rawBody, signature) {
  if (!BEAM.hmacKey || !signature) return false;
  const expected = crypto.createHmac("sha256", Buffer.from(BEAM.hmacKey, "base64")).update(rawBody).digest();
  const given = Buffer.from(signature, "base64");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

// A "paid" message only counts for this exact booking: same reference, amount (satang), THB.
function mismatch(b, { amount, currency, referenceId }) {
  const problems = [];
  if (Number(amount) !== Number(b.amount)) problems.push(`amount ${amount} != ${b.amount}`);
  if (currency !== "THB") problems.push(`currency ${currency}`);
  if (referenceId !== undefined && referenceId !== b.ref) problems.push(`reference ${referenceId}`);
  return problems;
}

async function confirmPaid(store, b, source, extra = {}, fields = {}) {
  const updated = await store.markPaid(b.ref, fields, extra.paidAt || new Date().toISOString());
  if (updated) {
    await store.mergeParams(b.ref, { _beam: { ...(b.params?._beam || {}), ...extra.beam, confirmed_by: source, confirmed_at: new Date().toISOString() } });
    if (updated.status === "conflict") console.warn(`[booking] ${b.ref} PAID after its hold expired and the hours were taken — rebook or refund`);
    else console.log(`[booking] ${b.ref} paid via ${source}`);
  }
  const fresh = await store.byRef(b.ref);
  if (updated) sync(fresh);
  return fresh;
}

// Backup for a missed webhook: ask Beam about a pending booking's link.
async function refreshFromBeam(store, b) {
  if (!BEAM.ready || !["pending", "expired"].includes(b.status) || !b.payment_link_id || b.beam_env !== BEAM.env) return b;
  const link = await beamRequest("GET", `/api/v1/payment-links/${encodeURIComponent(b.payment_link_id)}`);
  if (LINK_STATUS[link.status] !== "paid") return b;
  const problems = mismatch(b, { amount: link.order?.netAmount, currency: link.order?.currency, referenceId: link.order?.referenceId });
  if (problems.length) {
    console.warn(`[beam] ${b.ref}: paid link does not match (${problems.join(", ")}); not marked paid`);
    return b;
  }
  return confirmPaid(store, b, "beam_api_refresh");
}

// A Beam balance link (made by staff in /admin) was paid: add it to the booking's payments, once.
async function balancePaid(store, ref, event) {
  const b = await store.byRef(ref);
  const links = b?.params?.balance_links || [];
  const link = links.find((l) => l.id === event.paymentLinkId);
  if (!b || !link) return console.warn(`[beam] balance link ${event.paymentLinkId} not found on ${ref}`);
  const payments = b.params?.payments || [];
  if (payments.some((p) => p.id === link.id)) return;
  const amount = Number(event.order?.netAmount) / 100;
  if (event.order?.currency !== "THB" || Math.round(amount * 100) !== Math.round(link.amount_thb * 100)) {
    return console.warn(`[beam] balance link for ${ref} paid ${amount} ${event.order?.currency}, expected ${link.amount_thb} THB; not recorded`);
  }
  const at = new Date().toISOString();
  await store.mergeParams(ref, {
    payments: [...payments, { id: link.id, type: "balance", amount, method: "Beam link", at, online: true }],
    balance_links: links.map((l) => (l.id === link.id ? { ...l, status: "paid", paid_at: at } : l)),
    history: [...(b.params?.history || []), { at, by: "Beam", action: "balance paid online", detail: "฿" + amount.toLocaleString("en-US") }],
  });
  console.log(`[booking] ${ref} balance paid via Beam link`);
  sync(await store.byRef(ref));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clip = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const baht = (satang) => "฿" + (Number(satang || 0) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const csvCell = (v) => {
  let s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const newRef = () => "YS-" + crypto.randomBytes(5).toString("hex").toUpperCase();
function siteBase(req) {
  return (process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get("host")}` || SITE_URL).replace(/\/+$/, "");
}

// Naive per-IP limit so a bot can't hold every hour: 20 booking attempts per 10 min.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 10000) hits.clear();
  return recent.length > 20;
}

function checkAdmin(req, res, next) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) return res.status(503).send("Admin is disabled: set ADMIN_PASSWORD in Replit Secrets.");
  const [scheme, encoded] = (req.headers.authorization || "").split(" ");
  const pair = scheme === "Basic" && encoded ? Buffer.from(encoded, "base64").toString() : "";
  const given = pair.split(":").slice(1).join(":");
  // Staff log in with their own name as the username, so changes show who made them.
  req.adminUser = clip(pair.split(":")[0], 40) || "staff";
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  if (crypto.timingSafeEqual(a, b)) return next();
  res.set("WWW-Authenticate", 'Basic realm="Yaru Studio admin", charset="UTF-8"').status(401).send("Login required");
}

// Public view of a booking: no name, email or phone.
const publicBooking = (b) => ({
  ref: b.ref, status: ["confirmed", "completed"].includes(b.status) ? "paid" : b.status, studio: b.studio, date: b.date, start: b.start_hour, hours: b.hours,
  amount: Number(b.amount) / 100, currency: b.currency || "THB",
  total: b.params?.payment?.total_thb ?? Number(b.amount) / 100, balance: money(b).balance,
  holdUntil: b.status === "pending" && b.hold_until ? new Date(b.hold_until).toISOString() : null,
  taxInvoice: Boolean(b.params?.invoice?.requested),
});

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
async function main() {
  const store = createStore();
  await store.init();
  peak = createPeak({ store, STUDIOS, hhmm });

  const app = express();
  // gzip/deflate for HTML, CSS, JS and JSON (images, video and woff2 are already compressed and skipped).
  app.use(compression());
  app.disable("x-powered-by");
  app.set("trust proxy", true);

  // Beam webhook: raw body for the signature, so registered before express.json().
  app.post("/api/beam/webhook", express.raw({ type: "*/*", limit: "1mb" }), async (req, res) => {
    if (!BEAM.hmacKey) return res.status(503).send("Webhook key not configured");
    if (!validBeamSignature(req.body, req.get("x-beam-signature"))) return res.status(401).send("Bad signature");
    let event;
    try {
      event = JSON.parse(req.body.toString("utf8"));
    } catch {
      return res.status(400).send("Bad JSON");
    }
    const type = req.get("x-beam-event") || "";
    try {
      if (type === "payment_link.paid" && event.paymentLinkId) {
        const b = await store.byLink(event.paymentLinkId);
        const bal = /^(YS-[0-9A-F]{10})-B\d+$/.exec(String(event.order?.referenceId || ""));
        if (!b && bal) await balancePaid(store, bal[1], event);
        else if (!b) console.warn(`[beam] payment_link.paid for unknown link ${event.paymentLinkId}`);
        else {
          const problems = mismatch(b, { amount: event.order?.netAmount, currency: event.order?.currency, referenceId: event.order?.referenceId });
          if (problems.length) {
            console.warn(`[beam] payment_link.paid for ${b.ref} does not match (${problems.join(", ")}); not marked paid`);
            await store.mergeParams(b.ref, { _beam: { ...(b.params?._beam || {}), mismatch: problems.join(", ") } });
          } else {
            await confirmPaid(store, b, "payment_link.paid", { beam: { payment_link_id: event.paymentLinkId } });
          }
        }
      } else if (type === "charge.succeeded" && event.source === "PAYMENT_LINK" && event.sourceId) {
        // Carries the payment method and charge ID; also confirms payment when the amount matches.
        const b = await store.byLink(event.sourceId);
        if (b) {
          await store.update(b.ref, { payment_method: event.paymentMethod?.paymentMethodType || b.payment_method || null });
          const beam = { ...(b.params?._beam || {}), charge_id: event.chargeId || null };
          await store.mergeParams(b.ref, { _beam: beam });
          if (event.status === "SUCCEEDED" && !mismatch(b, { amount: event.amount, currency: event.currency, referenceId: event.referenceId || undefined }).length) {
            await confirmPaid(store, { ...b, params: { ...b.params, _beam: beam } }, "charge.succeeded", { paidAt: event.transactionTime });
          }
        }
      } else if (type === "refund.succeeded" && REF_RE.test(String(event.referenceId || ""))) {
        // A refund in Beam is recorded on the booking. It does NOT free the hours: cancel the
        // booking in /admin for that.
        const b = await store.byRef(event.referenceId);
        if (b) {
          const refunds = (b.params?._refunds || []).filter((r) => r.refund_id !== event.refundId);
          refunds.push({ refund_id: event.refundId, charge_id: event.chargeId, amount: event.amount, at: event.transactionTime || new Date().toISOString() });
          await store.mergeParams(b.ref, { _refunds: refunds });
          sync(await store.byRef(b.ref));
          console.log(`[beam] booking ${b.ref} refund ${event.refundId}`);
        }
      }
      res.status(200).send("ok");
    } catch (err) {
      console.error(`[beam] webhook ${type} failed:`, err.message);
      res.status(500).send("error"); // Beam retries
    }
  });

  app.use(express.json({ limit: "10kb" }));
  app.use(express.urlencoded({ extended: false, limit: "10kb" }));

  // Studios and rules for the site. Same file the server prices from.
  app.get("/api/config", (_req, res) => {
    res.set("Cache-Control", "no-cache");
    res.json({ ...CFG, today: todayBkk(), devPay: DEV_PAY });
  });

  // Hours taken on a date, per studio, plus the earliest bookable start today.
  app.get("/api/availability", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const date = clip(req.query.date, 10);
    if (!validDate(date)) return res.status(400).json({ message: "Invalid date" });
    try {
      await store.sweep();
      const taken = Object.fromEntries(ROOMS.map((s) => [s.id, []]));
      for (const t of await store.taken(date)) if (taken[t.studio] && HOLDING.includes(t.status)) taken[t.studio].push(t.hour);
      // Hours that start too soon (or have passed) count as unavailable.
      // The tablet kiosk (?kiosk=1) can still book the hour that is running now.
      const kiosk = req.query.kiosk === "1";
      const minStart = kiosk ? Date.now() - 3600e3 + 1 : Date.now() + CFG.minLeadMinutes * 60e3;
      const past = [];
      for (let h = CFG.openHour; h < CFG.closeHour; h++) if (slotStartMs(date, h) < minStart) past.push(h);
      res.json({ date, today: todayBkk(), taken, past });
    } catch (err) {
      console.error("[availability]", err.message);
      res.status(500).json({ message: "error" });
    }
  });

  app.post("/api/book", async (req, res) => {
    if (rateLimited(req.ip)) return res.status(429).json({ code: "rate_limited", message: "Too many requests" });
    const want = {
      studio: clip(req.body?.studio, 10),
      date: clip(req.body?.date, 10),
      start: Number(req.body?.start),
      hours: Number(req.body?.hours),
    };
    const name = clip(req.body?.name, 100);
    const email = clip(req.body?.email, 254).toLowerCase();
    const phone = clip(req.body?.phone, 30).replace(/[^\d+]/g, "");
    const note = clip(req.body?.note, 500);
    const lang = req.body?.lang === "en" ? "en" : "th";
    const kiosk = req.body?.kiosk === true; // booked on the /tablet outside the rooms
    const problem = bookingProblem(want, Date.now(), { walkIn: kiosk });
    if (problem) return res.status(400).json({ code: "invalid_slot", message: problem });
    if (!name || !EMAIL_RE.test(email) || phone.replace(/\D/g, "").length < 9) {
      return res.status(400).json({ code: "invalid_contact", message: "Name, email and phone are required" });
    }
    // Tax invoice asked for at checkout: staff check the details and send it (PEAK makes it as a draft for them).
    let invoice;
    if (req.body?.tax && typeof req.body.tax === "object") {
      const t = req.body.tax;
      invoice = { requested: true, from: "checkout", requested_at: new Date().toISOString(), kind: t.kind === "person" ? "person" : "company",
        company: clip(t.name, 200), tax_id: clip(t.id, 20).replace(/\D/g, ""), branch: clip(t.branch, 5).replace(/\D/g, "") || "00000", address: clip(t.address, 500) };
      if (invoice.kind === "person") invoice.branch = "";
      if (!invoice.company || invoice.tax_id.length !== 13 || !invoice.address) return res.status(400).json({ code: "invalid_tax", message: "Tax invoice details incomplete" });
    }
    if (!BEAM.ready && !DEV_PAY) return res.status(503).json({ code: "payments_off", message: "Payments are not configured" });

    const s = STUDIOS.get(want.studio);
    const ref = newRef();
    // Add-ons (teleprompter, editing, clips…).
    const picked = pickAddons(s, want.hours, req.body?.addons);
    const addons = { items: picked.map(({ id, n, fee }) => ({ id, n, fee })) };
    const roomSatang = priceSatang(want.studio, want.date, want.hours);
    const totalSatang = roomSatang + picked.reduce((sum, x) => sum + x.fee, 0) * 100;
    // Online we only take the non-refundable deposit (whole baht, rounded up); the balance is paid at the studio.
    const rate = CFG.depositRate > 0 && CFG.depositRate < 1 ? CFG.depositRate : 1;
    const amount = rate < 1 ? Math.ceil((totalSatang * rate) / 100) * 100 : totalSatang;
    if (rate < 1 && req.body?.agree !== true) return res.status(400).json({ code: "terms", message: "Deposit terms not accepted" });
    const payment = { total_thb: totalSatang / 100, deposit_thb: amount / 100, balance_thb: (totalSatang - amount) / 100, deposit_rate: rate, terms_accepted_at: new Date().toISOString() };
    const holdUntil = new Date(Date.now() + CFG.holdMinutes * 60e3);
    const booking = {
      ref, studio: want.studio, date: want.date, start_hour: want.start, hours: want.hours, name, email, phone, note, lang,
      amount, status: "pending", source: kiosk ? "tablet" : "web", beam_env: BEAM.ready ? BEAM.env : "dev", hold_until: holdUntil.toISOString(),
      params: { referrer: clip(req.body?.referrer, 300), addons, payment, ...(invoice ? { invoice } : {}) },
    };
    try {
      await store.sweep();
      if (!(await store.reserve(booking))) return res.status(409).json({ code: "taken", message: "Those hours were just taken" });
    } catch (err) {
      console.error(`[book] ${ref} reserve failed:`, err.message);
      return res.status(500).json({ code: "error", message: "Could not hold the slot" });
    }

    const base = siteBase(req);
    const back = `${base}/booking?ref=${ref}`;
    if (DEV_PAY) {
      console.log(`[book] ${ref} held (${want.studio} ${want.date} ${hhmm(want.start)}+${want.hours}h) — dev checkout`);
      return res.json({ ref, url: `${back}&devpay=1` });
    }
    try {
      const time = `${want.date} ${hhmm(want.start)}–${hhmm(want.start + want.hours)}`;
      const link = await beamRequest("POST", "/api/v1/payment-links", {
        order: {
          currency: "THB",
          netAmount: amount,
          description: `Yaru Studio – ${s.name.en} – ${time}`,
          referenceId: ref,
          orderItems: rate < 1
            // Deposit: one line, so the items add up to what's charged. The full breakdown is in the booking record.
            ? [{ itemName: `${lang === "th" ? "มัดจำ" : "Deposit"} ${Math.round(rate * 100)}% · ${s.name[lang]} · ${time}`, price: amount, quantity: 1, productId: want.studio }]
            : [{ itemName: `${s.name[lang]} · ${time}`, price: roomSatang, quantity: 1, productId: want.studio }]
              .concat(picked.filter((x) => x.fee).map((x) => ({ itemName: x.name[lang], price: x.unit * 100, quantity: x.n, productId: x.id }))),
        },
        // The account has no default methods for API links, so list them (Beam rejects a link with none).
        linkSettings: {
          card: { isEnabled: true },
          qrPromptPay: { isEnabled: true },
          eWallets: { isEnabled: true },
          mobileBanking: { isEnabled: true },
          cardInstallments: { isEnabled: false },
          buyNowPayLater: { isEnabled: false },
        },
        redirectUrl: back,
        cancelUrl: `${back}&cancelled=1`,
        expiresAt: holdUntil.toISOString(), // the link dies with the hold
      }, ref);
      await store.update(ref, { payment_link_id: link.id });
      console.log(`[book] ${ref} held (${want.studio} ${want.date} ${hhmm(want.start)}+${want.hours}h, ${baht(amount)})`);
      res.json({ ref, url: link.url });
    } catch (err) {
      console.error(`[book] ${ref} payment link failed:`, err.message);
      await store.release(ref, "error").catch(() => {});
      res.status(502).json({ code: "payment_error", message: "Could not start payment" });
    }
  });

  // Booking status for /booking. Pending ones are checked with Beam directly (the redirect
  // can beat the webhook), at most every 5 s per booking.
  const statusChecks = new Map();
  app.get("/api/booking", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const ref = clip(req.query.ref, 20);
    if (!REF_RE.test(ref)) return res.status(400).json({ message: "Invalid booking" });
    try {
      await store.sweep();
      let b = await store.byRef(ref);
      if (!b) return res.status(404).json({ message: "Not found" });
      if (["pending", "expired"].includes(b.status) && Date.now() - (statusChecks.get(ref) || 0) > 5000) {
        statusChecks.set(ref, Date.now());
        if (statusChecks.size > 5000) statusChecks.clear();
        b = await refreshFromBeam(store, b).catch((e) => (console.warn("[status]", ref, e.message), b));
      }
      res.json(publicBooking(b));
    } catch (err) {
      console.error("[status]", ref, err.message);
      res.status(500).json({ message: "error" });
    }
  });

  // Customer came back via Beam's cancel button: free the hours now instead of waiting for
  // the hold to run out (after one last check that they didn't pay).
  app.post("/api/booking/abandon", async (req, res) => {
    const ref = clip(req.body?.ref, 20);
    if (!REF_RE.test(ref)) return res.status(400).json({ message: "Invalid booking" });
    let b = await store.byRef(ref);
    if (!b) return res.status(404).json({ message: "Not found" });
    if (b.status === "pending") {
      b = await refreshFromBeam(store, b).catch(() => b);
      if (b.status === "pending") {
        await store.release(ref, "expired", ["pending"]);
        await store.mergeParams(ref, { abandoned_at: new Date().toISOString() });
      }
    }
    res.json(publicBooking(await store.byRef(ref)));
  });

  // Local testing only: pretend Beam took the payment.
  if (DEV_PAY) {
    app.post("/api/dev/pay", async (req, res) => {
      const b = await store.byRef(clip(req.body?.ref, 20));
      if (!b) return res.status(404).json({ message: "Not found" });
      res.json(publicBooking(await confirmPaid(store, b, "dev_pay")));
    });
  }

  // Staff backend (/admin): see admin.js.
  mountAdmin(app, { store, CFG, ROOMS, STUDIOS, esc, hhmm, clip, todayBkk, addDays, validDate, newRef, pickAddons, roomPrice,
    checkAdmin, BEAM, beamRequest, siteBase, sync, airtable, csvCell, gcal, icsToken, peak });

  // Read-only calendar feed (Add calendar → From URL). The token in the link is the password.
  app.get("/calendar/:file", async (req, res) => {
    const t = icsToken();
    if (!t || req.params.file !== t + ".ics") return res.status(404).send("Not found");
    const from = addDays(todayBkk(), -30);
    const list = (await store.list()).filter((b) => b.date >= from);
    res.set("Content-Type", "text/calendar; charset=utf-8").set("Cache-Control", "no-store");
    res.send(icsFeed(list, { STUDIOS, siteUrl: (process.env.PUBLIC_BASE_URL || SITE_URL).replace(/\/+$/, "") }));
  });

  app.get("/healthz", (_req, res) => res.json({ ok: true, storage: store.kind, beam: BEAM.ready ? BEAM.env : DEV_PAY ? "dev" : "off", webhook: Boolean(BEAM.hmacKey) }));

  // Same as /healthz: Replit's hosting reserves /healthz on published apps, so this is the one to check there.
  // ---- /tablet: booking kiosk on the tablets outside the rooms ----------------------
  // Anyone can book and pay by scanning a QR (same /api/book flow, kiosk: true). Staff enter the
  // TABLET_PIN (Replit Secret) and book free: a ฿0 confirmed booking marked "Tablet (staff)".
  // /tablet = any room (the loose tablet); /tablet-1 … /tablet-4 = the tablet mounted outside that studio,
  // which shows its own studio first (tablet.html reads the number from the URL).
  app.get(["/tablet", "/tablet-:n([1-4])"], (_req, res) => res.set("Cache-Control", "no-cache").set("X-Robots-Tag", "noindex, nofollow").sendFile(path.join(PUBLIC_DIR, "tablet.html")));
  const pinFails = new Map(); // ip -> recent wrong-PIN times
  const pinLocked = (ip) => (pinFails.get(ip) || []).filter((t) => Date.now() - t < 15 * 60e3).length >= 5;
  const pinOk = (pin) => {
    const want = String(process.env.TABLET_PIN || "");
    if (!/^\d{4}$/.test(want)) return false; // TABLET_PIN must be exactly 4 digits
    const h = (v) => crypto.createHash("sha256").update(String(v)).digest();
    return crypto.timingSafeEqual(h(pin), h(want));
  };
  app.get("/api/tablet/config", (_req, res) => res.set("Cache-Control", "no-store").json({ staff: /^\d{4}$/.test(String(process.env.TABLET_PIN || "")) }));
  app.post("/api/tablet/staff", async (req, res) => {
    const ip = req.ip;
    if (pinLocked(ip)) return res.status(429).json({ code: "locked", message: "Too many wrong PINs. Try again in 15 minutes." });
    if (!pinOk(clip(req.body?.pin, 20))) {
      pinFails.set(ip, [...(pinFails.get(ip) || []), Date.now()].slice(-10));
      if (pinFails.size > 10000) pinFails.clear();
      return res.status(403).json({ code: "bad_pin", message: "Wrong PIN" });
    }
    pinFails.delete(ip);
    const want = { studio: clip(req.body?.studio, 10), date: clip(req.body?.date, 10), start: Number(req.body?.start), hours: Number(req.body?.hours) };
    const name = clip(req.body?.name, 100);
    if (!name) return res.status(400).json({ code: "invalid_contact", message: "Name needed" });
    const problem = bookingProblem(want, Date.now(), { walkIn: true });
    if (problem) return res.status(400).json({ code: "invalid_slot", message: problem });
    const ref = newRef(), at = new Date().toISOString();
    const booking = {
      ref, studio: want.studio, date: want.date, start_hour: want.start, hours: want.hours, name, email: null, phone: null,
      note: clip(req.body?.note, 300), lang: "en", amount: 0, status: "confirmed", source: "tablet", beam_env: null, hold_until: null,
      params: { staff: true, payment: { total_thb: 0, deposit_thb: 0, balance_thb: 0 }, history: [{ at, by: name, action: "created", detail: "staff booking on the tablet (free)" }] },
    };
    try {
      await store.sweep();
      if (!(await store.reserve(booking))) return res.status(409).json({ code: "taken", message: "Those hours were just taken" });
    } catch (err) {
      console.error(`[tablet] ${ref} reserve failed:`, err.message);
      return res.status(500).json({ code: "error", message: "Could not book" });
    }
    console.log(`[tablet] ${ref} staff booking ${want.studio} ${want.date} ${hhmm(want.start)}+${want.hours}h by ${name}`);
    sync(await store.byRef(ref));
    res.json({ ref });
  });

  app.get("/api/health", (_req, res) => res.json({ ok: true, storage: store.kind, beam: BEAM.ready ? BEAM.env : DEV_PAY ? "dev" : "off", webhook: Boolean(BEAM.hmacKey), calendar: gcal.ready, airtable: airtable.ready, peak: peak.ready }));

  // SEO: server-rendered home page, robots.txt, sitemap.xml, noindex on non-canonical hosts (seo.js).
  const seo = createSeo({ CFG, publicDir: PUBLIC_DIR, siteUrl: SITE_URL, clientConfig: () => ({ ...CFG, today: todayBkk(), devPay: DEV_PAY }) });
  seo.mount(app);

  app.get("/booking", (_req, res) => res.set("Cache-Control", "no-cache").sendFile(path.join(PUBLIC_DIR, "booking.html")));
  // Browser caching. HTML: always re-checked. Fonts and ?v=<hash> CSS/JS: a year (a new file gets a new URL).
  // Photos and video: a day, then re-checked in the background (names get reused, e.g. hero-1080.mp4).
  app.use(express.static(PUBLIC_DIR, { index: false, setHeaders(res, file) {
    if (file.endsWith(".html")) res.set("Cache-Control", "no-cache");
    else if (/\/fonts\//.test(file) || (res.req.query.v && /\.(css|js)$/.test(file))) res.set("Cache-Control", "public, max-age=31536000, immutable");
    else if (/\/(media|assets)\//.test(file)) res.set("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
    else if (/\.(css|js)$/.test(file)) res.set("Cache-Control", "public, max-age=300");
  } }));
  // Unknown paths: real 404 (no duplicate copies of the home page in Google), but still show the site.
  app.get("*", (req, res) => res.status(404).set("X-Robots-Tag", "noindex").type("html").send(seo.renderHome(req.query.lang === "th" ? "th" : "en", false)));

  setInterval(() => store.sweep().catch((e) => console.warn("[sweep]", e.message)), 60000);
  app.listen(PORT, "0.0.0.0", () =>
    console.log(`[studios] listening on :${PORT} (storage: ${store.kind}, beam: ${BEAM.ready ? BEAM.env : DEV_PAY ? "dev checkout" : "not configured"})`));
}

main().catch((err) => {
  console.error("[studios] failed to start:", err);
  process.exit(1);
});
