"use client";
import { useState } from "react";
import { ArrowRight, Building2, CheckCircle2, CreditCard, Wallet } from "lucide-react";
import type { DemoPaymentMethodId, DemoSubMethodId } from "@/types";
import { Button } from "@/components/ui/button";
import { formatCompactInr, formatInr } from "./PaymentSummary";

type AppOption = {
  id: string;
  name: string;
  desc: string;
  icon: "quick" | "instant" | "bank" | "app";
};

const UPI_APP_OPTIONS: AppOption[] = [
  { id: "Quick UPI", name: "Quick UPI", desc: "1-tap instant approval", icon: "quick" },
  { id: "Instant Pay", name: "Instant Pay", desc: "Direct account rail", icon: "instant" },
  { id: "Bank UPI", name: "Bank UPI", desc: "Primary bank handle", icon: "bank" },
  { id: "UPI App", name: "UPI App", desc: "Universal mobile pay", icon: "app" },
];

const CARD_OPTIONS = [
  { id: "Visa Debit (•••• 4242)", subtitle: "Instant approval · Test card" },
  { id: "Mastercard (•••• 8810)", subtitle: "Pre-authorized test card" },
  { id: "RuPay Card (•••• 9012)", subtitle: "Domestic test rail" },
];

const BANK_OPTIONS = [
  { id: "FacePay Bank", subtitle: "Instant simulated net banking" },
  { id: "Apex National Bank", subtitle: "Retail account test flow" },
  { id: "Bharat Sim Bank", subtitle: "Standard NEFT/IMPS test rail" },
];

const WALLET_OPTIONS = [
  { id: "PaySim Wallet", subtitle: "Instant simulated balance" },
  { id: "UniPay Wallet", subtitle: "Mobile wallet test rail" },
  { id: "CampusPay Wallet", subtitle: "Academic partner wallet" },
];

function OriginalUpiAppIcon({ kind }: { kind: AppOption["icon"] }) {
  // Original fintech squircle SVG badges (no unauthorized third-party brand marks)
  if (kind === "quick") {
    return (
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" style={{ flexShrink: 0 }}>
        <defs>
          <linearGradient id="fp-quick" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0d9488" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>
        <rect width="36" height="36" rx="10" fill="url(#fp-quick)" />
        <path d="M12 12L19 18L12 24" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <path d="M18 12L25 18L18 24" stroke="#d1fae5" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </svg>
    );
  }
  if (kind === "instant") {
    return (
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" style={{ flexShrink: 0 }}>
        <defs>
          <linearGradient id="fp-instant" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#5b21b6" />
            <stop offset="100%" stopColor="#7c3aed" />
          </linearGradient>
        </defs>
        <rect width="36" height="36" rx="10" fill="url(#fp-instant)" />
        <path d="M20 8L12 19H18L16 28L24 17H18L20 8Z" fill="#ffffff" />
      </svg>
    );
  }
  if (kind === "bank") {
    return (
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" style={{ flexShrink: 0 }}>
        <defs>
          <linearGradient id="fp-bank" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0284c7" />
            <stop offset="100%" stopColor="#2563eb" />
          </linearGradient>
        </defs>
        <rect width="36" height="36" rx="10" fill="url(#fp-bank)" />
        <path d="M18 9L27 14H9L18 9Z" fill="#ffffff" />
        <rect x="11" y="16" width="2.8" height="8" rx="1" fill="#e0f2fe" />
        <rect x="16.6" y="16" width="2.8" height="8" rx="1" fill="#e0f2fe" />
        <rect x="22.2" y="16" width="2.8" height="8" rx="1" fill="#e0f2fe" />
        <rect x="9" y="25.5" width="18" height="2.2" rx="1.1" fill="#ffffff" />
      </svg>
    );
  }
  return (
    <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" style={{ flexShrink: 0 }}>
      <defs>
        <linearGradient id="fp-app" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0f172a" />
          <stop offset="100%" stopColor="#312e81" />
        </linearGradient>
      </defs>
      <rect width="36" height="36" rx="10" fill="url(#fp-app)" />
      <circle cx="18" cy="18" r="8" stroke="#61dfb3" strokeWidth="2.4" fill="none" />
      <path d="M15 18L17.3 20.3L21.8 15.8" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

function SimulationQrGraphic({ orderId }: { orderId: string }) {
  // Purely visual SVG QR matrix seeded from internal orderId;
  // encodes NO real UPI payment URI, VPA, or bank destination.
  const seed = orderId.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const cells: Array<{ x: number; y: number }> = [];
  for (let row = 0; row < 11; row++) {
    for (let col = 0; col < 11; col++) {
      const corner =
        (row < 3 && col < 3) ||
        (row < 3 && col > 7) ||
        (row > 7 && col < 3);
      if (corner || ((row * 13 + col * 7 + seed) % 3 === 0)) {
        cells.push({ x: col * 10 + 10, y: row * 10 + 10 });
      }
    }
  }
  return (
    <svg
      width="128"
      height="128"
      viewBox="0 0 130 130"
      role="img"
      aria-label={`Simulation QR visual for order ${orderId}`}
      style={{
        background: "#ffffff",
        borderRadius: "0.7rem",
        border: "1px solid #cbd5e1",
        padding: "5px",
        flexShrink: 0,
      }}
    >
      <rect width="130" height="130" fill="#ffffff" />
      {cells.map((c, idx) => (
        <rect key={idx} x={c.x} y={c.y} width="8" height="8" rx="1.5" fill="#0f172a" />
      ))}
    </svg>
  );
}

export function DemoUPIFlow({
  orderId,
  amountRupees,
  selectedMethod,
  onContinueToAuth,
  busy,
}: {
  orderId: string;
  amountRupees: number;
  selectedMethod: DemoPaymentMethodId;
  onContinueToAuth: (payload: {
    payment_method: DemoPaymentMethodId;
    sub_method: DemoSubMethodId;
    instrument_label: string;
    demo_upi_id?: string;
  }) => void;
  busy?: boolean;
}) {
  const [upiTab, setUpiTab] = useState<"upi_app" | "upi_id" | "demo_qr">("upi_app");
  const [selectedApp, setSelectedApp] = useState<string>(UPI_APP_OPTIONS[0].id);
  const [demoUpiId, setDemoUpiId] = useState<string>("customer@facepay-demo");
  const [upiIdError, setUpiIdError] = useState<string | null>(null);

  const [selectedCard, setSelectedCard] = useState<string>(CARD_OPTIONS[0].id);
  const [selectedBank, setSelectedBank] = useState<string>(BANK_OPTIONS[0].id);
  const [selectedWallet, setSelectedWallet] = useState<string>(WALLET_OPTIONS[0].id);

  function handleUpiSubmit() {
    setUpiIdError(null);
    if (upiTab === "upi_app") {
      onContinueToAuth({
        payment_method: "demo_upi",
        sub_method: "upi_app",
        instrument_label: selectedApp,
      });
      return;
    }
    if (upiTab === "upi_id") {
      const cleaned = demoUpiId.trim().toLowerCase();
      if (!cleaned.includes("@") || !cleaned.endsWith("demo")) {
        setUpiIdError("Use a test identifier ending in @facepay-demo (real bank handles are disabled).");
        return;
      }
      onContinueToAuth({
        payment_method: "demo_upi",
        sub_method: "upi_id",
        instrument_label: cleaned,
        demo_upi_id: cleaned,
      });
      return;
    }
    onContinueToAuth({
      payment_method: "demo_upi",
      sub_method: "demo_qr",
      instrument_label: "UPI QR (Simulation)",
    });
  }

  if (selectedMethod !== "demo_upi") {
    const configMap: Record<
      Exclude<DemoPaymentMethodId, "demo_upi">,
      {
        title: string;
        choices: Array<{ id: string; subtitle: string }>;
        active: string;
        set: (v: string) => void;
        sub: DemoSubMethodId;
        note: string;
        icon: React.ReactNode;
      }
    > = {
      demo_card: {
        title: "Pay via Card",
        choices: CARD_OPTIONS,
        active: selectedCard,
        set: setSelectedCard,
        sub: "card",
        note: "Test card selection only — no card numbers or CVVs are requested.",
        icon: <CreditCard size={18} style={{ color: "#7c3aed" }} />,
      },
      demo_netbanking: {
        title: "Pay via Net Banking",
        choices: BANK_OPTIONS,
        active: selectedBank,
        set: setSelectedBank,
        sub: "netbanking",
        note: "Simulated net banking selection — no banking password required.",
        icon: <Building2 size={18} style={{ color: "#7c3aed" }} />,
      },
      demo_wallet: {
        title: "Pay via Wallet",
        choices: WALLET_OPTIONS,
        active: selectedWallet,
        set: setSelectedWallet,
        sub: "external_wallet",
        note: "Partner wallet balance is simulated locally.",
        icon: <Wallet size={18} style={{ color: "#7c3aed" }} />,
      },
    };
    const cfg = configMap[selectedMethod];

    return (
      <div
        data-testid={`demo-alt-flow-${selectedMethod}`}
        style={{
          background: "#f8fafc",
          border: "1px solid #e2e8f0",
          borderRadius: "0.85rem",
          padding: "1rem",
          display: "grid",
          gap: "0.8rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
            {cfg.icon}
            <h4 style={{ fontSize: "0.95rem", fontWeight: 700, color: "#0f172a", margin: 0 }}>{cfg.title}</h4>
          </div>
          <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#4c1d95" }}>{formatInr(amountRupees)}</span>
        </div>

        <div style={{ display: "grid", gap: "0.45rem" }}>
          {cfg.choices.map((item) => {
            const active = cfg.active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => cfg.set(item.id)}
                style={{
                  padding: "0.7rem 0.85rem",
                  minHeight: "48px",
                  borderRadius: "0.65rem",
                  border: active ? "2px solid #7c3aed" : "1px solid #e2e8f0",
                  background: "#ffffff",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  textAlign: "left",
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: "0.85rem", color: "#0f172a" }}>{item.id}</div>
                  <div style={{ fontSize: "0.72rem", color: "#64748b" }}>{item.subtitle}</div>
                </div>
                {active && <CheckCircle2 size={17} style={{ color: "#7c3aed", flexShrink: 0 }} />}
              </button>
            );
          })}
        </div>

        <p style={{ fontSize: "0.74rem", color: "#64748b", margin: 0 }}>{cfg.note}</p>

        <Button
          type="button"
          data-testid="continue-to-auth-btn"
          disabled={busy}
          onClick={() =>
            onContinueToAuth({
              payment_method: selectedMethod,
              sub_method: cfg.sub,
              instrument_label: cfg.active,
            })
          }
          style={{ width: "100%", minHeight: "46px", background: "#7c3aed", color: "#ffffff", fontWeight: 700 }}
        >
          {busy ? "Preparing Authorization..." : `Continue · ${formatCompactInr(amountRupees)}`}
          <ArrowRight size={16} />
        </Button>
      </div>
    );
  }

  return (
    <div
      data-testid="demo-upi-flow"
      style={{
        background: "#f8fafc",
        border: "1px solid #e2e8f0",
        borderRadius: "0.85rem",
        padding: "1rem",
        display: "grid",
        gap: "0.85rem",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
        <span style={{ fontSize: "0.92rem", fontWeight: 700, color: "#0f172a" }}>Pay with UPI</span>
        <span style={{ fontSize: "0.74rem", color: "#64748b", fontWeight: 600 }}>
          Zero fees · Instant wallet credit
        </span>
      </div>

      {/* Three Clean UPI Tabs */}
      <div
        role="tablist"
        aria-label="UPI Payment Options"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          gap: "0.25rem",
          background: "#e2e8f0",
          padding: "0.22rem",
          borderRadius: "0.6rem",
        }}
      >
        {(
          [
            ["upi_app", "UPI Apps"],
            ["upi_id", "UPI ID"],
            ["demo_qr", "QR"],
          ] as const
        ).map(([key, label]) => {
          const active = upiTab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`upi-tab-${key}`}
              onClick={() => setUpiTab(key)}
              style={{
                minHeight: "38px",
                padding: "0.4rem 0.5rem",
                borderRadius: "0.45rem",
                background: active ? "#ffffff" : "transparent",
                color: active ? "#4c1d95" : "#475569",
                fontWeight: 700,
                fontSize: "0.8rem",
                boxShadow: active ? "0 1px 3px rgba(15,23,42,0.08)" : "none",
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: UPI Apps (Neutral names, original crisp icons, zero @facepay-app1 clutter) */}
      {upiTab === "upi_app" && (
        <div data-testid="upi-option-app" style={{ display: "grid", gap: "0.5rem" }}>
          <div style={{ display: "grid", gap: "0.45rem" }}>
            {UPI_APP_OPTIONS.map((app) => {
              const active = selectedApp === app.id;
              return (
                <button
                  key={app.id}
                  type="button"
                  data-testid={`upi-app-${app.id.toLowerCase().replace(/\s+/g, "-")}`}
                  onClick={() => setSelectedApp(app.id)}
                  style={{
                    padding: "0.65rem 0.8rem",
                    minHeight: "54px",
                    borderRadius: "0.7rem",
                    border: active ? "2px solid #7c3aed" : "1px solid #e2e8f0",
                    background: "#ffffff",
                    boxShadow: active ? "0 4px 12px -4px rgba(124, 58, 237, 0.16)" : "none",
                    display: "flex",
                    alignItems: "center",
                    gap: "0.75rem",
                    textAlign: "left",
                  }}
                >
                  <OriginalUpiAppIcon kind={app.icon} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: "0.88rem", color: "#0f172a" }}>{app.name}</div>
                    <div style={{ fontSize: "0.73rem", color: "#64748b" }}>{app.desc}</div>
                  </div>
                  {active ? (
                    <CheckCircle2 size={18} style={{ color: "#7c3aed", flexShrink: 0 }} />
                  ) : (
                    <span
                      style={{
                        width: "18px",
                        height: "18px",
                        borderRadius: "9999px",
                        border: "1.5px solid #cbd5e1",
                        flexShrink: 0,
                      }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <p style={{ fontSize: "0.7rem", color: "#64748b", margin: "0.1rem 0 0" }}>
            Simulated UPI app rails (patterned after Google Pay, PhonePe, Paytm, and BHIM UPI) — no external app launch.
          </p>
        </div>
      )}

      {/* Tab 2: UPI ID */}
      {upiTab === "upi_id" && (
        <div data-testid="upi-option-id" style={{ display: "grid", gap: "0.55rem" }}>
          <label htmlFor="demo-upi-id-input" style={{ fontSize: "0.78rem", fontWeight: 700, color: "#0f172a" }}>
            Test UPI ID
          </label>
          <input
            id="demo-upi-id-input"
            type="text"
            value={demoUpiId}
            onChange={(e) => {
              setDemoUpiId(e.target.value);
              setUpiIdError(null);
            }}
            placeholder="customer@facepay-demo"
            style={{
              width: "100%",
              minHeight: "44px",
              padding: "0.65rem 0.85rem",
              borderRadius: "0.6rem",
              border: upiIdError ? "2px solid #dc2626" : "1px solid #cbd5e1",
              background: "#ffffff",
              color: "#0f172a",
              fontSize: "0.94rem",
            }}
          />
          {upiIdError && (
            <div role="alert" style={{ fontSize: "0.75rem", color: "#dc2626", fontWeight: 600 }}>
              {upiIdError}
            </div>
          )}
          <div
            style={{
              background: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: "0.65rem",
              padding: "0.65rem 0.85rem",
              fontSize: "0.77rem",
              display: "flex",
              justifyContent: "space-between",
              gap: "0.5rem",
              flexWrap: "wrap",
            }}
          >
            <span style={{ color: "#64748b" }}>Payee: <strong style={{ color: "#0f172a" }}>FacePay Wallet</strong></span>
            <span style={{ color: "#64748b" }}>Handle format: <strong>@facepay-demo</strong></span>
          </div>
        </div>
      )}

      {/* Tab 3: QR */}
      {upiTab === "demo_qr" && (
        <div
          data-testid="upi-option-qr"
          style={{
            background: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "0.75rem",
            padding: "0.9rem",
            display: "flex",
            alignItems: "center",
            gap: "1rem",
            flexWrap: "wrap",
          }}
        >
          <SimulationQrGraphic orderId={orderId} />
          <div style={{ flex: 1, minWidth: "165px", display: "grid", gap: "0.35rem" }}>
            <span
              data-testid="qr-simulation-pill"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.3rem",
                padding: "0.18rem 0.55rem",
                borderRadius: "9999px",
                background: "#f1f5f9",
                border: "1px solid #cbd5e1",
                color: "#334155",
                fontSize: "0.7rem",
                fontWeight: 700,
                width: "fit-content",
              }}
            >
              Simulation
            </span>
            <div style={{ fontSize: "0.9rem", fontWeight: 800, color: "#0f172a" }}>
              Scan or Continue · {formatInr(amountRupees)}
            </div>
            <div style={{ fontSize: "0.74rem", color: "#64748b" }}>
              Ref: <span className="mono">{orderId}</span>
            </div>
            <div style={{ fontSize: "0.71rem", color: "#64748b" }}>
              Display-only QR code for internal checkout. No live UPI payment link encoded.
            </div>
          </div>
        </div>
      )}

      <Button
        type="button"
        data-testid="continue-to-auth-btn"
        disabled={busy}
        onClick={handleUpiSubmit}
        style={{
          width: "100%",
          minHeight: "48px",
          background: "#7c3aed",
          color: "#ffffff",
          fontWeight: 700,
          fontSize: "0.94rem",
        }}
      >
        {busy ? "Preparing Payment..." : `Continue · ${formatCompactInr(amountRupees)}`}
        <ArrowRight size={16} />
      </Button>
    </div>
  );
}
