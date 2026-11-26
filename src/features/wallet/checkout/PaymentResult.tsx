"use client";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  History,
  Receipt,
  RefreshCw,
} from "lucide-react";
import type { CashfreeOrderStatusItem, GatewayReceipt } from "@/types";
import { Button } from "@/components/ui/button";
import { formatInr } from "./PaymentSummary";

function displayPaymentMethod(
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

export function PaymentResult({
  outcome,
  order,
  receipt,
  reason,
  busy,
  onViewReceipt,
  onGoToWallet,
  onViewHistory,
  onRetry,
  onRefreshStatus,
}: {
  outcome: "success" | "failed" | "cancelled" | "timeout";
  order: CashfreeOrderStatusItem;
  receipt?: GatewayReceipt | null;
  reason?: string | null;
  busy?: boolean;
  onViewReceipt: () => void;
  onGoToWallet: () => void;
  onViewHistory: () => void;
  onRetry: () => void;
  onRefreshStatus: () => void;
}) {
  if (outcome === "success" && receipt) {
    const cleanMethod = displayPaymentMethod(receipt.payment_method, receipt.dummy_instrument, receipt.provider_mode);
    return (
      <div data-testid="payment-result-success" style={{ display: "grid", gap: "1rem" }}>
        <div style={{ textAlign: "center", padding: "0.25rem 0", display: "grid", gap: "0.4rem" }}>
          <div
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "9999px",
              background: "rgba(22, 163, 74, 0.12)",
              color: "#16a34a",
              margin: "0 auto",
              display: "grid",
              placeItems: "center",
            }}
          >
            <CheckCircle2 size={34} />
          </div>
          <h3 style={{ fontSize: "1.25rem", fontWeight: 800, color: "#0f172a", margin: 0 }}>
            Payment Successful
          </h3>
          <p style={{ fontSize: "0.92rem", fontWeight: 600, color: "#475569", margin: 0 }}>
            {formatInr(receipt.amount_rupees)} added to your wallet
          </p>
        </div>

        <div
          style={{
            background: "#f8fafc",
            border: "1px solid #e2e8f0",
            borderRadius: "0.85rem",
            padding: "0.95rem 1.05rem",
            display: "grid",
            gap: "0.48rem",
            fontSize: "0.82rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
            <span style={{ color: "#64748b" }}>Transaction ID</span>
            <strong className="mono">{receipt.transaction_reference}</strong>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
            <span style={{ color: "#64748b" }}>Order Reference</span>
            <span className="mono">{receipt.order_id}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
            <span style={{ color: "#64748b" }}>Payment Method</span>
            <strong>{cleanMethod}</strong>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
            <span style={{ color: "#64748b" }}>Amount</span>
            <strong style={{ color: "#16a34a" }}>+{formatInr(receipt.amount_rupees)}</strong>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
            <span style={{ color: "#64748b" }}>Date &amp; Time</span>
            <span>{new Date(receipt.paid_at).toLocaleString("en-IN")}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
            <span style={{ color: "#64748b" }}>Updated Wallet Balance</span>
            <strong style={{ color: "#4c1d95" }}>{formatInr(receipt.wallet_balance_rupees)}</strong>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
            <span style={{ color: "#64748b" }}>Transaction Status</span>
            <strong style={{ color: "#16a34a" }}>{order.order_status}</strong>
          </div>
        </div>

        <div style={{ display: "grid", gap: "0.55rem" }}>
          <Button
            type="button"
            data-testid="view-receipt-btn"
            onClick={onViewReceipt}
            style={{ width: "100%", minHeight: "46px", background: "#7c3aed", color: "#ffffff", fontWeight: 700 }}
          >
            <Receipt size={16} />
            View Receipt
          </Button>
          <div className="grid-2" style={{ gap: "0.5rem" }}>
            <Button
              type="button"
              variant="outline"
              data-testid="go-to-wallet-btn"
              onClick={onGoToWallet}
              style={{ minHeight: "42px" }}
            >
              Go to Wallet
            </Button>
            <Button
              type="button"
              variant="outline"
              data-testid="view-history-btn"
              onClick={onViewHistory}
              style={{ minHeight: "42px" }}
            >
              <History size={15} />
              Transaction History
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (outcome === "timeout") {
    return (
      <div data-testid="payment-result-timeout" style={{ display: "grid", gap: "0.95rem" }}>
        <div style={{ padding: "1rem", borderRadius: "0.85rem", background: "#fffbeb", border: "1px solid #fcd34d", color: "#92400e", display: "grid", gap: "0.35rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 800, fontSize: "1.04rem" }}>
            <Clock size={20} />
            Payment Status Pending
          </div>
          <div style={{ fontSize: "0.84rem" }}>
            {reason || "Confirmation timed out. Your wallet balance is unchanged while this transaction is pending."}
          </div>
        </div>

        <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "0.8rem", padding: "0.85rem 1rem", fontSize: "0.82rem", display: "grid", gap: "0.38rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "#64748b" }}>Order Reference</span>
            <span className="mono">{order.order_id}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "#64748b" }}>Amount</span>
            <strong>{formatInr(order.amount_rupees)}</strong>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "#64748b" }}>Transaction Status</span>
            <strong style={{ color: "#d97706" }}>{order.order_status}</strong>
          </div>
        </div>

        <div style={{ display: "grid", gap: "0.55rem" }}>
          <Button
            type="button"
            data-testid="refresh-status-btn"
            disabled={busy}
            onClick={onRefreshStatus}
            style={{ width: "100%", minHeight: "46px", background: "#7c3aed", color: "#ffffff", fontWeight: 700 }}
          >
            <RefreshCw size={16} />
            {busy ? "Refreshing..." : "Refresh Status"}
          </Button>
          <div className="grid-2" style={{ gap: "0.5rem" }}>
            <Button type="button" variant="outline" disabled={busy} onClick={onRetry} style={{ minHeight: "42px" }}>
              <ArrowLeft size={15} />
              Retry Payment
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={onGoToWallet} style={{ minHeight: "42px" }}>
              Go to Wallet
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (outcome === "cancelled") {
    return (
      <div data-testid="payment-result-cancelled" style={{ display: "grid", gap: "0.95rem" }}>
        <div style={{ padding: "1rem", borderRadius: "0.85rem", background: "#f1f5f9", border: "1px solid #cbd5e1", color: "#334155", display: "grid", gap: "0.35rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 800, fontSize: "1.04rem" }}>
            <Ban size={20} />
            Payment Cancelled
          </div>
          <div style={{ fontSize: "0.84rem" }}>
            {reason || "You cancelled this checkout before completion. Your wallet balance was not changed."}
          </div>
        </div>

        <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "0.8rem", padding: "0.85rem 1rem", fontSize: "0.82rem", display: "grid", gap: "0.38rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "#64748b" }}>Order Reference</span>
            <span className="mono">{order.order_id}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "#64748b" }}>Amount</span>
            <strong>{formatInr(order.amount_rupees)}</strong>
          </div>
        </div>

        <div className="grid-2" style={{ gap: "0.5rem" }}>
          <Button
            type="button"
            data-testid="retry-payment-btn"
            disabled={busy}
            onClick={onRetry}
            style={{ minHeight: "46px", background: "#7c3aed", color: "#ffffff", fontWeight: 700 }}
          >
            <ArrowLeft size={15} />
            {busy ? "Retrying..." : "Retry Payment"}
          </Button>
          <Button
            type="button"
            variant="outline"
            data-testid="return-wallet-cancelled-btn"
            onClick={onGoToWallet}
            style={{ minHeight: "46px" }}
          >
            Go to Wallet
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="payment-result-failed" style={{ display: "grid", gap: "0.95rem" }}>
      <div style={{ padding: "1rem", borderRadius: "0.85rem", background: "#fef2f2", border: "1px solid #fecaca", color: "#991b1b", display: "grid", gap: "0.35rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 800, fontSize: "1.04rem" }}>
          <AlertTriangle size={20} />
          Payment Failed
        </div>
        <div style={{ fontSize: "0.84rem" }}>
          {reason || "The payment could not be completed. No amount was added to your wallet."}
        </div>
      </div>

      <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "0.8rem", padding: "0.85rem 1rem", fontSize: "0.82rem", display: "grid", gap: "0.38rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span style={{ color: "#64748b" }}>Order Reference</span>
          <span className="mono">{order.order_id}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span style={{ color: "#64748b" }}>Amount</span>
          <strong>{formatInr(order.amount_rupees)}</strong>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span style={{ color: "#64748b" }}>Transaction Status</span>
          <strong style={{ color: "#dc2626" }}>{order.order_status}</strong>
        </div>
      </div>

      <div className="grid-2" style={{ gap: "0.5rem" }}>
        <Button
          type="button"
          data-testid="retry-payment-btn"
          disabled={busy}
          onClick={onRetry}
          style={{ minHeight: "46px", background: "#7c3aed", color: "#ffffff", fontWeight: 700 }}
        >
          <ArrowLeft size={15} />
          {busy ? "Retrying..." : "Retry Payment"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={onGoToWallet}
          style={{ minHeight: "46px" }}
        >
          Go to Wallet
        </Button>
      </div>
    </div>
  );
}
