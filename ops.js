// Shared booking money + status rules, used by the server, /admin and the Airtable sync.

// Statuses that are real bookings (count towards schedule and money).
const LIVE = ["pending", "paid", "confirmed", "completed", "conflict"];
// Statuses where nothing more is owed (the deposit is non-refundable).
const CLOSED = ["cancelled", "no_show", "expired", "error", "blocked", "unblocked"];

const num = (v) => Math.round(Number(v || 0) * 100) / 100;

// Every payment on a booking, oldest first, in THB. Online deposit (Beam), anything staff
// recorded (cash, transfer, Beam balance link…) and Beam refunds (negative).
function ledger(b) {
  const out = [];
  if (b.paid_at && b.source === "web" && Number(b.amount) > 0) {
    out.push({ id: b.ref + "-DEP", type: "deposit", amount: Number(b.amount) / 100, method: b.payment_method || "Beam", at: new Date(b.paid_at).toISOString(), online: true, charge_id: b.params?._beam?.charge_id || null });
  }
  for (const e of b.params?.payments || []) out.push(e);
  for (const r of b.params?._refunds || []) {
    out.push({ id: r.refund_id || b.ref + "-REF", type: "refund", amount: -Number(r.amount || 0) / 100, method: "Beam", at: r.at, online: true, charge_id: r.charge_id || null });
  }
  return out.sort((a, c) => String(a.at).localeCompare(String(c.at)));
}

function money(b) {
  const p = b.params?.payment || {};
  const total = num(p.total_thb ?? Number(b.amount) / 100);
  const items = b.params?.addons?.items || [];
  const addons = num(items.reduce((s, x) => s + Number(x.fee || 0), 0));
  const list = ledger(b);
  const paid = num(list.reduce((s, e) => s + Number(e.amount || 0), 0));
  const balance = CLOSED.includes(b.status) ? 0 : Math.max(0, num(total - paid));
  return { total, room: num(total - addons), addons, ledger: list, paid, balance };
}

// Label + colour staff see. Airtable uses the same words where its choices match.
function statusInfo(b, m = money(b)) {
  const settled = m.total > 0 && m.balance === 0;
  if (b.params?.internal && ["confirmed", "completed"].includes(b.status)) return { label: "Yaru (internal)", color: "#6b4fbb" };
  switch (b.status) {
    case "pending": return { label: "Holding · paying", color: "#9a6b00" };
    case "paid": return { label: settled ? "Paid in full" : "Deposit paid", color: "#1f7a3a" };
    case "confirmed": return m.paid > 0 ? { label: settled ? "Paid in full" : "Deposit paid", color: "#1f7a3a" } : { label: "Confirmed · pay at studio", color: "#2459a6" };
    case "completed": return { label: settled ? "Checked in · paid" : "Checked in · balance due", color: settled ? "#0f5a2a" : "#b4510f" };
    case "conflict": return { label: "Payment conflict", color: "#D12D40" };
    case "no_show": return { label: "No-show", color: "#b4510f" };
    case "cancelled": return { label: "Cancelled", color: "#8a8178" };
    case "expired": return { label: "Expired (not paid)", color: "#8a8178" };
    case "blocked": return { label: "Blocked", color: "#1F150B" };
    default: return { label: b.status, color: "#8a8178" };
  }
}

module.exports = { LIVE, CLOSED, ledger, money, statusInfo };
