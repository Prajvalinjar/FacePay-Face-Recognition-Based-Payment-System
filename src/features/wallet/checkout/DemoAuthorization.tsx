"use client";
import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Lock,
  ShieldCheck,
} from "lucide-react";
import type { CashfreeOrderStatusItem, DemoPaymentAttempt } from "@/types";
import { Button } from "@/components/ui/button";
import { formatCompactInr, formatInr } from "./PaymentSummary";

export function DemoAuthorization({
  order,
  attempt,
  onAuthorize,
  onSimulateFailure,
  onSimulateTimeout,
  onCancel,
  onBack,
  busy,
}: {
  order: CashfreeOrderStatusItem;
  attempt: DemoPaymentAttempt | null;
  onAuthorize: () => void;
  onSimulateFailure: () => void;
  onSimulateTimeout: () => void;
  onCancel: () => void;
  onBack: () => void;
  busy?: boolean;
}) {
  const [showDevControls, setShowDevControls] = useState(false);

  const methodTitle =
    order.payment_method === "demo_card"
      ? "Debit / Credit Card"
      : order.payment_method === "demo_netbanking"
        ? "Net Banking"
        : order.payment_method === "demo_wallet"
          ? "Wallet"
          : "UPI";

  const selectedRail = attempt?.instrument_label || order.dummy_instrument;

  return (
    <div data-testid="demo-authorization-screen" style={{ display: "grid", gap: "0.95rem" }}>
      <div>
        <h3 style={{ fontSize: "1.15rem", fontWeight: 800, color: "#0f172a", margin: "0 0 0.2rem" }}>
          Confirm Payment
        </h3>
        <p style={{ fontSize: "0.8rem", color: "#64748b", margin: 0 }}>
          Payment Authorization · Review details below before completing top-up.
        </p>
      </div>

      <div
        style={{
          background: "#f8fafc",
          border: "1px solid #e2e8f0",
          borderRadius: "0.85rem",
          padding: "1rem 1.05rem",
          display: "grid",
          gap: "0.52rem",
          fontSize: "0.84rem",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
          <span style={{ color: "#64748b" }}>Payee</span>
          <strong style={{ color: "#0f172a" }}>FacePay Wallet</strong>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", alignItems: "baseline" }}>
          <span style={{ color: "#64748b" }}>Amount</span>
          <strong style={{ color: "#4c1d95", fontSize: "1.06rem", fontWeight: 800 }}>
            {formatInr(order.amount_rupees)}
          </strong>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
          <span style={{ color: "#64748b" }}>Method</span>
          <strong style={{ color: "#0f172a" }}>
            {methodTitle}
            {selectedRail && !selectedRail.toLowerCase().startsWith(methodTitle.toLowerCase())
              ? ` · ${selectedRail}`
              : ""}
          </strong>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
          <span style={{ color: "#64748b" }}>Payment Reference</span>
          <span className="mono" style={{ fontWeight: 600, color: "#334155" }}>
            {order.order_id}
          </span>
        </div>
      </div>

      {/* Concise statement near final confirmation */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.45rem",
          fontSize: "0.75rem",
          color: "#475569",
          padding: "0.2rem 0.1rem",
        }}
      >
        <Lock size={13} style={{ color: "#7c3aed", flexShrink: 0 }} />
        <span>This confirmation uses simulated wallet funds. No PIN, OTP, or bank login is required.</span>
      </div>

      {/* Primary Purple Authorization Action */}
      <Button
        type="button"
        data-testid="authorize-demo-payment-btn"
        disabled={busy}
        onClick={onAuthorize}
        style={{
          width: "100%",
          minHeight: "48px",
          background: "#7c3aed",
          color: "#ffffff",
          fontWeight: 700,
          fontSize: "0.95rem",
          boxShadow: "0 6px 16px -4px rgba(124, 58, 237, 0.35)",
        }}
      >
        <ShieldCheck size={17} />
        {busy ? "Confirming..." : `Confirm ${formatCompactInr(order.amount_rupees)} Top-Up`}
      </Button>

      <Button
        type="button"
        variant="outline"
        disabled={busy}
        onClick={onBack}
        style={{ width: "100%", minHeight: "42px" }}
      >
        <ArrowLeft size={15} />
        Change Method
      </Button>

      {/* Collapsible Developer Test Scenarios below primary checkout content */}
      <div
        data-testid="developer-test-scenarios"
        style={{
          marginTop: "0.25rem",
          borderRadius: "0.75rem",
          border: "1px solid #e2e8f0",
          background: "#f8fafc",
          overflow: "hidden",
        }}
      >
        <button
          type="button"
          data-testid="dev-scenarios-toggle"
          aria-expanded={showDevControls}
          onClick={() => setShowDevControls((v) => !v)}
          style={{
            width: "100%",
            minHeight: "40px",
            padding: "0.55rem 0.85rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: "0.76rem",
            fontWeight: 700,
            color: "#475569",
          }}
        >
          <span>Developer Test Scenarios</span>
          {showDevControls ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>

        {showDevControls && (
          <div
            style={{
              padding: "0.75rem 0.85rem 0.85rem",
              borderTop: "1px solid #e2e8f0",
              display: "grid",
              gap: "0.5rem",
              background: "#ffffff",
            }}
          >
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={onAuthorize}
              style={{ width: "100%", minHeight: "38px", justifyContent: "flex-start", fontSize: "0.8rem", fontWeight: 600 }}
            >
              <CheckCircle2 size={14} style={{ color: "#16a34a" }} />
              Confirm Simulated Payment
            </Button>

            <div className="grid-2" style={{ gap: "0.45rem" }}>
              <Button
                type="button"
                variant="outline"
                data-testid="simulate-failure-btn"
                disabled={busy}
                onClick={onSimulateFailure}
                style={{ minHeight: "38px", borderColor: "#fecaca", color: "#dc2626", fontWeight: 600, fontSize: "0.78rem" }}
              >
                <AlertTriangle size={14} />
                Failure
              </Button>
              <Button
                type="button"
                variant="outline"
                data-testid="simulate-timeout-btn"
                disabled={busy}
                onClick={onSimulateTimeout}
                style={{ minHeight: "38px", borderColor: "#fde68a", color: "#b45309", fontWeight: 600, fontSize: "0.78rem" }}
              >
                <Clock size={14} />
                Timeout
              </Button>
            </div>

            <Button
              type="button"
              variant="outline"
              data-testid="cancel-payment-btn"
              disabled={busy}
              onClick={onCancel}
              style={{ width: "100%", minHeight: "38px", color: "#475569", fontSize: "0.78rem", fontWeight: 600 }}
            >
              <Ban size={14} />
              Cancellation
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
