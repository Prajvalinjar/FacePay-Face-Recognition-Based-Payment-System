"use client";
import { ArrowLeft } from "lucide-react";
import type { CashfreeOrderStatusItem } from "@/types";

export function formatInr(amountRupees: number): string {
  return `₹${amountRupees.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatCompactInr(amountRupees: number): string {
  const isWhole = Number.isInteger(amountRupees);
  return `₹${amountRupees.toLocaleString("en-IN", {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function humanStatus(orderStatus: string): { label: string; bg: string; color: string } {
  switch (orderStatus) {
    case "SUCCESS":
    case "PAID":
      return { label: "Paid", bg: "rgba(16, 185, 129, 0.18)", color: "#34d399" };
    case "PROCESSING":
      return { label: "Processing", bg: "rgba(59, 130, 246, 0.2)", color: "#93c5fd" };
    case "FAILED":
      return { label: "Failed", bg: "rgba(239, 68, 68, 0.2)", color: "#fca5a5" };
    case "CANCELLED":
      return { label: "Cancelled", bg: "rgba(148, 163, 184, 0.2)", color: "#cbd5e1" };
    case "EXPIRED":
      return { label: "Expired", bg: "rgba(245, 158, 11, 0.2)", color: "#fcd34d" };
    default:
      return { label: "Awaiting Payment", bg: "rgba(245, 158, 11, 0.2)", color: "#fcd34d" };
  }
}

export function PaymentSummary({
  order,
  customerName,
  onEditAmount,
  canEditAmount = true,
}: {
  order: CashfreeOrderStatusItem;
  customerName?: string;
  onEditAmount?: () => void;
  canEditAmount?: boolean;
}) {
  const statusBadge = humanStatus(order.order_status);

  return (
    <div
      data-testid="payment-summary-card"
      style={{
        background: "linear-gradient(135deg, #0f172a 0%, #1e1b4b 100%)",
        borderRadius: "0.95rem",
        padding: "1.1rem 1.25rem",
        color: "#f8fafc",
        display: "grid",
        gap: "0.65rem",
        boxShadow: "0 10px 24px -10px rgba(15, 23, 42, 0.4)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
        <span style={{ fontSize: "0.78rem", fontWeight: 700, letterSpacing: "0.04em", color: "#c4b5fd" }}>
          FacePay Checkout
        </span>

        <span
          data-testid="summary-payment-status"
          style={{
            padding: "0.2rem 0.6rem",
            borderRadius: "9999px",
            fontSize: "0.7rem",
            fontWeight: 700,
            background: statusBadge.bg,
            color: statusBadge.color,
          }}
        >
          {statusBadge.label}
        </span>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
        <div data-testid="summary-amount" style={{ fontSize: "clamp(1.65rem, 4vw, 2.05rem)", fontWeight: 800, lineHeight: 1.15 }}>
          {formatInr(order.amount_rupees)}
        </div>
        {canEditAmount && onEditAmount && (
          <button
            type="button"
            data-testid="edit-amount-btn"
            onClick={onEditAmount}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.35rem",
              padding: "0.4rem 0.72rem",
              borderRadius: "0.5rem",
              background: "rgba(255, 255, 255, 0.1)",
              color: "#e2e8f0",
              fontSize: "0.75rem",
              fontWeight: 600,
              border: "1px solid rgba(255, 255, 255, 0.16)",
              minHeight: "36px",
            }}
          >
            <ArrowLeft size={13} />
            Edit Amount
          </button>
        )}
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.5rem 1rem",
          flexWrap: "wrap",
          paddingTop: "0.55rem",
          borderTop: "1px solid rgba(255, 255, 255, 0.12)",
          fontSize: "0.74rem",
          color: "#cbd5e1",
        }}
      >
        <span>
          Wallet Top-Up{customerName ? ` · ${customerName}` : ""}
        </span>
        <span data-testid="summary-order-id" style={{ fontFamily: "monospace", color: "#e9d5ff", fontWeight: 600 }}>
          {order.order_id}
        </span>
      </div>
    </div>
  );
}
