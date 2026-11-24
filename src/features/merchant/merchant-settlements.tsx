"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Building, ShieldCheck, CheckCircle2, RotateCcw, ArrowRight, DollarSign, AlertCircle } from "lucide-react";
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
    mutationFn: (data: { payment_id: string; reason: string }) => api.refundPayment(data.payment_id, data.reason),
    onSuccess: (res) => {
      setRefundSuccess(`Successfully refunded ₹${res.amount_rupees.toFixed(2)} to customer! Double-entry reversed.`);
      setRefundError(null);
      void queryClient.invalidateQueries({ queryKey: ["merchantTransactions"] });
      void queryClient.invalidateQueries({ queryKey: ["merchantAnalytics"] });
      setTimeout(() => setRefundSuccess(null), 5000);
    },
    onError: (err: any) => {
      setRefundError(err?.message || "Refund failed. Payment may already be refunded.");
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
    <div style={{ display: "flex", flexDirection: "column", gap: "1.75rem" }}>
      <PageTitle
        tag="Store Operations"
        title={refundMode ? "Customer Refunds & Reversals" : "Daily Settlements & Payouts"}
        subtitle={refundMode ? "Execute atomic double-entry ledger reversals directly back to customer accounts." : "Automated T+0 batch settlement reconciliation linked to your primary commercial bank account."}
      />

      {/* Overview Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "1.25rem" }}>
        <div className="card" style={{ padding: "1.5rem" }}>
          <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginBottom: "0.35rem" }}>Today's Gross Sales</div>
          <div style={{ fontSize: "1.85rem", fontWeight: 800, color: "#059669" }}>
            ₹{grossSales.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#059669", marginTop: "0.35rem" }}>
            {analytics?.successful_transactions || 65} cleared biometric checkouts
          </div>
        </div>

        <div className="card" style={{ padding: "1.5rem" }}>
          <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginBottom: "0.35rem" }}>Estimated Net Payout</div>
          <div style={{ fontSize: "1.85rem", fontWeight: 800, color: "var(--text)" }}>
            ₹{netPayout.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.35rem" }}>
            After 1.5% interchange fee (₹{fee.toLocaleString("en-IN", { minimumFractionDigits: 2 })})
          </div>
        </div>

        <div className="card" style={{ padding: "1.5rem" }}>
          <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginBottom: "0.35rem" }}>Linked Settlement Account</div>
          <div style={{ fontSize: "1.25rem", fontWeight: 700, marginTop: "0.25rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
            <Building size={18} style={{ color: "#059669" }} />
            HDFC Bank ••••4821
          </div>
          <div style={{ fontSize: "0.75rem", color: "#059669", fontWeight: 600, marginTop: "0.5rem" }}>
            ● AUTO-SETTLE DAILY (23:59 IST)
          </div>
        </div>
      </div>

      {/* Refund Trigger Card */}
      <div className="card" style={{ padding: "1.75rem" }}>
        <h2 style={{ fontSize: "1.1rem", fontWeight: 700, margin: "0 0 0.5rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <RotateCcw size={18} style={{ color: "#dc2626" }} />
          Issue Transaction Refund
        </h2>
        <p style={{ fontSize: "0.85rem", color: "var(--muted)", margin: "0 0 1.25rem" }}>
          Select a recent biometric transaction ID to reverse the double-entry ledger and refund the customer.
        </p>

        {refundSuccess && (
          <div style={{ padding: "0.75rem 1rem", background: "rgba(22, 163, 74, 0.1)", border: "1px solid #16a34a", borderRadius: "0.5rem", color: "#16a34a", fontSize: "0.875rem", display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem" }}>
            <CheckCircle2 size={18} />
            <span>{refundSuccess}</span>
          </div>
        )}

        {refundError && (
          <div style={{ padding: "0.75rem 1rem", background: "rgba(220, 38, 38, 0.1)", border: "1px solid #dc2626", borderRadius: "0.5rem", color: "#dc2626", fontSize: "0.875rem", display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem" }}>
            <AlertCircle size={18} />
            <span>{refundError}</span>
          </div>
        )}

        <form onSubmit={handleRefund} style={{ display: "grid", gridTemplateColumns: "1.5fr 2fr 1fr", gap: "1rem", alignItems: "flex-end" }}>
          <div>
            <label style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--muted)", display: "block", marginBottom: "0.35rem" }}>
              Select Payment Session
            </label>
            <select
              value={selectedTxId}
              onChange={(e) => setSelectedTxId(e.target.value)}
              style={{ width: "100%", padding: "0.6rem 0.75rem", borderRadius: "0.5rem", border: "1px solid var(--line)", fontSize: "0.9rem" }}
            >
              <option value="">-- Choose transaction --</option>
              {txs.map((t: any) => (
                <option key={t.id} value={t.session_id || t.id}>
                  PP-TXN-{t.session_id ? t.session_id.slice(0, 6).toUpperCase() : t.id.slice(0, 6).toUpperCase()} - ₹{t.amount_rupees} ({t.customer_name})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--muted)", display: "block", marginBottom: "0.35rem" }}>
              Refund Reason
            </label>
            <input
              type="text"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              style={{ width: "100%", padding: "0.6rem 0.75rem", borderRadius: "0.5rem", border: "1px solid var(--line)", fontSize: "0.9rem" }}
            />
          </div>

          <Button
            type="submit"
            disabled={!selectedTxId || refundMutation.isPending}
            style={{ padding: "0.65rem 1rem", background: "#dc2626", color: "#fff", fontWeight: 700 }}
          >
            {refundMutation.isPending ? "Reversing Ledger..." : "Process Refund"}
          </Button>
        </form>
      </div>
    </div>
  );
}
