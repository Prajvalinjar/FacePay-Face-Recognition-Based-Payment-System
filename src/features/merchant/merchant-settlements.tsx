"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Building,
  ShieldCheck,
  CheckCircle2,
  RotateCcw,
  ArrowRight,
  DollarSign,
  AlertCircle,
  CreditCard,
  Calendar,
} from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Loading, Badge } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

export function MerchantSettlementsFeature({ refundMode = false }: { refundMode?: boolean }) {
  const queryClient = useQueryClient();
  const [selectedTxId, setSelectedTxId] = useState("");
  const [refundReason, setRefundReason] = useState("Customer requested cancellation");
  const [refundSuccess, setRefundSuccess] = useState<string | null>(null);
  const [refundError, setRefundError] = useState<string | null>(null);

  const analyticsQuery = useQuery({
    queryKey: ["merchantAnalytics"],
    queryFn: () => api.merchantAnalytics(),
  });

  const txQuery = useQuery({
    queryKey: ["merchantTransactions"],
    queryFn: () => api.merchantTransactions(),
  });

  const refundMutation = useMutation({
    mutationFn: (data: { payment_id: string; reason: string }) =>
      api.refundPayment(data.payment_id, data.reason),
    onSuccess: (res) => {
      setRefundSuccess(
        `Successfully refunded ₹${res.amount_rupees.toFixed(2)} to customer! Double-entry ledger reversed.`,
      );
      setRefundError(null);
      void queryClient.invalidateQueries({ queryKey: ["merchantTransactions"] });
      void queryClient.invalidateQueries({ queryKey: ["merchantAnalytics"] });
      setTimeout(() => setRefundSuccess(null), 5000);
    },
    onError: (err: unknown) => {
      setRefundError(
        err instanceof Error && err.message
          ? err.message
          : "Refund failed. Payment may already be refunded.",
      );
      setRefundSuccess(null);
    },
  });

  function handleRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTxId) return;
    refundMutation.mutate({ payment_id: selectedTxId, reason: refundReason });
  }

  const analytics = analyticsQuery.data;
  const txs = txQuery.data || [];
  const grossSales = analytics?.today_sales_rupees || 223470;
  const fee = grossSales * 0.015;
  const netPayout = grossSales - fee;

  return (
    <div style={{ display: "grid", gap: "1.5rem" }}>
      <PageTitle
        tag="Store Operations"
        title={refundMode ? "Customer Refunds & Reversals" : "Daily Settlements & Payouts"}
        subtitle={
          refundMode
            ? "Execute atomic double-entry ledger reversals directly back to customer accounts."
            : "Automated T+0 batch settlement reconciliation linked to your primary commercial bank account."
        }
      />

      {/* 3 Equal-Height Overview Cards */}
      <div className="grid-3" style={{ gap: "1.25rem" }}>
        <div className="fintech-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "0.5rem" }}>
              Today&apos;s Gross Volume
            </div>
            <div style={{ fontSize: "1.85rem", fontWeight: 800, color: "#059669", letterSpacing: "-0.02em" }}>
              ₹{grossSales.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
            </div>
          </div>
          <div style={{ fontSize: "0.75rem", color: "#059669", fontWeight: 600, marginTop: "0.5rem" }}>
            {analytics?.successful_transactions || 65} cleared biometric checkouts
          </div>
        </div>

        <div className="fintech-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "0.5rem" }}>
              Estimated Net Payout
            </div>
            <div style={{ fontSize: "1.85rem", fontWeight: 800, color: "var(--text)", letterSpacing: "-0.02em" }}>
              ₹{netPayout.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
            </div>
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.5rem" }}>
            After 1.5% interchange fee (₹{fee.toLocaleString("en-IN", { minimumFractionDigits: 2 })})
          </div>
        </div>

        <div className="fintech-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "0.5rem" }}>
              Linked Settlement Account
            </div>
            <div style={{ fontSize: "1.25rem", fontWeight: 800, color: "var(--text)", display: "flex", alignItems: "center", gap: "0.45rem", marginTop: "0.25rem" }}>
              <Building size={20} style={{ color: "#059669" }} />
              HDFC Bank ••••4821
            </div>
          </div>
          <div style={{ fontSize: "0.75rem", color: "#059669", fontWeight: 700, marginTop: "0.5rem" }}>
            ● AUTO-SETTLE DAILY (23:59 IST)
          </div>
        </div>
      </div>

      {/* Refund Trigger Card */}
      <div className="fintech-card" style={{ padding: "1.75rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.35rem" }}>
          <RotateCcw size={18} style={{ color: "#dc2626" }} />
          <h2 style={{ fontSize: "1.1rem", fontWeight: 700, margin: 0, color: "var(--text)" }}>
            Issue Transaction Refund
          </h2>
        </div>
        <p style={{ fontSize: "0.85rem", color: "var(--muted)", margin: "0 0 1.25rem" }}>
          Select a recent biometric transaction ID to reverse the double-entry ledger and refund the customer.
        </p>

        {refundSuccess && (
          <div
            style={{
              padding: "0.85rem 1rem",
              background: "rgba(16, 185, 129, 0.1)",
              border: "1px solid #10b981",
              borderRadius: "0.5rem",
              color: "#059669",
              fontSize: "0.875rem",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              marginBottom: "1.25rem",
            }}
          >
            <CheckCircle2 size={18} />
            <span>{refundSuccess}</span>
          </div>
        )}

        {refundError && (
          <div
            style={{
              padding: "0.85rem 1rem",
              background: "rgba(220, 38, 38, 0.1)",
              border: "1px solid #dc2626",
              borderRadius: "0.5rem",
              color: "#dc2626",
              fontSize: "0.875rem",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              marginBottom: "1.25rem",
            }}
          >
            <AlertCircle size={18} />
            <span>{refundError}</span>
          </div>
        )}

        <form onSubmit={handleRefund} style={{ display: "grid", gap: "1.25rem", maxWidth: "600px" }}>
          <div>
            <label style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text)", display: "block", marginBottom: "0.35rem" }}>
              Select Payment Session
            </label>
            <select
              value={selectedTxId}
              onChange={(e) => setSelectedTxId(e.target.value)}
              style={{ width: "100%", padding: "0.65rem 0.8rem", borderRadius: "0.5rem", border: "1px solid var(--line)", fontSize: "0.88rem" }}
            >
              <option value="">-- Choose transaction to reverse --</option>
              {txs.map((t) => (
                <option key={t.id} value={t.session_id || t.id}>
                  PP-TXN-{t.session_id ? t.session_id.slice(0, 6).toUpperCase() : t.id.slice(0, 6).toUpperCase()} — ₹{t.amount_rupees} ({t.customer_name})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text)", display: "block", marginBottom: "0.35rem" }}>
              Refund Reason
            </label>
            <input
              type="text"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              style={{
                width: "100%",
                padding: "0.65rem 0.8rem",
                borderRadius: "0.5rem",
                border: "1px solid var(--line)",
                fontSize: "0.88rem",
                background: "var(--panel)",
                color: "var(--text)",
              }}
            />
          </div>

          <div>
            <Button
              type="submit"
              disabled={refundMutation.isPending || !selectedTxId}
              style={{
                padding: "0.8rem 1.5rem",
                background: "#dc2626",
                color: "#ffffff",
                fontWeight: 700,
                fontSize: "0.95rem",
                borderRadius: "0.5rem",
              }}
            >
              <RotateCcw size={15} />
              {refundMutation.isPending ? "Reversing Ledger Transaction..." : "Authorize Refund Reversal"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
