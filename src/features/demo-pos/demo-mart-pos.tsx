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
  KeyRound,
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
import type {
  Capture,
  MerchantTransactionRecord,
  POSCatalogItem,
  POSInvoice,
  PaymentSession,
  Scanner,
} from "@/types";
import styles from "./demo-mart-pos.module.css";

type CheckoutPhase = "idle" | "scan" | "confirm" | "failure" | "success" | "cancelled";
type PaymentChoice = "facepay" | "upi" | "card" | "cash";

type InvoiceLine = { sku: string; name: string; quantity: number; pricePaise: number };
type LockedInvoice = { id?: string; reference: string; lines: InvoiceLine[]; totalPaise: number };

const CATEGORIES = ["All items", "Groceries", "Fresh", "Personal Care", "Household"] as const;
const RETRYABLE_SCAN_CODES = [
  "RETRY_REQUIRED",
  "UNKNOWN_USER",
  "NO_FACE",
  "POOR_QUALITY",
  "LIVENESS_INCONCLUSIVE",
  "INCONCLUSIVE",
  "MULTIPLE_FACES",
];

const money = (paise: number) =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const makeInvoiceId = () =>
  `DM-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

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
  const [catalog, setCatalog] = useState<POSCatalogItem[]>([]);
  const [catalogError, setCatalogError] = useState("");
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
  const [customerPassword, setCustomerPassword] = useState("");
  const [showKioskConsent, setShowKioskConsent] = useState(false);
  const [history, setHistory] = useState<MerchantTransactionRecord[]>([]);
  const [invoices, setInvoices] = useState<POSInvoice[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const scanBusy = useRef(false);

  useEffect(() => {
    setInvoiceId(makeInvoiceId());
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .posCatalog()
      .then((items) => {
        if (!alive) return;
        setCatalog(items);
        setCatalogError("");
      })
      .catch((e: unknown) => {
        if (alive) setCatalogError(messageFrom(e));
      });

    api
      .scanners()
      .then((rows) => {
        if (!alive) return;
        const registered = rows.filter((r) => r.id !== "DEV-VIRTUAL-01");
        setDevices(registered);
        setDeviceId((current) => current || registered[0]?.id || "");
        if (!registered.length) {
          setDeviceError(
            "No registered FacePay merchant terminal belongs to this store yet. Register a device before checkout.",
          );
        } else {
          setDeviceError("");
        }
      })
      .catch((e: unknown) => {
        if (alive) setDeviceError(messageFrom(e));
      });

    return () => {
      alive = false;
    };
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const [txRows, invRows] = await Promise.all([api.merchantTransactions(), api.posInvoices()]);
      setHistory(txRows);
      setInvoices(invRows);
    } catch (e) {
      setHistoryError(messageFrom(e));
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const lines = useMemo(
    () =>
      catalog
        .filter((p) => (cart[p.sku] || 0) > 0)
        .map((p) => ({
          sku: p.sku,
          name: p.name,
          quantity: cart[p.sku],
          pricePaise: p.price_paise,
        })),
    [catalog, cart],
  );
  const totalPaise = lines.reduce((sum, line) => sum + line.quantity * line.pricePaise, 0);
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const locked = phase === "scan" || phase === "confirm" || busy;
  const visibleProducts = catalog.filter(
    (p) =>
      (category === "All items" || category === p.category) &&
      `${p.name} ${p.subtitle} ${p.sku}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const successfulCount = history.filter((t) => t.status === "SUCCEEDED").length;

  const changeQty = (sku: string, delta: number) => {
    if (locked) return;
    setCart((old) => {
      const next = { ...old };
      const amount = Math.max(0, Math.min(99, (next[sku] || 0) + delta));
      if (!amount) delete next[sku];
      else next[sku] = amount;
      return next;
    });
  };

  const syncPaymentUpdate = useCallback(
    (latest: PaymentSession) => {
      setSession(latest);
      if (latest.status === "SUCCEEDED") {
        setPhase("success");
        setCustomerPassword("");
        setCustomerConfirmed(false);
        void loadHistory();
      } else if (latest.status === "CANCELLED") {
        setPhase("cancelled");
        setCustomerPassword("");
        void loadHistory();
      } else if (latest.status === "FAILED" || latest.status === "EXPIRED") {
        setPhase("failure");
        setError(latest.failure_reason || `FacePay session ${latest.status.toLowerCase()}.`);
        setCustomerPassword("");
        void loadHistory();
      }
    },
    [loadHistory],
  );

  // Poll authoritative backend settlement status + SSE while awaiting genuine customer confirmation
  useEffect(() => {
    if (phase !== "confirm" || !session?.id) return;
    const sessionId = session.id;
    let cancelled = false;

    const poll = async () => {
      try {
        const latest = await api.getPayment(sessionId);
        if (!cancelled && latest.status !== "AWAITING_AUTHORIZATION") {
          syncPaymentUpdate(latest);
        }
      } catch {
        // Keep waiting quietly; explicit errors appear if user triggers consent/cancel.
      }
    };

    const timer = window.setInterval(() => {
      void poll();
    }, 1500);

    let es: EventSource | null = null;
    try {
      es = new EventSource("/api/events");
      es.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data) as { type?: string; data?: { payment_id?: string } };
          if (parsed.data?.payment_id === sessionId) {
            void poll();
          }
        } catch {
          // Ignore malformed event ping
        }
      };
    } catch {
      // EventSource optional
    }

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      if (es) es.close();
    };
  }, [phase, session?.id, syncPaymentUpdate]);

  const startCheckout = async () => {
    if (locked || !lines.length || !deviceId || paymentChoice !== "facepay") return;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const checkout = await api.createPosInvoiceCheckout(
        deviceId,
        lines.map((l) => ({ sku: l.sku, quantity: l.quantity })),
        invoiceId,
      );
      const created = checkout.payment_session;
      const serverInvoice = checkout.invoice;
      if (created.amount_paise !== serverInvoice.total_paise || created.status !== "AWAITING_SCAN") {
        throw new Error("The payment session did not match the server invoice total. Checkout stopped.");
      }
      setLockedInvoice({
        id: serverInvoice.id,
        reference: serverInvoice.invoice_reference,
        lines: serverInvoice.line_items.map((l) => ({
          sku: l.sku,
          name: l.name,
          quantity: l.quantity,
          pricePaise: l.unit_price_paise,
        })),
        totalPaise: serverInvoice.total_paise,
      });
      setSession(created);
      setCustomerConfirmed(false);
      setCustomerPassword("");
      setShowKioskConsent(false);
      setPhase("scan");
    } catch (e) {
      setError(messageFrom(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCapture = useCallback(
    (capture: Capture) => {
      if (!session || phase !== "scan" || scanBusy.current) return;
      scanBusy.current = true;
      setFeedback("Checking live face and biometric payment eligibility…");
      void api
        .scanPayment(session.id, capture, session.challenge_nonce || undefined)
        .then((result) => {
          setSession(result);
          if (result.status === "AWAITING_AUTHORIZATION") {
            setCustomerConfirmed(false);
            setCustomerPassword("");
            setPhase("confirm");
            setFeedback("");
          } else if (result.status === "SUCCEEDED") {
            setPhase("success");
            void loadHistory();
          } else if (result.status === "EXPIRED" || result.status === "CANCELLED") {
            setPhase("failure");
            setError(result.failure_reason || `FacePay session ${result.status.toLowerCase()}.`);
          } else if (result.status === "FAILED") {
            const reason = result.failure_reason || "";
            const isRetryable = RETRYABLE_SCAN_CODES.some((code) => reason.includes(code));
            if (isRetryable && result.challenge_nonce) {
              setFeedback(reason);
            } else {
              setPhase("failure");
              setError(reason || "FacePay verification failed. No wallet funds were debited.");
            }
          } else {
            setFeedback(result.failure_reason || "Hold steady inside the face guide.");
          }
        })
        .catch((e: unknown) => {
          setFeedback(`Scan rejected: ${messageFrom(e)}. The wallet was not charged.`);
        })
        .finally(() => {
          scanBusy.current = false;
        });
    },
    [session, phase, loadHistory],
  );

  const submitKioskCustomerConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || phase !== "confirm" || busy || !customerConfirmed || !customerPassword.trim()) return;
    setBusy(true);
    setError("");
    const idempotencyKey = `POS-K-${session.id}-${crypto.randomUUID().slice(0, 8)}`;
    try {
      const result = await api.customerConsent(session.id, {
        confirmed: true,
        password: customerPassword,
        expected_amount_paise: session.amount_paise,
        expected_merchant_id: session.merchant_user_id,
        idempotency_key: idempotencyKey,
      });
      syncPaymentUpdate(result);
    } catch (err) {
      setError(messageFrom(err));
      try {
        const latest = await api.getPayment(session.id);
        if (latest.status !== "AWAITING_AUTHORIZATION") {
          syncPaymentUpdate(latest);
        }
      } catch {
        // Keep current error displayed
      }
    } finally {
      setCustomerPassword("");
      setBusy(false);
    }
  };

  const cancelActiveCheckout = async () => {
    if (!session || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.cancelPayment(session.id);
      syncPaymentUpdate(res);
    } catch (err) {
      setError(messageFrom(err));
      try {
        const latest = await api.getPayment(session.id);
        syncPaymentUpdate(latest);
      } catch {
        // Keep error
      }
    } finally {
      setBusy(false);
    }
  };

  const closeCheckout = () => {
    if (busy) return;
    if (phase === "confirm" || phase === "scan") {
      void cancelActiveCheckout();
      return;
    }
    setSession(null);
    setLockedInvoice(null);
    setPhase("idle");
    setFeedback("");
    setError("");
    setCustomerPassword("");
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
    setCustomerPassword("");
    setCustomerConfirmed(false);
    setShowKioskConsent(false);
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
          <span className={styles.brandMark}>
            <ShoppingBasket size={25} strokeWidth={2.2} />
          </span>
          <div>
            <strong>
              DemoMart <span>POS</span>
            </strong>
            <small>RETAIL CHECKOUT SYSTEM</small>
          </div>
        </div>
        <nav className={styles.navigation} aria-label="DemoMart navigation">
          <button
            type="button"
            className={tab === "billing" ? styles.navActive : ""}
            onClick={() => setTab("billing")}
          >
            <ShoppingCart size={17} /> Billing Desk
          </button>
          <button
            type="button"
            className={tab === "transactions" ? styles.navActive : ""}
            onClick={() => {
              setTab("transactions");
              void loadHistory();
            }}
          >
            <History size={17} /> Transactions
          </button>
        </nav>
        <div className={styles.operator}>
          <span className={styles.operatorAvatar}>{merchantName.slice(0, 1).toUpperCase()}</span>
          <span>
            <strong>{merchantName}</strong>
            <small>Merchant / Counter 01</small>
          </span>
        </div>
      </header>

      <div className={styles.demoBar}>
        <ShieldCheck size={16} />
        <strong>DEMO BILLING SOFTWARE — NO REAL MONEY</strong>
        <span>Server-validated invoice &amp; customer-authorized FacePay ledger</span>
      </div>

      {tab === "billing" ? (
        <div className={styles.content}>
          <div className={styles.intro}>
            <div>
              <div className={styles.eyebrow}>RETAIL OPERATIONS / BILLING DESK</div>
              <h1>New customer checkout</h1>
              <p>
                Create a server-verified invoice, scan the customer&apos;s face, and collect genuine
                customer approval on their FacePay session before wallet settlement.
              </p>
            </div>
            <div className={styles.invoiceTag}>
              <FileText size={17} />
              <span>{invoiceId}</span>
            </div>
          </div>

          <section className={styles.metrics} aria-label="POS summary">
            <div>
              <span className={styles.metricIcon}>
                <ShoppingCart size={19} />
              </span>
              <div>
                <small>Items in current bill</small>
                <strong>{itemCount}</strong>
              </div>
            </div>
            <div>
              <span className={styles.metricIcon}>
                <CheckCircle2 size={19} />
              </span>
              <div>
                <small>Recent successful FacePay</small>
                <strong>{successfulCount}</strong>
              </div>
            </div>
            <div>
              <span className={styles.metricIcon}>
                <ScanFace size={19} />
              </span>
              <div>
                <small>Owned store terminal</small>
                <strong>{deviceId || "Not registered"}</strong>
              </div>
            </div>
          </section>

          <div className={styles.columns}>
            <section className={styles.catalog} aria-labelledby="catalog-heading">
              <div className={styles.panelHeading}>
                <div>
                  <h2 id="catalog-heading">Product catalog</h2>
                  <p>Prices loaded directly from FacePay backend catalog</p>
                </div>
                <span className={styles.panelCount}>{catalog.length} ITEMS</span>
              </div>
              {catalogError && <p className={styles.errorMessage}>{catalogError}</p>}
              <label className={styles.searchBox}>
                <Search size={19} />
                <input
                  aria-label="Search products"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search products or item codes…"
                />
              </label>
              <div className={styles.categories} aria-label="Product categories">
                {CATEGORIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={category === c}
                    className={category === c ? styles.categoryActive : ""}
                    onClick={() => setCategory(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <div className={styles.productGrid}>
                {visibleProducts.map((product) => (
                  <article className={styles.productCard} key={product.sku}>
                    <div className={styles.productPicture} aria-hidden="true">
                      {product.symbol}
                    </div>
                    <div className={styles.productInfo}>
                      <span className={styles.sku}>{product.sku}</span>
                      <h3>{product.name}</h3>
                      <small>{product.subtitle}</small>
                    </div>
                    <div className={styles.productFooter}>
                      <strong>{money(product.price_paise)}</strong>
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => changeQty(product.sku, 1)}
                        aria-label={`Add ${product.name}`}
                      >
                        <Plus size={16} /> Add
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              {!visibleProducts.length && (
                <div className={styles.noResults}>
                  {catalog.length ? "No demo products match your search." : "Loading backend product catalog…"}
                </div>
              )}
              <div className={styles.catalogFooter}>
                <Barcode size={16} /> Authoritative prices are enforced server-side from backend catalog.
              </div>
            </section>

            <aside className={styles.bill} aria-labelledby="bill-heading">
              <div className={styles.billHead}>
                <div>
                  <span className={styles.miniLabel}>CHECKOUT COUNTER 01</span>
                  <h2 id="bill-heading">Current bill</h2>
                </div>
                <span className={styles.billBadge}>{itemCount} ITEMS</span>
              </div>
              <div className={styles.cartLines}>
                {lines.length ? (
                  lines.map((line) => (
                    <div className={styles.line} key={line.sku}>
                      <div className={styles.lineDescription}>
                        <strong>{line.name}</strong>
                        <small>{money(line.pricePaise)} / unit</small>
                      </div>
                      <div className={styles.quantity}>
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() => changeQty(line.sku, -1)}
                          aria-label={`Remove one ${line.name}`}
                        >
                          <Minus size={14} />
                        </button>
                        <span>{line.quantity}</span>
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() => changeQty(line.sku, 1)}
                          aria-label={`Add one ${line.name}`}
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                      <strong>{money(line.quantity * line.pricePaise)}</strong>
                    </div>
                  ))
                ) : (
                  <div className={styles.emptyCart}>
                    <ShoppingBasket size={37} />
                    <strong>Your basket is empty</strong>
                    <small>Add a product to begin billing</small>
                  </div>
                )}
              </div>
              <div className={styles.billSummary}>
                <div>
                  <span>Subtotal (tax inclusive)</span>
                  <strong>{money(totalPaise)}</strong>
                </div>
                <div>
                  <span>Additional tax</span>
                  <strong>₹0.00</strong>
                </div>
                <div className={styles.grandTotal}>
                  <span>Amount to collect</span>
                  <strong>{money(totalPaise)}</strong>
                </div>
              </div>
              <div className={styles.payMethods}>
                <h3>Payment method</h3>
                <div className={styles.methodGrid}>
                  {METHODS.map(({ id, label, subtitle, icon: Icon, enabled }) => (
                    <button
                      key={id}
                      type="button"
                      className={`${styles.method} ${paymentChoice === id ? styles.methodActive : ""}`}
                      onClick={() => setPaymentChoice(id)}
                      disabled={locked}
                      aria-pressed={paymentChoice === id}
                    >
                      <Icon size={23} />
                      <strong>{label}</strong>
                      <small>{enabled ? subtitle : "Preview"}</small>
                    </button>
                  ))}
                </div>
              </div>
              {paymentChoice !== "facepay" && (
                <p className={styles.infoMessage}>
                  This payment method is a visual demo only. Choose FacePay to process a simulated wallet
                  payment through the shared backend.
                </p>
              )}
              {deviceError && <p className={styles.errorMessage}>{deviceError}</p>}
              {error && phase === "idle" && <p className={styles.errorMessage}>{error}</p>}
              <div className={styles.terminalSelect}>
                <label htmlFor="dm-pos-terminal">FacePay terminal</label>
                <select
                  id="dm-pos-terminal"
                  disabled={locked || !devices.length}
                  value={deviceId}
                  onChange={(e) => setDeviceId(e.target.value)}
                >
                  <option value="">Select owned terminal</option>
                  {devices.map((d) => (
                    <option value={d.id} key={d.id}>
                      {d.name} ({d.id})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className={styles.payButton}
                disabled={locked || !totalPaise || !deviceId || paymentChoice !== "facepay"}
                onClick={() => void startCheckout()}
              >
                <ScanFace size={22} />
                {busy ? "Creating invoice & session…" : `Pay ${money(totalPaise)} with FacePay`}
                <ArrowRight size={20} />
              </button>
              <button
                type="button"
                className={styles.clearButton}
                disabled={locked || !itemCount}
                onClick={() => setCart({})}
              >
                <Trash2 size={15} /> Clear current bill
              </button>
              <div className={styles.secureNote}>
                <LockKeyhole size={17} />
                <span>No debit on scan. Customer authentication/approval is required to settle funds.</span>
              </div>
            </aside>
          </div>
        </div>
      ) : (
        <div className={styles.content}>
          <div className={styles.intro}>
            <div>
              <div className={styles.eyebrow}>RETAIL OPERATIONS / AUDIT HISTORY</div>
              <h1>DemoMart POS invoices &amp; FacePay transactions</h1>
              <p>Persisted backend invoices and authoritative settled receipts for this store.</p>
            </div>
            <button
              className={styles.refreshButton}
              type="button"
              onClick={() => void loadHistory()}
              disabled={historyLoading}
            >
              <History size={16} />
              {historyLoading ? "Refreshing…" : "Refresh history"}
            </button>
          </div>
          <section className={styles.historyCard}>
            {historyError && <p className={styles.errorMessage}>{historyError}</p>}
            <div className={styles.tableScroll}>
              <table className={styles.historyTable}>
                <thead>
                  <tr>
                    <th>Invoice / Reference</th>
                    <th>Date</th>
                    <th>Items / Customer</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={`inv-${inv.id}`}>
                      <td>
                        <strong>{inv.receipt_number || inv.invoice_reference}</strong>
                        <small>
                          Invoice {inv.invoice_reference} · {inv.payment_session_id || "—"}
                        </small>
                      </td>
                      <td>{new Date(inv.created_at).toLocaleString("en-IN")}</td>
                      <td>{inv.line_items.map((l) => `${l.name} ×${l.quantity}`).join(", ")}</td>
                      <td>{money(inv.total_paise)}</td>
                      <td>
                        <span
                          className={`${styles.statusBadge} ${inv.status === "PAID" ? styles.statusSuccess : ""}`}
                        >
                          {inv.status.replaceAll("_", " ")}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {history
                    .filter((t) => !t.pos_invoice_id)
                    .map((row) => (
                      <tr key={row.id}>
                        <td>
                          <strong>{row.receipt_number || row.id}</strong>
                          <small>{row.order_id || row.session_id || "FacePay merchant session"}</small>
                        </td>
                        <td>{new Date(row.created_at).toLocaleString("en-IN")}</td>
                        <td>{row.customer_name}</td>
                        <td>{money(row.amount_paise ?? Math.round(row.amount_rupees * 100))}</td>
                        <td>
                          <span
                            className={`${styles.statusBadge} ${row.status === "SUCCEEDED" ? styles.statusSuccess : ""}`}
                          >
                            {(row.status || "UNKNOWN").replaceAll("_", " ")}
                          </span>
                        </td>
                      </tr>
                    ))}
                  {!invoices.length && !history.length && (
                    <tr>
                      <td colSpan={5} className={styles.tableEmpty}>
                        {historyLoading ? "Loading transaction history…" : "No merchant invoices or transactions yet."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      <footer className={styles.footer}>
        <span>
          <Landmark size={16} /> DemoMart is fictional and is not affiliated with a real supermarket.
        </span>
        <span>FacePay Educational Payment Simulator · No real money</span>
      </footer>

      {session && phase !== "idle" && lockedInvoice && (
        <div className={styles.modalBackdrop} role="presentation">
          <section className={styles.modal} role="dialog" aria-modal="true" aria-label="FacePay payment checkout">
            <div className={styles.modalHeader}>
              <div className={styles.modalBrand}>
                <ScanFace size={22} />
                <span>
                  <strong>FacePay secure checkout</strong>
                  <small>
                    {lockedInvoice.reference} · {session.id}
                  </small>
                </span>
              </div>
              <button type="button" disabled={busy} onClick={closeCheckout} aria-label="Close checkout">
                <X size={20} />
              </button>
            </div>
            <div className={styles.modalBanner}>
              <ShieldCheck size={15} /> DEMO PAYMENT — NO REAL MONEY
            </div>

            {phase === "scan" && (
              <div className={styles.modalContent}>
                <div className={styles.checkoutAmount}>
                  <span>Total payable</span>
                  <strong>{money(session.amount_paise)}</strong>
                  <small>Server-locked DemoMart invoice total</small>
                </div>
                <h2>Scan customer&apos;s face</h2>
                <p className={styles.modalLead}>
                  Position one enrolled customer in front of the live camera. Face recognition only
                  identifies the customer; it never debits funds.
                </p>
                <div className={styles.scannerBox}>
                  <CaptureStation
                    mock={false}
                    deviceId={session.device_id}
                    autoStart
                    autoCapture
                    purpose="payment"
                    onCapture={handleCapture}
                  />
                </div>
                <p className={styles.scanHint}>
                  <Clock3 size={16} />
                  {feedback || "Waiting for a live face. Liveness and identity checks run on the backend."}
                </p>
                <button type="button" className={styles.textButton} onClick={closeCheckout}>
                  Cancel checkout (no payment)
                </button>
              </div>
            )}

            {phase === "confirm" && (
              <div className={styles.modalContent}>
                <div className={styles.successIcon}>
                  <ShieldCheck size={36} />
                </div>
                <h2>Awaiting genuine customer approval</h2>
                <div className={styles.liveWaitPill}>
                  <Clock3 size={14} /> Waiting for {session.customer_name || "customer"}&apos;s approval…
                </div>
                <p className={styles.modalLead}>
                  Ask <strong>{session.customer_name}</strong> to tap{" "}
                  <strong>Approve &amp; Pay</strong> on their signed-in FacePay account (
                  <code>/user/dashboard</code>). The cashier cannot approve on the customer&apos;s behalf.
                </p>
                <div className={styles.reviewBox}>
                  <div>
                    <span>Paying to</span>
                    <strong>{session.store_name || "DemoMart POS"}</strong>
                  </div>
                  <div>
                    <span>Customer</span>
                    <strong>{session.customer_name || "Enrolled FacePay Customer"}</strong>
                  </div>
                  <div>
                    <span>Amount</span>
                    <strong>{money(session.amount_paise)}</strong>
                  </div>
                  <div>
                    <span>Session reference</span>
                    <strong>{session.id}</strong>
                  </div>
                </div>

                <div style={{ marginTop: "12px" }}>
                  <button
                    type="button"
                    className={styles.textButton}
                    onClick={() => setShowKioskConsent((v) => !v)}
                  >
                    <KeyRound size={14} style={{ display: "inline", marginRight: "6px" }} />
                    {showKioskConsent
                      ? "Hide single-device customer consent"
                      : "Customer doesn't have their phone? Verify FacePay password here (Demo)"}
                  </button>
                </div>

                {showKioskConsent && (
                  <form className={styles.kioskBox} onSubmit={(e) => void submitKioskCustomerConsent(e)}>
                    <label className={styles.consent}>
                      <input
                        type="checkbox"
                        checked={customerConfirmed}
                        onChange={(e) => setCustomerConfirmed(e.target.checked)}
                      />
                      <span>
                        <strong>Customer confirmation</strong>
                        <small>
                          The customer has reviewed {money(session.amount_paise)} and personally enters their
                          FacePay demo account password below (never enter real bank PINs or UPI passwords).
                        </small>
                      </span>
                    </label>
                    <label>
                      <span>{session.customer_name || "Customer"}&apos;s FacePay demo password</span>
                      <input
                        type="password"
                        autoComplete="off"
                        value={customerPassword}
                        onChange={(e) => setCustomerPassword(e.target.value)}
                        placeholder="Enter customer FacePay password"
                        required
                      />
                    </label>
                    <button
                      className={styles.payButton}
                      disabled={!customerConfirmed || !customerPassword.trim() || busy}
                      type="submit"
                    >
                      {busy ? "Verifying & settling…" : `Customer approves ${money(session.amount_paise)}`}
                    </button>
                  </form>
                )}

                {error && <p className={styles.errorMessage}>{error}</p>}
                <div className={styles.modalActions} style={{ gridTemplateColumns: "1fr" }}>
                  <button
                    className={styles.secondaryButton}
                    disabled={busy}
                    type="button"
                    onClick={() => void cancelActiveCheckout()}
                  >
                    Cancel checkout (no charge)
                  </button>
                </div>
              </div>
            )}

            {phase === "failure" && (
              <div className={styles.modalContent}>
                <div className={styles.failureIcon}>
                  <X size={36} />
                </div>
                <h2>Checkout could not complete</h2>
                <p className={styles.errorMessage}>
                  {error || session.failure_reason || "No funds were transferred."}
                </p>
                <div className={styles.modalActions}>
                  <button type="button" className={styles.secondaryButton} onClick={nextBill}>
                    Start new bill
                  </button>
                  <button
                    type="button"
                    className={styles.payButton}
                    onClick={() => {
                      setSession(null);
                      setPhase("idle");
                      setLockedInvoice(null);
                      setError("");
                    }}
                  >
                    Try checkout again with this cart
                  </button>
                </div>
              </div>
            )}

            {phase === "cancelled" && (
              <div className={styles.modalContent}>
                <div className={styles.failureIcon}>
                  <X size={36} />
                </div>
                <h2>Payment declined / cancelled</h2>
                <p className={styles.modalLead}>
                  {session.failure_reason || "The checkout was cancelled. No funds were transferred."}
                </p>
                <button type="button" className={styles.payButton} onClick={nextBill}>
                  Return to billing
                </button>
              </div>
            )}

            {phase === "success" && (
              <div className={styles.modalContent}>
                <div className={styles.receiptArea}>
                  <div className={styles.successIcon}>
                    <CheckCircle2 size={39} />
                  </div>
                  <h2>Payment successful</h2>
                  <p className={styles.modalLead}>
                    DemoMart received simulated FacePay wallet funds verified by customer authorization.
                  </p>
                  <div className={styles.paidAmount}>{money(session.amount_paise)}</div>
                  <div className={styles.receiptBadge}>DEMO TRANSACTION — NO REAL MONEY</div>
                  <div className={styles.reviewBox}>
                    <div>
                      <span>Payment reference</span>
                      <strong>{receiptReference}</strong>
                    </div>
                    <div>
                      <span>Invoice number</span>
                      <strong>{lockedInvoice.reference}</strong>
                    </div>
                    <div>
                      <span>Customer</span>
                      <strong>{receipt?.customer_name || session.customer_name || "FacePay Customer"}</strong>
                    </div>
                    <div>
                      <span>Date &amp; time</span>
                      <strong>
                        {receipt?.timestamp
                          ? new Date(receipt.timestamp).toLocaleString("en-IN")
                          : "See backend history"}
                      </strong>
                    </div>
                    <div>
                      <span>Status</span>
                      <strong>SUCCEEDED</strong>
                    </div>
                  </div>
                  <div className={styles.receiptItems}>
                    <strong>Invoice items</strong>
                    {lockedInvoice.lines.map((l) => (
                      <div key={l.sku}>
                        <span>
                          {l.name} × {l.quantity}
                        </span>
                        <span>{money(l.pricePaise * l.quantity)}</span>
                      </div>
                    ))}
                    <div>
                      <strong>Total</strong>
                      <strong>{money(lockedInvoice.totalPaise)}</strong>
                    </div>
                  </div>
                </div>
                <div className={styles.modalActions}>
                  <button type="button" className={styles.secondaryButton} onClick={() => window.print()}>
                    <Printer size={16} /> Print / Save receipt
                  </button>
                  <button type="button" className={styles.payButton} onClick={nextBill}>
                    Next customer <ArrowRight size={18} />
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
