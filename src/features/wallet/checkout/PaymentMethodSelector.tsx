"use client";
import { Building2, CreditCard, Smartphone, Wallet } from "lucide-react";
import type { DemoPaymentMethodId } from "@/types";

export interface MethodOption {
  id: DemoPaymentMethodId;
  label: string;
  dummy_hint: string;
  badge?: string | null;
}

const POLISHED_METHODS: Array<{
  id: DemoPaymentMethodId;
  title: string;
  subtitle: string;
  badge?: string;
}> = [
  {
    id: "demo_upi",
    title: "UPI",
    subtitle: "UPI apps, UPI ID, or QR",
    badge: "Recommended",
  },
  {
    id: "demo_card",
    title: "Debit / Credit Card",
    subtitle: "Saved test card (•••• 4242)",
  },
  {
    id: "demo_netbanking",
    title: "Net Banking",
    subtitle: "Instant bank transfer",
  },
  {
    id: "demo_wallet",
    title: "Wallet",
    subtitle: "Partner wallet balance",
  },
];

function MethodIcon({ id, active }: { id: DemoPaymentMethodId; active: boolean }) {
  const color = active ? "#ffffff" : "#475569";
  const bg = active ? "#7c3aed" : "#f1f5f9";
  const boxStyle = {
    width: "36px",
    height: "36px",
    borderRadius: "0.6rem",
    background: bg,
    display: "grid",
    placeItems: "center",
    flexShrink: 0,
    transition: "all 0.15s ease",
  };

  if (id === "demo_upi") {
    return (
      <span style={boxStyle}>
        <Smartphone size={18} style={{ color }} />
      </span>
    );
  }
  if (id === "demo_card") {
    return (
      <span style={boxStyle}>
        <CreditCard size={18} style={{ color }} />
      </span>
    );
  }
  if (id === "demo_netbanking") {
    return (
      <span style={boxStyle}>
        <Building2 size={18} style={{ color }} />
      </span>
    );
  }
  return (
    <span style={boxStyle}>
      <Wallet size={18} style={{ color }} />
    </span>
  );
}

export function PaymentMethodSelector({
  methods,
  selectedMethod,
  onSelect,
  disabled,
}: {
  methods?: MethodOption[];
  selectedMethod: DemoPaymentMethodId;
  onSelect: (method: DemoPaymentMethodId) => void;
  disabled?: boolean;
}) {
  const availableIds = methods?.length ? new Set(methods.map((m) => m.id)) : null;
  const items = availableIds
    ? POLISHED_METHODS.filter((item) => availableIds.has(item.id))
    : POLISHED_METHODS;

  return (
    <div data-testid="payment-method-selector" style={{ display: "grid", gap: "0.55rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
        <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "#0f172a" }}>
          Select a payment method
        </span>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))",
          gap: "0.55rem",
        }}
      >
        {items.map((m) => {
          const active = selectedMethod === m.id;
          return (
            <button
              key={m.id}
              type="button"
              disabled={disabled}
              data-testid={`method-option-${m.id}`}
              aria-pressed={active}
              onClick={() => onSelect(m.id)}
              style={{
                padding: "0.7rem 0.8rem",
                minHeight: "60px",
                borderRadius: "0.75rem",
                border: active ? "2px solid #7c3aed" : "1px solid #e2e8f0",
                background: active ? "rgba(124, 58, 237, 0.05)" : "#ffffff",
                boxShadow: active ? "0 4px 12px -4px rgba(124, 58, 237, 0.2)" : "0 1px 2px rgba(15, 23, 42, 0.03)",
                display: "flex",
                alignItems: "center",
                gap: "0.65rem",
                textAlign: "left",
                transition: "all 0.15s ease",
              }}
            >
              <MethodIcon id={m.id} active={active} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.38rem", flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 700, fontSize: "0.86rem", color: active ? "#4c1d95" : "#0f172a" }}>
                    {m.title}
                  </span>
                  {m.badge && (
                    <span
                      style={{
                        fontSize: "0.63rem",
                        fontWeight: 700,
                        padding: "0.1rem 0.42rem",
                        borderRadius: "9999px",
                        background: "#ede9fe",
                        color: "#5b21b6",
                      }}
                    >
                      {m.badge}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: "0.72rem", color: "#64748b", marginTop: "0.12rem" }}>
                  {m.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
