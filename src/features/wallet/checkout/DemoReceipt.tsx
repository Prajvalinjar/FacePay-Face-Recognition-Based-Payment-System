"use client";
import { CheckCircle2, History, Printer } from "lucide-react";
import type { GatewayReceipt } from "@/types";
import { Button } from "@/components/ui/button";
import { formatInr } from "./PaymentSummary";

function cleanMethodLabel(
  method?: string | null,
  instrument?: string | null,
  providerMode?: string | null,
): string {
  if (providerMode === "cashfree_sandbox" || (instrument && instrument.toLowerCase().includes("cashfree"))) {
    const cleanMethod = method && !method.startsWith("demo_") ? method.toUpperCase() : "";
    return cleanMethod ? `Cashfree Sandbox · ${cleanMethod}` : "Cashfree Sandbox";
  }
  const base =
    method === "demo_card" || method === "Demo Debit / Credit Card"
      ? "Debit / Credit Card"
      : method === "demo_netbanking" || method === "Demo Net Banking"
        ? "Net Banking"
        : method === "demo_wallet" || method === "Demo External Wallet"
          ? "Wallet"
          : "UPI";
  if (instrument && !instrument.toLowerCase().startsWith("demo ")) {
    return `${base} · ${instrument}`;
  }
  return base;
}

export function DemoReceipt({
  receipt,
  onDone,
  onViewHistory,
}: {
  receipt: GatewayReceipt;
  onDone: () => void;
  onViewHistory: () => void;
}) {
  return (
    <div data-testid="demo-receipt-screen" style={{ display: "grid", gap: "1rem" }}>
      <div style={{ textAlign: "center", padding: "0.25rem 0", display: "grid", gap: "0.35rem" }}>
        <div
          style={{
            width: "48px",
            height: "48px",
            borderRadius: "9999px",
            background: "rgba(22, 163, 74, 0.12)",
            color: "#16a34a",
            margin: "0 auto",
            display: "grid",
            placeItems: "center",
          }}
        >
          <CheckCircle2 size={28} />
        </div>
        <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#15803d", letterSpacing: "0.04em", textTransform: "uppercase" }}>
          Payment Successful
        </div>
        <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#0f172a", lineHeight: 1.1 }}>
          +{formatInr(receipt.amount_rupees)}
        </div>
        <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
          FacePay Transaction Receipt
        </div>
      </div>

      <div
        style={{
          background: "#f8fafc",
          border: "1px solid #cbd5e1",
          borderRadius: "0.85rem",
          padding: "1rem",
          display: "grid",
          gap: "0.5rem",
          fontSize: "0.82rem",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
          <span style={{ color: "#64748b" }}>Receipt ID</span>
          <strong className="mono">{receipt.receipt_number}</strong>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
          <span style={{ color: "#64748b" }}>Transaction ID</span>
          <span className="mono">{receipt.transaction_reference}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
          <span style={{ color: "#64748b" }}>Order ID</span>
          <span className="mono">{receipt.order_id}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
          <span style={{ color: "#64748b" }}>Payment Method</span>
          <strong>{cleanMethodLabel(receipt.payment_method, receipt.dummy_instrument, receipt.provider_mode)}</strong>
        </div>
        {receipt.customer_name && (
          <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
            <span style={{ color: "#64748b" }}>Customer</span>
            <span>{receipt.customer_name}</span>
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", borderTop: "1px dashed #cbd5e1", paddingTop: "0.45rem" }}>
          <span style={{ color: "#64748b" }}>Date and Time</span>
          <span>{new Date(receipt.paid_at).toLocaleString("en-IN")}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
          <span style={{ color: "#64748b" }}>Wallet Balance After Payment</span>
          <strong style={{ color: "#4c1d95" }}>{formatInr(receipt.wallet_balance_rupees)}</strong>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
          <span style={{ color: "#64748b" }}>Payment Status</span>
          <strong style={{ color: "#16a34a" }}>SUCCESS</strong>
        </div>
      </div>

      <p
        data-testid="receipt-disclosure-footer"
        style={{
          textAlign: "center",
          fontSize: "0.74rem",
          color: "#64748b",
          margin: 0,
          padding: "0.15rem 0",
        }}
      >
        Academic prototype transaction. No real funds were transferred.
      </p>

      <div style={{ display: "grid", gap: "0.55rem" }}>
        <Button
          type="button"
          data-testid="receipt-done-btn"
          onClick={onDone}
          style={{ width: "100%", minHeight: "46px", background: "#7c3aed", color: "#ffffff", fontWeight: 700 }}
        >
          Go to Wallet
        </Button>
        <div className="grid-2" style={{ gap: "0.5rem" }}>
          <Button type="button" variant="outline" onClick={onViewHistory} style={{ minHeight: "42px" }}>
            <History size={15} />
            Transaction History
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => typeof window !== "undefined" && window.print()}
            style={{ minHeight: "42px" }}
          >
            <Printer size={15} />
            Print Receipt
          </Button>
        </div>
      </div>
    </div>
  );
}
