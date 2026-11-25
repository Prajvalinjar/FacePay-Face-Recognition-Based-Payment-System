"use client";
import { CheckCircle2, Loader2 } from "lucide-react";
import { formatInr } from "./PaymentSummary";

const STEPS = [
  "Verifying payment request",
  "Confirming transaction",
  "Updating FacePay wallet",
  "Preparing receipt",
];

export function ProcessingState({
  orderId,
  amountRupees,
  activeStep = 1,
}: {
  methodLabel?: string;
  orderId: string;
  amountRupees: number;
  activeStep?: number;
}) {
  return (
    <div
      data-testid="processing-state-screen"
      role="status"
      aria-live="polite"
      style={{
        display: "grid",
        gap: "1.05rem",
        padding: "0.75rem 0.2rem",
      }}
    >
      <div style={{ textAlign: "center", display: "grid", gap: "0.45rem" }}>
        <div
          style={{
            width: "58px",
            height: "58px",
            margin: "0 auto",
            borderRadius: "9999px",
            background: "rgba(124, 58, 237, 0.1)",
            color: "#7c3aed",
            display: "grid",
            placeItems: "center",
          }}
        >
          <Loader2 size={30} className="animate-spin" />
        </div>
        <h3 style={{ fontSize: "1.18rem", fontWeight: 800, color: "#0f172a", margin: 0 }}>
          Processing Payment
        </h3>
        <p style={{ fontSize: "0.84rem", color: "#64748b", margin: 0 }}>
          Please wait while we confirm your transaction.
        </p>
        <div style={{ fontSize: "0.78rem", color: "#475569", fontWeight: 600 }}>
          {formatInr(amountRupees)} · <span className="mono">{orderId}</span>
        </div>
      </div>

      <div
        style={{
          background: "#f8fafc",
          border: "1px solid #e2e8f0",
          borderRadius: "0.85rem",
          padding: "0.95rem 1.05rem",
          display: "grid",
          gap: "0.65rem",
        }}
      >
        {STEPS.map((label, idx) => {
          const done = idx < activeStep;
          const current = idx === activeStep;
          return (
            <div
              key={label}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.65rem",
                fontSize: "0.84rem",
                fontWeight: current ? 700 : 500,
                color: done ? "#15803d" : current ? "#4c1d95" : "#64748b",
              }}
            >
              {done ? (
                <CheckCircle2 size={17} style={{ color: "#16a34a", flexShrink: 0 }} />
              ) : current ? (
                <Loader2 size={17} className="animate-spin" style={{ color: "#7c3aed", flexShrink: 0 }} />
              ) : (
                <span
                  style={{
                    width: "17px",
                    height: "17px",
                    borderRadius: "9999px",
                    border: "2px solid #cbd5e1",
                    display: "inline-block",
                    flexShrink: 0,
                  }}
                />
              )}
              <span>{label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
