"use client";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, RotateCcw, AlertCircle } from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Badge, Empty, Failure, Loading } from "@/components/ui/common";
import { Button } from "@/components/ui/button";
import {
  computeStoreMetrics,
  formatCustomerDisplayName,
  formatDateTimeIST,
  formatPaymentReference,
  isCompletedPayment,
  isRefundedPayment,
} from "./store-helpers";

export function MerchantSettlementsFeature({ refundMode = true }: { refundMode?: boolean }) {
  const queryClient = useQueryClient();
  const [selectedTxId, setSelectedTxId] = useState("");
  const [refundReason, setRefundReason] = useState("Customer requested return / refund");
  const [refundSuccess, setRefundSuccess] = useState<string | null>(null);
  const [refundError, setRefundError] = useState<string | null>(null);

  const txQuery = useQuery({
    queryKey: ["merchantTransactions"],
    queryFn: () => api.merchantTransactions(),
    staleTime: 15_000,
  });

  const refundMutation = useMutation({
    mutationFn: (data: { payment_id: string; reason: string }) =>
      api.refundPayment(data.payment_id, data.reason),
    onSuccess: (res) => {
      setRefundSuccess(
        `Successfully refunded ₹${Number(res.amount_rupees).toFixed(2)} (${res.payment_session_id}). Double-entry ledger reversed.`,
      );
      setRefundError(null);
      setSelectedTxId("");
      void queryClient.invalidateQueries({ queryKey: ["merchantTransactions"] });
      void queryClient.invalidateQueries({ queryKey: ["merchantAnalytics"] });
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["walletHistory"] });
    },
    onError: (err: unknown) => {
      setRefundError(
        err instanceof Error && err.message
          ? err.message
          : "Refund failed. Only eligible SUCCEEDED sessions can be refunded.",
      );
      setRefundSuccess(null);
    },
  });

  function handleRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTxId) return;
    refundMutation.mutate({ payment_id: selectedTxId, reason: refundReason });
  }

  const txs = txQuery.data || [];
  const metrics = useMemo(() => computeStoreMetrics(txs), [txs]);
  const refundableTxs = useMemo(() => txs.filter(isCompletedPayment), [txs]);
  const refundedTxs = useMemo(() => txs.filter(isRefundedPayment), [txs]);

  return (
    <div style={{ display: "grid", gap: "1.5rem" }}>
      <PageTitle
        tag="Store Management"
        title={refundMode ? "Customer Refunds & Reversals" : "Refunds & Reversals"}
        subtitle="Reverse confirmed (SUCCEEDED) biometric checkout payments back to the customer wallet via atomic double-entry ledger entries."
      />

      {/* Authentic Refund & Ledger Metrics */}
      <div className="grid-3" style={{ gap: "1.25rem" }}>
        <div className="fintech-card">
          <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", marginBottom: "0.4rem" }}>
            Eligible Succeeded Payments
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "#059669" }}>
            ₹{metrics.completedValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.35rem" }}>
            {refundableTxs.length} completed payment{refundableTxs.length === 1 ? "" : "s"} available to reverse
          </div>
        </div>

        <div className="fintech-card">
          <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", marginBottom: "0.4rem" }}>
            Refunded Volume
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text)" }}>
            ₹{metrics.refundedValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.35rem" }}>
            {refundedTxs.length} payment{refundedTxs.length === 1 ? "" : "s"} marked REFUNDED
          </div>
        </div>

        <div className="fintech-card">
          <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", marginBottom: "0.4rem" }}>
            Settlement Policy
          </div>
          <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--text)", marginTop: "0.25rem" }}>
            Instant Demo Wallet Reversal
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.35rem" }}>
            Requires sufficient store demo wallet balance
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
          Only confirmed SUCCEEDED payment sessions are eligible for ledger reversal. Pending or failed requests cannot be refunded.
        </p>

        {refundSuccess && (
          <div
            role="status"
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
            role="alert"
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

        {txQuery.isLoading ? (
          <Loading label="Loading refundable payments…" />
        ) : txQuery.isError ? (
          <Failure error={txQuery.error} retry={() => void txQuery.refetch()} />
        ) : refundableTxs.length === 0 ? (
          <Empty>No completed (SUCCEEDED) payments available to refund.</Empty>
        ) : (
          <form onSubmit={handleRefund} style={{ display: "grid", gap: "1.25rem", maxWidth: "600px" }}>
            <div>
              <label
                htmlFor="refund-session-select"
                style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text)", display: "block", marginBottom: "0.35rem" }}
              >
                Select Completed Payment Session
              </label>
              <select
                id="refund-session-select"
                value={selectedTxId}
                onChange={(e) => setSelectedTxId(e.target.value)}
                style={{
                  width: "100%",
                  padding: "0.65rem 0.8rem",
                  borderRadius: "0.5rem",
                  border: "1px solid var(--line)",
                  background: "var(--panel)",
                  color: "var(--text)",
                  fontSize: "0.88rem",
                }}
              >
                <option value="">-- Choose completed transaction to reverse --</option>
                {refundableTxs.map((t) => (
                  <option key={t.id} value={t.session_id || t.id}>
                    {formatPaymentReference(t)} — ₹{Number(t.amount_rupees).toFixed(2)} ({formatCustomerDisplayName(t.customer_name)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="refund-reason-input"
                style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text)", display: "block", marginBottom: "0.35rem" }}
              >
                Refund Reason
              </label>
              <input
                id="refund-reason-input"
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
        )}
      </div>

      {/* Refunded History */}
      {refundedTxs.length > 0 && (
        <div className="fintech-card" style={{ padding: "1.5rem" }}>
          <h2 style={{ fontSize: "1.02rem", fontWeight: 700, margin: "0 0 1rem", color: "var(--text)" }}>
            Processed Refunds ({refundedTxs.length})
          </h2>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Payment Reference</th>
                  <th>Customer</th>
                  <th>Amount</th>
                  <th>Date &amp; Time (IST)</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {refundedTxs.map((r) => (
                  <tr key={r.id}>
                    <td style={{ fontFamily: "monospace", fontWeight: 700 }}>{formatPaymentReference(r)}</td>
                    <td>{formatCustomerDisplayName(r.customer_name)}</td>
                    <td style={{ fontWeight: 700 }}>₹{Number(r.amount_rupees).toFixed(2)}</td>
                    <td style={{ color: "var(--muted)", fontSize: "0.84rem" }}>{formatDateTimeIST(r.created_at)}</td>
                    <td>
                      <Badge value={r.status || "REFUNDED"} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
