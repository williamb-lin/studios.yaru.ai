// Copies bookings and payments into the "Yaru Studio Bookings" Airtable base, so Fon has
// reports, invoices and the Google Calendar automation. One-way: the site is the source of
// truth; edits made in Airtable are not read back.
//
// Env: AIRTABLE_TOKEN (personal access token, scopes data.records:read + write, this base only),
//      AIRTABLE_BASE_ID (defaults to the base created Dec 2026).
const { money, statusInfo } = require("./ops");

const BASE = process.env.AIRTABLE_BASE_ID || "app7Tgy4sgbP7X85u";
const TOKEN = process.env.AIRTABLE_TOKEN || "";

// Holds that were never paid and staff blocks don't belong in the books.
const skip = (b) => ["blocked", "unblocked", "error"].includes(b.status) || b.params?.internal || (["pending", "expired"].includes(b.status) && !b.paid_at && !(b.params?.payments || []).length);

const AIRTABLE_STATUS = { "Holding · paying": "Holding (paying)", "Confirmed · pay at studio": "Confirmed (pay at studio)", "Checked in · paid": "Checked in", "Checked in · balance due": "Checked in" };
const METHOD = (m = "") => {
  const s = String(m).toLowerCase();
  if (s.includes("promptpay") || s.includes("qr")) return "PromptPay";
  if (s.includes("bank") && s.includes("mobile")) return "Mobile banking";
  if (s.includes("mobile")) return "Mobile banking";
  if (s.includes("card")) return "Card";
  if (s.includes("wallet") || s.includes("truemoney") || s.includes("line") || s.includes("alipay") || s.includes("wechat") || s.includes("shopee")) return "E-wallet";
  if (s.includes("cash")) return "Cash";
  if (s.includes("transfer")) return "Bank transfer";
  return m || null;
};
const TYPE = { deposit: "Deposit", balance: "Balance", refund: "Refund" };

function createSync({ STUDIOS, slotStartMs, isWeekend, addonName }) {
  const ready = Boolean(TOKEN);
  let queue = Promise.resolve();

  async function api(table, body) {
    const res = await fetch(`https://api.airtable.com/v0/${BASE}/${encodeURIComponent(table)}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ typecast: true, ...body }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${table} ${res.status} ${data?.error?.type || ""} ${data?.error?.message || ""}`.trim());
    return data;
  }
  const upsert = (table, key, records) => api(table, { performUpsert: { fieldsToMergeOn: [key] }, records: records.map((fields) => ({ fields })) });

  async function push(b) {
    const m = money(b);
    const room = STUDIOS.get(b.studio)?.name.en.replace(/^./, (c) => c.toUpperCase()) || b.studio;
    const inv = b.params?.invoice || {};
    let customerId = null;
    if (b.email) {
      const c = await upsert("Customers", "Email", [{ Email: b.email, Name: b.name, Phone: b.phone || null, ...(inv.company ? { Company: inv.company } : {}), ...(inv.tax_id ? { "Tax ID": inv.tax_id } : {}) }]);
      customerId = c.records[0].id;
    }
    const label = statusInfo(b, m).label;
    const links = b.params?.balance_links || [];
    const r = await upsert("Bookings", "Booking no.", [{
      "Booking no.": b.ref,
      Status: AIRTABLE_STATUS[label] || label,
      Room: room,
      Start: new Date(slotStartMs(b.date, b.start_hour)).toISOString(),
      End: new Date(slotStartMs(b.date, b.start_hour + b.hours)).toISOString(),
      Hours: b.hours,
      "Client name": b.name,
      Email: b.email || null,
      Phone: b.phone || null,
      "Add-ons": (b.params?.addons?.items || []).map((x) => addonName(x.id) + (x.n > 1 ? " ×" + x.n : "")).join("; ") || null,
      "Room price": m.room,
      "Add-ons price": m.addons,
      Total: m.total,
      "Deposit (50%)": b.params?.payment?.deposit_thb ?? null,
      "Weekend rate": isWeekend(b.date),
      "Needs tax invoice": Boolean(inv.requested && !inv.number),
      "Company name": inv.company || null,
      "Tax ID": inv.tax_id || null,
      "Client note": b.note || null,
      "Staff notes": b.params?.staff_note || null,
      Source: { web: "Website", line: "LINE", walkin: "Walk-in", phone: "Staff", admin: "Staff" }[b.source] || "Staff",
      "Balance payment link": links.filter((l) => l.status === "open").slice(-1)[0]?.url || null,
      ...(customerId ? { Customer: [customerId] } : {}),
    }]);
    const bookingId = r.records[0].id;
    const pays = m.ledger.map((e) => ({
      "Payment ref": e.id, Type: TYPE[e.type] || "Other", Amount: e.amount, Method: METHOD(e.method),
      "Paid at": e.at, "Beam charge ID": e.charge_id || null, Booking: [bookingId],
    }));
    for (let i = 0; i < pays.length; i += 10) await upsert("Payments", "Payment ref", pays.slice(i, i + 10));
  }

  // Fire and forget, one at a time (Airtable allows 5 requests/second per base).
  function sync(b) {
    if (!ready || !b || skip(b)) return;
    queue = queue.then(() => push(b)).then(() => new Promise((r) => setTimeout(r, 250))).catch((e) => console.warn(`[airtable] ${b.ref}: ${e.message}`));
  }
  return { ready, base: BASE, sync, pushNow: push };
}

module.exports = { createSync };
