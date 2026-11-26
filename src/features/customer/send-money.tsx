"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { api } from "@/lib/api/client";
import type { Person } from "@/types";
import { PageTitle, Loading, Failure } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

export function SendMoneyFeature({ me }: { me?: Person | null }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [recipient, setRecipient] = useState("");
  const [amountRupees, setAmountRupees] = useState("");
  const [note, setNote] = useState("Split bill / Demo payment");
  const [success, setSuccess] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const walletQuery = useQuery({
    queryKey: ["wallet", me?.id],
    queryFn: () => api.wallet(),
    refetchInterval: 10000,
    staleTime: 0,
  });

  const transferMutation = useMutation({
    mutationFn: (data: { recipient_email: string; amount_paise: number; note: string }) =>
      api.transfer(data.recipient_email, data.amount_paise, data.note),
    onSuccess: (data) => {
      setSuccess(`Successfully sent ₹${data.amount_rupees.toFixed(2)} to ${recipient}!`);
      setErrorMsg(null);
      setAmountRupees("");
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["walletHistory"] });
      router.refresh();
      setTimeout(() => setSuccess(null), 5000);
    },
    onError: (err: unknown) => {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : "Failed to transfer money. Check recipient email and balance.",
      );
      setSuccess(null);
    },
  });

  function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const val = Number(amountRupees);
    if (val <= 0) return;
    const paise = Math.round(val * 100);
    transferMutation.mutate({
      recipient_email: recipient,
      amount_paise: paise,
      note,
    });
  }

  const wallet = walletQuery.data;

  return (
    <>
      <PageTitle
        tag="Customer workspace"
        title="Send Money"
        subtitle="Transfer simulated demo funds to another registered FacePay wallet with atomic double-entry ledger settlement."
      />

      <div style={{ maxWidth: "600px", margin: "0 auto" }}>
        <div className="card" style={{ padding: "1.75rem", borderRadius: "1rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1.5rem", paddingBottom: "1rem", borderBottom: "1px solid var(--line)" }}>
            <div>
              <span style={{ fontSize: "0.75rem", color: "var(--muted)", textTransform: "uppercase" }}>Available Wallet Balance</span>
              {walletQuery.isLoading ? (
                <Loading label="Loading balance…" />
              ) : walletQuery.isError ? (
                <Failure error={walletQuery.error} retry={() => walletQuery.refetch()} />
              ) : (
                <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#7c3aed" }}>
                  ₹{wallet!.balance_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              )}
            </div>
            <div style={{ padding: "0.4rem 0.8rem", background: "rgba(124, 58, 237, 0.1)", borderRadius: "9999px", color: "#7c3aed", fontSize: "0.75rem", fontWeight: 600 }}>
              P2P Ledger Transfer
            </div>
          </div>

          {success && (
            <div style={{ padding: "0.85rem 1rem", background: "rgba(16, 185, 129, 0.1)", border: "1px solid #10b981", borderRadius: "0.5rem", color: "#059669", fontSize: "0.875rem", display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1.25rem" }}>
              <CheckCircle2 size={18} />
              <span>{success}</span>
            </div>
          )}

          {errorMsg && (
            <div style={{ padding: "0.85rem 1rem", background: "rgba(239, 68, 68, 0.1)", border: "1px solid #ef4444", borderRadius: "0.5rem", color: "#dc2626", fontSize: "0.875rem", display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1.25rem" }}>
              <AlertCircle size={18} />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSend} style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
            <div>
              <label style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--muted)", display: "block", marginBottom: "0.35rem" }}>
                Recipient User Email
              </label>
              <input
                type="email"
                required
                placeholder="e.g. user@facepay.local"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                style={{
                  width: "100%",
                  padding: "0.75rem",
                  borderRadius: "0.5rem",
                  border: "1px solid var(--line)",
                  fontSize: "0.95rem",
                  background: "var(--panel)",
                  color: "var(--text)",
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--muted)", display: "block", marginBottom: "0.35rem" }}>
                Amount to Send (₹)
              </label>
              <input
                type="number"
                min="1"
                step="any"
                required
                placeholder="e.g. 500"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                style={{
                  width: "100%",
                  padding: "0.75rem",
                  borderRadius: "0.5rem",
                  border: "1px solid var(--line)",
                  fontSize: "1.1rem",
                  fontWeight: 600,
                  background: "var(--panel)",
                  color: "var(--text)",
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--muted)", display: "block", marginBottom: "0.35rem" }}>
                Description or Note
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                style={{
                  width: "100%",
                  padding: "0.75rem",
                  borderRadius: "0.5rem",
                  border: "1px solid var(--line)",
                  fontSize: "0.95rem",
                  background: "var(--panel)",
                  color: "var(--text)",
                }}
              />
            </div>

            <Button
              type="submit"
              disabled={transferMutation.isPending || walletQuery.isError || !recipient || Number(amountRupees) <= 0}
              style={{
                padding: "0.85rem",
                fontSize: "1rem",
                fontWeight: 600,
                background: "#7c3aed",
                color: "#fff",
                borderRadius: "0.5rem",
              }}
            >
              {transferMutation.isPending ? "Processing Ledger Transfer..." : `Send ₹${Number(amountRupees || 0).toFixed(2)} →`}
            </Button>
          </form>
        </div>
      </div>
    </>
  );
}
