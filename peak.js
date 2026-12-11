// PEAK (peakaccount.com) accounting: every payment on a booking gets an invoice + a receipt in PEAK.
//   Deposit paid (Beam, online)            -> deposit invoice + deposit receipt
//   Balance paid (Beam link, cash, transfer) -> balance invoice + balance receipt
// Prices on the site include 7% VAT, so lines are sent as "price includes VAT" and PEAK splits out the VAT.
// Invoice = plain bill (ใบแจ้งหนี้), approved straight away. Receipt (ใบเสร็จรับเงิน):
//   - client didn't ask for a tax invoice -> plain receipt, approved straight away
//   - client asked (box at checkout, or staff ticked it on the booking with the details) -> receipt/tax invoice
//     made as a DRAFT under the client's tax details; staff check it, approve it in PEAK and send it.
// Links to each PDF are kept on the booking for /admin (Bookings) and the PEAK CSV.
//
// One document pair per payment, never twice: a payment is "claimed" in the database before PEAK is called
// (store.claimPeak), so two servers or a double webhook can't both create it.
//
// Env (Replit Secrets): PEAK_CONNECT_ID, PEAK_PASSWORD, PEAK_USER_TOKEN (all three turn it on)
//   PEAK_ENV=uat to use PEAK's test system (default: production)
//   PEAK_PAY_BEAM  payment method code in PEAK for money received through Beam (required)
//   PEAK_PAY_CASH, PEAK_PAY_BANK (transfer / PromptPay), PEAK_PAY_CARD (card at the studio); missing ones fall back to PEAK_PAY_BANK
//   PEAK_ACCOUNT_CODE (optional revenue account, e.g. 410101), PEAK_PRODUCT_CODE (optional product/service code)
//   PEAK_VAT=0 if prices do NOT include VAT (no VAT on the documents); PEAK_TAX_INVOICE=1 to make receipts tax invoices (default: plain receipts; staff issue tax invoices on request)
//   PEAK_FROM=YYYY-MM-DD: only payments from this date are sent automatically (default: from when the server started)
//   PEAK_SIG=base64 if PEAK wants the Time-Signature in base64 (default hex)
const crypto = require("crypto");
const { ledger } = require("./ops");

const E = process.env;
const BASE = E.PEAK_API_BASE /* local testing against a mock only */ || (E.PEAK_ENV === "uat" ? "https://peakengineapidev.azurewebsites.net/api/v1" : "https://api.peakaccount.com/api/v1");
const VAT = E.PEAK_VAT !== "0";
const STARTED = new Date().toISOString();

function createPeak({ store, STUDIOS, hhmm }) {
  const KEY = E.PEAK_CONNECT_KEY || E.PEAK_PASSWORD; // PEAK calls it connectKey (the password they email you)
  const ready = Boolean(E.PEAK_CONNECT_ID && KEY && E.PEAK_USER_TOKEN);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(E.PEAK_FROM || "") ? E.PEAK_FROM : STARTED;

  // ---- API ---------------------------------------------------------------------------
  const stamp = () => new Date().toISOString().replace(/\D/g, "").slice(0, 14); // yyyyMMddHHmmss, UTC
  // PEAK's docs say only "HMAC-SHA1 of the timestamp, keyed with connectId"; hex is the usual form. If PEAK rejects
  // the signature (resCode 600) we switch to base64 once and remember whichever works.
  let sigFormat = E.PEAK_SIG === "base64" ? "base64" : "hex";
  const sign = (ts) => crypto.createHmac("sha1", E.PEAK_CONNECT_ID).update(ts).digest(sigFormat);
  let client = { token: "", until: 0 };

  async function call(method, path, body, { auth = true } = {}) {
    const tokens = auth ? { "Client-Token": await clientToken(), "User-Token": E.PEAK_USER_TOKEN } : {};
    const ts = stamp(); // signed after the client token, which may have just settled the signature format
    const headers = { "Content-Type": "application/json", "Time-Stamp": ts, "Time-Signature": sign(ts), ...tokens };
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) });
      if (res.status === 429 && attempt < 4) { await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt)); continue; }
      const text = await res.text();
      let data; try { data = JSON.parse(text); } catch { data = null; }
      if (!res.ok || !data) throw new Error(`PEAK ${method} ${path} -> HTTP ${res.status} ${text.slice(0, 200)}`);
      return data;
    }
  }
  // Client token: valid 24 h, cached (PEAK allows only 10 requests a minute for it).
  async function clientToken() {
    if (client.token && Date.now() < client.until) return client.token;
    const ask = async () => {
      const d = await call("POST", "/ClientToken", { PeakClientToken: { connectId: E.PEAK_CONNECT_ID, connectKey: KEY } }, { auth: false });
      return d.PeakClientToken || d.peakClientToken || {};
    };
    let t = await ask();
    if (!t.token && String(t.resCode) === "600" && !E.PEAK_SIG) {
      sigFormat = sigFormat === "hex" ? "base64" : "hex";
      t = await ask();
      if (t.token) console.log(`PEAK: Time-Signature accepted as ${sigFormat}`);
    }
    if (!t.token) throw new Error(`PEAK client token refused: ${t.resCode || ""} ${t.resDesc || JSON.stringify(t).slice(0, 200)}`);
    client = { token: t.token, until: Date.now() + 23 * 3600e3 };
    return t.token;
  }
  // PEAK answers HTTP 200 even when a document fails; the real result is per item.
  function first(data, wrap, list) {
    const w = data[wrap] || data[wrap[0].toLowerCase() + wrap.slice(1)] || {};
    const item = (w[list] || [])[0];
    if (!item) throw new Error(`PEAK: ${w.resCode || ""} ${w.resDesc || JSON.stringify(data).slice(0, 300)}`);
    if (String(item.resCode) !== "200") throw new Error(`PEAK: ${item.resCode} ${item.resDesc || ""}`);
    return item;
  }

  // ---- What to send ------------------------------------------------------------------------
  const ymd = (iso) => new Date(Date.parse(iso) + 7 * 3600e3).toISOString().slice(0, 10).replace(/-/g, ""); // Bangkok date
  const room = (b) => (STUDIOS.get(b.studio)?.name.en || b.studio).replace(/^./, (c) => c.toUpperCase());
  // Payments that get documents: money in, deposit or balance (anything that isn't the deposit counts as balance).
  const docPayments = (b) => ledger(b).filter((e) => Number(e.amount) > 0 && e.type !== "refund")
    .map((e) => ({ ...e, key: e.id.replace(/[^\w-]/g, "").slice(0, 32), kind: e.type === "deposit" ? "deposit" : "balance" }));
  function methodCode(e) {
    const m = String(e.method || "").toLowerCase();
    const code = e.online || m.includes("beam") ? E.PEAK_PAY_BEAM
      : m.includes("cash") ? E.PEAK_PAY_CASH || E.PEAK_PAY_BANK
      : m.includes("card") ? E.PEAK_PAY_CARD || E.PEAK_PAY_BANK
      : E.PEAK_PAY_BANK;
    if (!code) throw new Error(`No PEAK payment method set for "${e.method || "Beam"}" (add PEAK_PAY_BEAM / PEAK_PAY_CASH / PEAK_PAY_BANK in Replit Secrets)`);
    return code;
  }

  // Wants a tax invoice, with the details to issue one.
  const taxAsked = (b) => { const i = b.params?.invoice || {}; return Boolean(i.requested && i.company && i.tax_id); };
  const receiptMode = (b, approve) => taxAsked(b) ? { isTaxInvoice: 1, status: approve ? "Approve" : "Draft" } : { isTaxInvoice: E.PEAK_TAX_INVOICE === "1" ? 1 : 0, status: "Approve" };
  // The PEAK customer: the tax-invoice details if the client gave them, else the person.
  // Reused across bookings with the same tax ID / email / phone.
  async function contactFor(b) {
    const inv = b.params?.invoice || {};
    const company = inv.company && inv.tax_id;
    const person = inv.kind === "person";
    const key = company ? "tax:" + inv.tax_id : b.email ? "email:" + b.email : "phone:" + (b.phone || b.ref);
    if (b.params?.peak_contact?.key === key) return b.params.peak_contact;
    const known = (await store.list()).find((x) => x.params?.peak_contact?.key === key);
    if (known) { await store.mergeParams(b.ref, { peak_contact: known.params.peak_contact }); return known.params.peak_contact; }
    const c = company
      ? { name: inv.company.slice(0, 256), ...(person ? { type: 5, prefixNameType: 0 } : { type: 2, branchCode: /^\d{5}$/.test(inv.branch || "") ? inv.branch : "00000" }),
          taxNumber: inv.tax_id, address: inv.address || "", email: b.email || "", contactFirstName: b.name, contactPhoneNumber: b.phone || "", contactEmail: b.email || "", contactFinanceType: 1 }
      : { name: (b.name || "Customer").slice(0, 256), type: 5, prefixNameType: 0, email: b.email || "", contactPhoneNumber: b.phone || "", contactEmail: b.email || "", contactFinanceType: 1 };
    const made = first(await call("POST", "/Contacts", { PeakContacts: { contacts: [c] } }), "PeakContacts", "contacts");
    const saved = { key, id: made.id, code: made.code, name: c.name };
    await store.mergeParams(b.ref, { peak_contact: saved });
    return saved;
  }

  async function makeDocs(b, e, { approve = false, keep = {} } = {}) {
    methodCode(e); // fail before anything is made in PEAK if the payment method isn't set up
    const contact = await contactFor(b);
    const day = ymd(e.at);
    const label = e.kind === "deposit" ? "Deposit 50%" : "Balance";
    const line = {
      description: `${label} · ${room(b)} · ${b.date} ${hhmm(b.start_hour)}–${hhmm(b.start_hour + b.hours)} (${b.hours} h) · booking ${b.ref}`,
      quantity: 1, price: Number(e.amount), discount: "0", vatType: VAT ? 3 : 1, withHoldingTaxAmount: "0",
      ...(E.PEAK_ACCOUNT_CODE ? { accountCode: E.PEAK_ACCOUNT_CODE } : {}),
      ...(E.PEAK_PRODUCT_CODE ? { productCode: E.PEAK_PRODUCT_CODE } : {}),
    };
    const invoice = first(await call("POST", "/Invoices?getResult=1", { PeakInvoices: { invoices: [{
      issuedDate: day, dueDate: day, contactId: contact.id, reference: e.key, remark: `Yaru Studio booking ${b.ref} · ${b.name}`,
      taxStatus: VAT ? 1 : 2, discountTotal: "0", isTaxInvoice: 0, products: [line], status: "Approve",
    }] } }), "PeakInvoices", "invoices");
    const doc = (x) => ({ id: x.id, code: x.code, link: x.onlineViewLink || x.documentLink || "", view: x.documentLink || "" });
    // Save the invoice before the receipt, so a failed receipt is retried without a second invoice.
    await store.setPeakDoc(b.ref, e.key, { ...keep, state: "working", kind: e.kind, amount: Number(e.amount), at: new Date().toISOString(), invoice: doc(invoice) });
    const receipt = first(await call("POST", "/Receipts/createbyinvoice?getResult=1", { PeakReceipts: { invoiceId: invoice.id, receipts: {
      issuedDate: day, ...receiptMode(b, approve),
      paidPayments: { payments: [{ amount: Number(e.amount), paymentMethodCode: methodCode(e) }], paymentDate: day, withHoldingTaxAmount: "0" },
    } } }), "PeakReceipts", "receipts");
    return { invoice: doc(invoice), receipt: { ...doc(receipt), ...(taxAsked(b) ? { tax: true, draft: !approve } : {}) } };
  }

  // ---- Run -------------------------------------------------------------------------------------
  let queue = Promise.resolve();
  // Make the PEAK documents a booking is still missing. force: staff pressed "Create in PEAK" (ignores PEAK_FROM, retries failures).
  function sync(b, { force = false } = {}) {
    if (!ready || !b) return Promise.resolve();
    const job = queue.then(async () => {
      const fresh = await store.byRef(b.ref);
      if (!fresh || (fresh.params?.staff && !docPayments(fresh).length)) return;
      for (const e of docPayments(fresh)) {
        if (!force && String(e.at) < from) continue;
        const had = fresh.params?.peak_docs?.[e.key];
        if (had?.state === "done" || (had?.state === "failed" && !force)) continue;
        if (!(await store.claimPeak(fresh.ref, e.key, { state: "working", kind: e.kind, amount: Number(e.amount), at: new Date().toISOString(), invoice: had?.invoice }))) continue;
        try {
          let docs;
          if (had?.invoice?.id) { // invoice exists from an earlier try: only the receipt is missing
            const r = first(await call("POST", "/Receipts/createbyinvoice?getResult=1", { PeakReceipts: { invoiceId: had.invoice.id, receipts: {
              issuedDate: ymd(e.at), ...receiptMode(fresh),
              paidPayments: { payments: [{ amount: Number(e.amount), paymentMethodCode: methodCode(e) }], paymentDate: ymd(e.at), withHoldingTaxAmount: "0" },
            } } }), "PeakReceipts", "receipts");
            docs = { invoice: had.invoice, receipt: { id: r.id, code: r.code, link: r.onlineViewLink || r.documentLink || "", view: r.documentLink || "", ...(taxAsked(fresh) ? { tax: true, draft: true } : {}) } };
          } else docs = await makeDocs(fresh, e);
          await store.setPeakDoc(fresh.ref, e.key, { state: "done", kind: e.kind, amount: Number(e.amount), at: new Date().toISOString(), ...docs });
          console.log(`[peak] ${fresh.ref} ${e.kind} ${e.amount}: invoice ${docs.invoice.code}, receipt ${docs.receipt.code}`);
        } catch (err) {
          const cur = (await store.byRef(fresh.ref))?.params?.peak_docs?.[e.key] || {};
          await store.setPeakDoc(fresh.ref, e.key, { ...cur, state: "failed", kind: e.kind, amount: Number(e.amount), at: new Date().toISOString(), error: String(err.message).slice(0, 300) });
          console.warn(`[peak] ${fresh.ref} ${e.kind} failed:`, err.message);
        }
      }
    }).catch((err) => console.warn("[peak]", err.message));
    queue = job;
    return job;
  }

  // Staff pressed "Generate tax invoice" (details filled in on the booking). For each payment:
  //   draft tax invoice (asked at checkout) -> approve it
  //   plain receipt already made           -> void that receipt + its invoice, issue a new invoice + tax invoice
  //   nothing made yet                     -> issue invoice + tax invoice
  // New tax invoices are approved straight away (staff have checked the details). Voids and approvals are free in PEAK.
  const okTop = (d, wrap) => {
    const w = d?.[wrap] || d?.[wrap[0].toLowerCase() + wrap.slice(1)] || d || {};
    if (String(w.resCode ?? d?.resCode) !== "200") throw new Error(`PEAK: ${w.resCode ?? d?.resCode ?? ""} ${w.resDesc || d?.resDesc || ""}`);
  };
  function issueTaxInvoice(ref) {
    if (!ready) return Promise.reject(new Error("PEAK isn't connected on this server."));
    const job = queue.then(async () => {
      const b = await store.byRef(ref);
      if (!b || !taxAsked(b)) throw new Error("Tick “Client asked for a tax invoice” and fill in the name, 13-digit tax ID and address, then save first.");
      const pays = docPayments(b);
      if (!pays.length) throw new Error("There are no payments on this booking yet.");
      const out = [];
      for (const e of pays) {
        const at = () => new Date().toISOString();
        const d = (await store.byRef(ref))?.params?.peak_docs?.[e.key];
        if (d?.state === "working") throw new Error("PEAK is still working on this booking. Try again in a minute.");
        if (d?.state === "done" && d.receipt?.tax) {
          if (d.receipt.draft) {
            okTop(await call("POST", "/Receipts/approve", { PeakReceipts: { id: d.receipt.id } }), "PeakReceipts");
            await store.setPeakDoc(ref, e.key, { ...d, receipt: { ...d.receipt, draft: false }, at: at() });
          }
          out.push({ kind: e.kind, ...d.receipt, draft: false });
          continue;
        }
        const voided = [...(d?.voided || [])];
        if (d?.receipt?.id) {
          okTop(await call("POST", "/Receipts/void", { PeakReceipts: { id: d.receipt.id } }), "PeakReceipts");
          voided.push({ type: "receipt", code: d.receipt.code, id: d.receipt.id, at: at() });
          await store.setPeakDoc(ref, e.key, { ...d, receipt: null, voided, at: at() });
        }
        if (d?.invoice?.id) {
          okTop(await call("POST", "/Invoices/void", { PeakInvoices: { id: d.invoice.id } }), "PeakInvoices");
          voided.push({ type: "invoice", code: d.invoice.code, id: d.invoice.id, at: at() });
        }
        await store.setPeakDoc(ref, e.key, { state: "working", kind: e.kind, amount: Number(e.amount), at: at(), voided });
        try {
          const docs = await makeDocs(b, e, { approve: true, keep: { voided } });
          await store.setPeakDoc(ref, e.key, { state: "done", kind: e.kind, amount: Number(e.amount), at: at(), ...docs, voided });
          out.push({ kind: e.kind, ...docs.receipt });
          console.log(`[peak] ${ref} ${e.kind}: tax invoice ${docs.receipt.code}${voided.length ? ` (voided ${voided.map((v) => v.code).join(", ")})` : ""}`);
        } catch (err) {
          const cur = (await store.byRef(ref))?.params?.peak_docs?.[e.key] || {};
          await store.setPeakDoc(ref, e.key, { ...cur, state: "failed", kind: e.kind, amount: Number(e.amount), at: at(), error: String(err.message).slice(0, 300), voided });
          throw err;
        }
      }
      return out;
    });
    queue = job.catch(() => {});
    return job;
  }

  // For /admin: what PEAK shows for each payment on a booking.
  const docsFor = (b) => docPayments(b).map((e) => ({ ...e, doc: b.params?.peak_docs?.[e.key] || null }));
  // For setting up: the payment method codes in this PEAK account.
  async function paymentMethods() {
    const out = [];
    for (let page = 1; page <= 10; page++) {
      const d = await call("GET", `/PaymentMethods?page=${page}`);
      const w = d.PeakPaymentMethods || d.peakPaymentMethods || {};
      const list = w.paymentMethods || w.PaymentMethods || [];
      out.push(...list);
      if (list.length < 10) break;
    }
    return out;
  }
  const setup = () => ({ env: E.PEAK_ENV === "uat" ? "uat" : "production", vat: VAT, taxInvoice: E.PEAK_TAX_INVOICE === "1", from,
    pay: { beam: E.PEAK_PAY_BEAM || "", cash: E.PEAK_PAY_CASH || "", bank: E.PEAK_PAY_BANK || "", card: E.PEAK_PAY_CARD || "" },
    account: E.PEAK_ACCOUNT_CODE || "", product: E.PEAK_PRODUCT_CODE || "" });

  return { ready, sync, docsFor, paymentMethods, setup, issueTaxInvoice, taxAsked };
}

module.exports = { createPeak };
