"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Banknote,
  Barcode,
  CheckCircle2,
  Clock3,
  CreditCard,
  FileText,
  History,
  Landmark,
  LockKeyhole,
  Minus,
  Plus,
  Printer,
  ScanFace,
  Search,
  ShieldCheck,
  ShoppingBasket,
  ShoppingCart,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import { api } from "@/lib/api/client";
import { CaptureStation } from "@/components/camera/capture-station";
import type { Capture, MerchantTransactionRecord, PaymentSession, Scanner } from "@/types";
import styles from "./demo-mart-pos.module.css";

type Category = "Groceries" | "Household" | "Personal Care" | "Fresh";
type Product = {
  sku: string;
  name: string;
  subtitle: string;
  category: Category;
  pricePaise: number;
  symbol: string;
};
type CheckoutPhase = "idle" | "scan" | "confirm" | "failure" | "success" | "cancelled";
type PaymentChoice = "facepay" | "upi" | "card" | "cash";

type InvoiceLine = { sku: string; name: string; quantity: number; pricePaise: number };
type LockedInvoice = { reference: string; lines: InvoiceLine[]; totalPaise: number };

// Fictional catalog. These are NOT real inventory, taxes or a live commerce order.
// All product prices below are tax-inclusive demo prices in integer paise.
const CATALOG: readonly Product[] = [
  { sku: "DM-101", name: "Everyday Rice", subtitle: "5 kg bag", category: "Groceries", pricePaise: 32000, symbol: "🌾" },
  { sku: "DM-102", name: "Sunflower Oil", subtitle: "1 litre", category: "Groceries", pricePaise: 15000, symbol: "🫗" },
  { sku: "DM-103", name: "Tea Biscuits", subtitle: "Family pack", category: "Groceries", pricePaise: 3000, symbol: "🍪" },
  { sku: "DM-104", name: "Whole Wheat Atta", subtitle: "5 kg", category: "Groceries", pricePaise: 24500, symbol: "🥣" },
  { sku: "DM-105", name: "Fresh Milk", subtitle: "1 litre", category: "Fresh", pricePaise: 6600, symbol: "🥛" },
  { sku: "DM-106", name: "Bananas", subtitle: "6 pieces", category: "Fresh", pricePaise: 4500, symbol: "🍌" },
  { sku: "DM-107", name: "Bath Soap", subtitle: "Pack of 3", category: "Personal Care", pricePaise: 10500, symbol: "🧼" },
  { sku: "DM-108", name: "Toothpaste", subtitle: "150 g tube", category: "Personal Care", pricePaise: 9900, symbol: "🪥" },
  { sku: "DM-109", name: "Dish Wash Gel", subtitle: "500 ml", category: "Household", pricePaise: 9200, symbol: "🧽" },
  { sku: "DM-110", name: "Laundry Detergent", subtitle: "1 kg", category: "Household", pricePaise: 17500, symbol: "🫧" },
];
const CATEGORIES = ["All items", "Groceries", "Fresh", "Personal Care", "Household"] as const;
const money = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const makeInvoiceId = () => `DM-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : "An unexpected error occurred. Please retry.";
}

const METHODS: { id: PaymentChoice; label: string; subtitle: string; icon: typeof ScanFace; enabled: boolean }[] = [
  { id: "facepay", label: "FacePay", subtitle: "Biometric demo wallet", icon: ScanFace, enabled: true },
  { id: "upi", label: "UPI", subtitle: "Display only", icon: Smartphone, enabled: false },
  { id: "card", label: "Card", subtitle: "Display only", icon: CreditCard, enabled: false },
  { id: "cash", label: "Cash", subtitle: "Display only", icon: Banknote, enabled: false },
];

export function DemoMartPOS({ merchantName }: { merchantName: string }) {
  const [tab, setTab] = useState<"billing" | "transactions">("billing");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All items");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [invoiceId, setInvoiceId] = useState("NEW INVOICE");
  const [paymentChoice, setPaymentChoice] = useState<PaymentChoice>("facepay");
  const [devices, setDevices] = useState<Scanner[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [deviceError, setDeviceError] = useState("");
  const [session, setSession] = useState<PaymentSession | null>(null);
  const [lockedInvoice, setLockedInvoice] = useState<LockedInvoice | null>(null);
  const [phase, setPhase] = useState<CheckoutPhase>("idle");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [customerConfirmed, setCustomerConfirmed] = useState(false);
  const [history, setHistory] = useState<MerchantTransactionRecord[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const scanBusy = useRef(false);

  useEffect(() => { setInvoiceId(makeInvoiceId()); }, []);

  useEffect(() => {
    let alive = true;
    api.scanners().then((rows) => {
      if (!alive) return;
      setDevices(rows);
      setDeviceId((current) => current || rows[0]?.id || "");
      if (!rows.length) setDeviceError("No registered FacePay terminal was returned. Ask the store administrator to assign a device before checkout.");
    }).catch((e: unknown) => {
      if (alive) setDeviceError(messageFrom(e));
    });
    return () => { alive = false; };
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");
    try { setHistory(await api.merchantTransactions()); }
    catch (e) { setHistoryError(messageFrom(e)); }
    finally { setHistoryLoading(false); }
  }, []);

  useEffect(() => { void loadHistory(); }, [loadHistory]);

  const lines = useMemo(() => CATALOG.filter((p) => (cart[p.sku] || 0) > 0).map((p) => ({
    sku: p.sku, name: p.name, quantity: cart[p.sku], pricePaise: p.pricePaise,
  })), [cart]);
  const totalPaise = lines.reduce((sum, line) => sum + line.quantity * line.pricePaise, 0);
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const locked = phase === "scan" || phase === "confirm" || busy;
  const visibleProducts = CATALOG.filter((p) =>
    (category === "All items" || category === p.category) &&
    `${p.name} ${p.subtitle} ${p.sku}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const successfulCount = history.filter((t) => t.status === "SUCCEEDED").length;

  const changeQty = (sku: string, delta: number) => {
    if (locked) return;
    setCart((old) => {
      const next = { ...old };
      const amount = Math.max(0, Math.min(99, (next[sku] || 0) + delta));
      if (!amount) delete next[sku]; else next[sku] = amount;
      return next;
    });
  };

  const startCheckout = async () => {
    if (locked || !totalPaise || !deviceId || paymentChoice !== "facepay") return;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      // The merchant initiates a transaction using the cart's integer-paise total.
      // The backend then owns the immutable session amount used at scan/authorization.
      const created = await api.createPayment(totalPaise, deviceId);
      if (created.amount_paise !== totalPaise || created.status !== "AWAITING_SCAN") {
        throw new Error("The payment session did not match this bill. Checkout was stopped.");
      }
      setLockedInvoice({ reference: invoiceId, lines: lines.map((l) => ({ ...l })), totalPaise });
      setSession(created);
      setCustomerConfirmed(false);
      setPhase("scan");
    } catch (e) { setError(messageFrom(e)); }
    finally { setBusy(false); }
  };

  const handleCapture = useCallback((capture: Capture) => {
    if (!session || phase !== "scan" || scanBusy.current) return;
    scanBusy.current = true;
    setFeedback("Checking live face and biometric payment eligibility…");
    void api.scanPayment(session.id, capture, session.challenge_nonce || undefined).then((result) => {
      setSession(result);
      if (result.status === "AWAITING_AUTHORIZATION") {
        setCustomerConfirmed(false);
        setPhase("confirm");
        setFeedback("");
      } else if (result.status === "FAILED" || result.status === "EXPIRED" || result.status === "CANCELLED") {
        setPhase("failure");
        setError(result.failure_reason || `FacePay session ${result.status.toLowerCase()}.`);
      } else if (result.status === "SUCCEEDED") {
        // Do not assume scan == payment, but handle an already-successful idempotent response.
        setPhase("success");
        void loadHistory();
      } else {
        setFeedback(result.failure_reason || "Face verified? Continue facing the camera.");
      }
    }).catch((e: unknown) => {
      setFeedback(`Scan not accepted: ${messageFrom(e)}. The wallet was not charged by this request.`);
    }).finally(() => { scanBusy.current = false; });
  }, [session, phase, loadHistory]);

  const authorize = async (confirmed: boolean) => {
    if (!session || phase !== "confirm" || busy || (confirmed && !customerConfirmed)) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.authorizePayment(session.id, confirmed, undefined, session.capture_auth_token || undefined);
      setSession(result);
      if (result.status === "SUCCEEDED") {
        setPhase("success");
        await loadHistory();
      } else if (result.status === "CANCELLED") {
        setPhase("cancelled");
      } else {
        setPhase("failure");
        setError(result.failure_reason || `Payment finished with status ${result.status}.`);
      }
    } catch (e) {
      setError(messageFrom(e));
      // Do not retry a possibly committed charge without checking its authoritative state.
      try {
        const latest = await api.getPayment(session.id);
        setSession(latest);
        if (latest.status === "SUCCEEDED") { setPhase("success"); await loadHistory(); }
        else if (["FAILED", "EXPIRED", "CANCELLED"].includes(latest.status)) setPhase("failure");
      } catch { /* Keep the authorization modal open and show the original error. */ }
    } finally { setBusy(false); }
  };

  const closeCheckout = () => {
    if (busy) return;
    if (phase === "confirm") {
      // Do not silently abandon a matched identity; explicitly record a decline.
      void authorize(false);
      return;
    }
    // An unscanned session stays pending in the backend until its normal expiry.
    // No debit occurs from simply closing the POS scanner.
    setSession(null);
    setLockedInvoice(null);
    setPhase("idle");
    setFeedback("");
    setError("");
  };

  const nextBill = () => {
    if (busy || phase === "confirm") return;
    setCart({});
    setInvoiceId(makeInvoiceId());
    setSession(null);
    setLockedInvoice(null);
    setPhase("idle");
    setFeedback("");
    setError("");
    setPaymentChoice("facepay");
    setTab("billing");
  };

  const receipt = session?.receipt;
  const receiptReference = receipt?.receipt_number || session?.id || "—";

  return (
    <main id="main" className={styles.root}>
      <div className={styles.topAccent} />
      <header className={styles.header}>
        <div className={styles.brand}>
          <span className={styles.brandMark}><ShoppingBasket size={25} strokeWidth={2.2} /></span>
          <div><strong>DemoMart <span>POS</span></strong><small>RETAIL CHECKOUT SYSTEM</small></div>
        </div>
        <nav className={styles.navigation} aria-label="DemoMart navigation">
          <button type="button" className={tab === "billing" ? styles.navActive : ""} onClick={() => setTab("billing")}><ShoppingCart size={17} /> Billing Desk</button>
          <button type="button" className={tab === "transactions" ? styles.navActive : ""} onClick={() => { setTab("transactions"); void loadHistory(); }}><History size={17} /> Transactions</button>
        </nav>
        <div className={styles.operator}>
          <span className={styles.operatorAvatar}>{merchantName.slice(0, 1).toUpperCase()}</span>
          <span><strong>{merchantName}</strong><small>Merchant / Counter 01</small></span>
        </div>
      </header>

      <div className={styles.demoBar}><ShieldCheck size={16} /><strong>DEMO BILLING SOFTWARE — NO REAL MONEY</strong><span>Educational FacePay integration</span></div>

      {tab === "billing" ? (
        <div className={styles.content}>
          <div className={styles.intro}>
            <div><div className={styles.eyebrow}>RETAIL OPERATIONS / BILLING DESK</div><h1>New customer checkout</h1><p>Create a bill, choose FacePay, and let your customer authorize a biometric demo payment.</p></div>
            <div className={styles.invoiceTag}><FileText size={17}/><span>{invoiceId}</span></div>
          </div>

          <section className={styles.metrics} aria-label="POS summary">
            <div><span className={styles.metricIcon}><ShoppingCart size={19}/></span><div><small>Items in current bill</small><strong>{itemCount}</strong></div></div>
            <div><span className={styles.metricIcon}><CheckCircle2 size={19}/></span><div><small>Recent successful FacePay</small><strong>{successfulCount}</strong></div></div>
            <div><span className={styles.metricIcon}><ScanFace size={19}/></span><div><small>Connected merchant terminal</small><strong>{deviceId || "Not available"}</strong></div></div>
          </section>

          <div className={styles.columns}>
            <section className={styles.catalog} aria-labelledby="catalog-heading">
              <div className={styles.panelHeading}><div><h2 id="catalog-heading">Product catalog</h2><p>Select demo products to add to the bill</p></div><span className={styles.panelCount}>{CATALOG.length} ITEMS</span></div>
              <label className={styles.searchBox}><Search size={19}/><input aria-label="Search products" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products or item codes…"/></label>
              <div className={styles.categories} aria-label="Product categories">{CATEGORIES.map((c) => <button key={c} type="button" aria-pressed={category === c} className={category === c ? styles.categoryActive : ""} onClick={() => setCategory(c)}>{c}</button>)}</div>
              <div className={styles.productGrid}>{visibleProducts.map((product) => (
                <article className={styles.productCard} key={product.sku}>
                  <div className={styles.productPicture} aria-hidden="true">{product.symbol}</div>
                  <div className={styles.productInfo}><span className={styles.sku}>{product.sku}</span><h3>{product.name}</h3><small>{product.subtitle}</small></div>
                  <div className={styles.productFooter}><strong>{money(product.pricePaise)}</strong><button type="button" disabled={locked} onClick={() => changeQty(product.sku, 1)} aria-label={`Add ${product.name}`}><Plus size={16}/> Add</button></div>
                </article>
              ))}</div>
              {!visibleProducts.length && <div className={styles.noResults}>No demo products match your search.</div>}
              <div className={styles.catalogFooter}><Barcode size={16}/> All product prices are fictional, tax-inclusive demonstration values.</div>
            </section>

            <aside className={styles.bill} aria-labelledby="bill-heading">
              <div className={styles.billHead}><div><span className={styles.miniLabel}>CHECKOUT COUNTER 01</span><h2 id="bill-heading">Current bill</h2></div><span className={styles.billBadge}>{itemCount} ITEMS</span></div>
              <div className={styles.cartLines}>
                {lines.length ? lines.map((line) => <div className={styles.line} key={line.sku}>
                  <div className={styles.lineDescription}><strong>{line.name}</strong><small>{money(line.pricePaise)} / unit</small></div>
                  <div className={styles.quantity}><button type="button" disabled={locked} onClick={() => changeQty(line.sku,-1)} aria-label={`Remove one ${line.name}`}><Minus size={14}/></button><span>{line.quantity}</span><button type="button" disabled={locked} onClick={() => changeQty(line.sku,1)} aria-label={`Add one ${line.name}`}><Plus size={14}/></button></div>
                  <strong>{money(line.quantity * line.pricePaise)}</strong>
                </div>) : <div className={styles.emptyCart}><ShoppingBasket size={37}/><strong>Your basket is empty</strong><small>Add a product to begin billing</small></div>}
              </div>
              <div className={styles.billSummary}><div><span>Subtotal (tax inclusive)</span><strong>{money(totalPaise)}</strong></div><div><span>Additional tax</span><strong>₹0.00</strong></div><div className={styles.grandTotal}><span>Amount to collect</span><strong>{money(totalPaise)}</strong></div></div>
              <div className={styles.payMethods}><h3>Payment method</h3><div className={styles.methodGrid}>{METHODS.map(({id,label,subtitle,icon:Icon,enabled}) => <button key={id} type="button" className={`${styles.method} ${paymentChoice === id ? styles.methodActive : ""}`} onClick={() => setPaymentChoice(id)} disabled={locked} aria-pressed={paymentChoice === id}><Icon size={23}/><strong>{label}</strong><small>{enabled ? subtitle : "Preview"}</small></button>)}</div></div>
              {paymentChoice !== "facepay" && <p className={styles.infoMessage}>This payment method is a visual demo only. Choose FacePay to process a simulated wallet payment through the shared backend.</p>}
              {deviceError && <p className={styles.errorMessage}>{deviceError}</p>}
              {error && phase === "idle" && <p className={styles.errorMessage}>{error}</p>}
              <div className={styles.terminalSelect}><label htmlFor="dm-pos-terminal">FacePay terminal</label><select id="dm-pos-terminal" disabled={locked || !devices.length} value={deviceId} onChange={(e) => setDeviceId(e.target.value)}><option value="">Select registered terminal</option>{devices.map((d)=><option value={d.id} key={d.id}>{d.name} ({d.id})</option>)}</select></div>
              <button type="button" className={styles.payButton} disabled={locked || !totalPaise || !deviceId || paymentChoice !== "facepay"} onClick={() => void startCheckout()}><ScanFace size={22}/>{busy ? "Creating secure session…" : `Pay ${money(totalPaise)} with FacePay`}<ArrowRight size={20}/></button>
              <button type="button" className={styles.clearButton} disabled={locked || !itemCount} onClick={()=>setCart({})}><Trash2 size={15}/> Clear current bill</button>
              <div className={styles.secureNote}><LockKeyhole size={17}/><span>No debit on scanning. Customer authorization is required after biometric recognition.</span></div>
            </aside>
          </div>
        </div>
      ) : (
        <div className={styles.content}>
          <div className={styles.intro}><div><div className={styles.eyebrow}>RETAIL OPERATIONS / AUDIT HISTORY</div><h1>FacePay transactions</h1><p>Real session statuses fetched from your existing shared backend; no fabricated sales.</p></div><button className={styles.refreshButton} type="button" onClick={() => void loadHistory()} disabled={historyLoading}><History size={16}/>{historyLoading ? "Refreshing…" : "Refresh history"}</button></div>
          <section className={styles.historyCard}>
            {historyError && <p className={styles.errorMessage}>{historyError}</p>}
            <div className={styles.tableScroll}><table className={styles.historyTable}><thead><tr><th>Reference</th><th>Date</th><th>Customer</th><th>Amount</th><th>Status</th></tr></thead><tbody>
              {history.map((row) => <tr key={row.id}><td><strong>{row.receipt_number || row.id}</strong><small>{row.session_id || "FacePay merchant session"}</small></td><td>{new Date(row.created_at).toLocaleString("en-IN")}</td><td>{row.customer_name}</td><td>{money(row.amount_paise ?? Math.round(row.amount_rupees * 100))}</td><td><span className={`${styles.statusBadge} ${row.status === "SUCCEEDED" ? styles.statusSuccess : ""}`}>{(row.status || "UNKNOWN").replaceAll("_", " ")}</span></td></tr>)}
              {!history.length && <tr><td colSpan={5} className={styles.tableEmpty}>{historyLoading ? "Loading transaction history…" : "No merchant transactions returned yet."}</td></tr>}
            </tbody></table></div>
          </section>
        </div>
      )}

      <footer className={styles.footer}><span><Landmark size={16}/> DemoMart is fictional and is not affiliated with a real supermarket.</span><span>FacePay Educational Payment Simulator · No real money</span></footer>

      {session && phase !== "idle" && lockedInvoice && <div className={styles.modalBackdrop} role="presentation">
        <section className={styles.modal} role="dialog" aria-modal="true" aria-label="FacePay payment checkout">
          <div className={styles.modalHeader}><div className={styles.modalBrand}><ScanFace size={22}/><span><strong>FacePay secure checkout</strong><small>{lockedInvoice.reference} · {session.id}</small></span></div><button type="button" disabled={busy} onClick={closeCheckout} aria-label="Close checkout"><X size={20}/></button></div>
          <div className={styles.modalBanner}><ShieldCheck size={15}/> DEMO PAYMENT — NO REAL MONEY</div>
          {phase === "scan" && <div className={styles.modalContent}>
            <div className={styles.checkoutAmount}><span>Total payable</span><strong>{money(session.amount_paise)}</strong><small>Confirmed by FacePay backend</small></div>
            <h2>Scan customer's face</h2><p className={styles.modalLead}>Position one enrolled customer in front of the live camera. A successful match does not charge their wallet.</p>
            <div className={styles.scannerBox}><CaptureStation mock={false} deviceId={session.device_id} autoStart autoCapture purpose="payment" onCapture={handleCapture}/></div>
            <p className={styles.scanHint}><Clock3 size={16}/>{feedback || "Waiting for a live face. Liveness and identity checks are performed by the backend."}</p>
            <button type="button" className={styles.textButton} onClick={closeCheckout}>Close scanner (no payment)</button>
          </div>}
          {phase === "confirm" && <div className={styles.modalContent}>
            <div className={styles.successIcon}><ShieldCheck size={36}/></div><h2>Customer identified</h2><p className={styles.modalLead}>Before money moves, the customer must review and explicitly approve this bill.</p>
            <div className={styles.reviewBox}><div><span>Paying to</span><strong>DemoMart POS</strong></div><div><span>Customer</span><strong>{session.customer_name || "Enrolled FacePay Customer"}</strong></div><div><span>Amount</span><strong>{money(session.amount_paise)}</strong></div><div><span>Reference</span><strong>{session.id}</strong></div></div>
            <label className={styles.consent}><input type="checkbox" checked={customerConfirmed} onChange={e=>setCustomerConfirmed(e.target.checked)} /><span><strong>Customer confirmation</strong><small>The customer has personally reviewed this amount and is approving this simulated wallet debit. The cashier must not approve on their behalf.</small></span></label>
            {error && <p className={styles.errorMessage}>{error}</p>}
            <div className={styles.modalActions}><button className={styles.payButton} disabled={!customerConfirmed || busy} type="button" onClick={() => void authorize(true)}>{busy ? "Verifying payment…" : `Customer confirms ${money(session.amount_paise)}`}</button><button className={styles.secondaryButton} disabled={busy} type="button" onClick={() => void authorize(false)}>Decline payment</button></div>
          </div>}
          {phase === "failure" && <div className={styles.modalContent}><div className={styles.failureIcon}><X size={36}/></div><h2>Checkout could not complete</h2><p className={styles.errorMessage}>{error || session.failure_reason || "No funds were transferred."}</p><div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={nextBill}>Start new bill</button><button type="button" className={styles.payButton} onClick={() => { setSession(null); setPhase("idle"); setLockedInvoice(null); setError(""); }}>Try checkout again with this cart</button></div></div>}
          {phase === "cancelled" && <div className={styles.modalContent}><div className={styles.failureIcon}><X size={36}/></div><h2>Customer declined payment</h2><p className={styles.modalLead}>The checkout was cancelled. No funds were transferred.</p><button type="button" className={styles.payButton} onClick={nextBill}>Return to billing</button></div>}
          {phase === "success" && <div className={styles.modalContent}>
            <div className={styles.receiptArea}>
              <div className={styles.successIcon}><CheckCircle2 size={39}/></div><h2>Payment successful</h2><p className={styles.modalLead}>DemoMart received simulated FacePay wallet funds.</p>
              <div className={styles.paidAmount}>{money(session.amount_paise)}</div>
              <div className={styles.receiptBadge}>DEMO TRANSACTION — NO REAL MONEY</div>
              <div className={styles.reviewBox}><div><span>Payment reference</span><strong>{receiptReference}</strong></div><div><span>Bill number</span><strong>{lockedInvoice.reference}</strong></div><div><span>Customer</span><strong>{receipt?.customer_name || session.customer_name || "FacePay Customer"}</strong></div><div><span>Date &amp; time</span><strong>{receipt?.timestamp ? new Date(receipt.timestamp).toLocaleString("en-IN") : "See backend history"}</strong></div><div><span>Status</span><strong>SUCCEEDED</strong></div></div>
              <div className={styles.receiptItems}><strong>Invoice items</strong>{lockedInvoice.lines.map((l) => <div key={l.sku}><span>{l.name} × {l.quantity}</span><span>{money(l.pricePaise*l.quantity)}</span></div>)}<div><strong>Total</strong><strong>{money(lockedInvoice.totalPaise)}</strong></div></div>
            </div>
            <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={() => window.print()}><Printer size={16}/> Print / Save receipt</button><button type="button" className={styles.payButton} onClick={nextBill}>Next customer <ArrowRight size={18}/></button></div>
          </div>}
        </section>
      </div>}
    </main>
  );
}
