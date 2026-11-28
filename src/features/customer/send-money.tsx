"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, AlertCircle, ArrowRight, ShieldCheck, Wallet, Send } from "lucide-react";
import { api } from "@/lib/api/client";
import type { Person } from "@/types";
import { PageTitle, Loading, Failure } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

const PRESET_AMOUNTS = [100, 500, 1000, 2000, 5000];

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
      setSuccess(`Successfully transferred ₹${data.amount_rupees.toFixed(2)} to ${recipient}!`);
      setErrorMsg(null);
      setAmountRupees("");
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["walletHistory"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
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
        tag="Customer Workspace"
        title="Send Money"
        subtitle="Transfer funds to any registered FacePay account with instant double-entry ledger settlement."
      />

      <div style={{ maxWidth: "680px", margin: "0 auto", display: "grid", gap: "1.5rem" }}>
        {/* Available Balance Header Card */}
        <div
          className="fintech-card"
          style={{
            background: "linear-gradient(135deg, #0b1120 0%, #1e1b4b 60%, #312e81 100%)",
            color: "#ffffff",
            padding: "1.5rem 1.75rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "1rem",
            border: "1px solid rgba(255, 255, 255, 0.1)",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", color: "#c4b5fd", fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.06em", fontWeight: 700 }}>
              <Wallet size={14} />
              <span>Available Wallet Balance</span>
            </div>
            <div style={{ fontSize: "clamp(1.75rem, 4vw, 2.35rem)", fontWeight: 800, marginTop: "0.35rem", letterSpacing: "-0.02em" }}>
              {walletQuery.isLoading ? (
                <Loading label="Loading balance…" />
              ) : walletQuery.isError ? (
                <span style={{ fontSize: "1rem" }}>Error loading balance</span>
              ) : (
                `₹${wallet!.balance_rupees.toLocaleString("en-IN", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`
              )}
            </div>
          </div>

          <div
            style={{
              padding: "0.4rem 0.85rem",
              borderRadius: "9999px",
              background: "rgba(124, 58, 237, 0.25)",
              border: "1px solid rgba(124, 58, 237, 0.4)",
              color: "#c4b5fd",
              fontSize: "0.75rem",
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: "0.35rem",
            }}
          >
            <ShieldCheck size={14} />
            <span>P2P Double-Entry Settlement</span>
          </div>
        </div>

        {/* Transfer Form Card */}
        <div className="fintech-card" style={{ padding: "1.75rem" }}>
          {success && (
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
              <span>{success}</span>
            </div>
          )}

          {errorMsg && (
            <div
              style={{
                padding: "0.85rem 1rem",
                background: "rgba(239, 68, 68, 0.1)",
                border: "1px solid #ef4444",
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
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSend} style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
            <div>
              <label style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text)", display: "block", marginBottom: "0.4rem" }}>
                Recipient FacePay Email
              </label>
              <input
                type="email"
                required
                placeholder="e.g. shreyash@facepay.local or customer@email.com"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                style={{
                  width: "100%",
                  padding: "0.75rem 0.9rem",
                  borderRadius: "0.5rem",
                  border: "1px solid var(--line)",
                  fontSize: "0.95rem",
                  background: "var(--panel)",
                  color: "var(--text)",
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text)", display: "block", marginBottom: "0.4rem" }}>
                Amount to Send (₹)
              </label>
              <input
                type="number"
                min="1"
                step="any"
                required
                placeholder="0.00"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                style={{
                  width: "100%",
                  padding: "0.8rem 1rem",
                  borderRadius: "0.5rem",
                  border: "1px solid var(--line)",
                  fontSize: "1.4rem",
                  fontWeight: 800,
                  background: "var(--panel)",
                  color: "var(--text)",
                }}
              />

              {/* Quick Amount Chips */}
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.6rem" }}>
                {PRESET_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setAmountRupees(amt.toString())}
                    style={{
                      padding: "0.35rem 0.75rem",
                      borderRadius: "0.4rem",
                      border: Number(amountRupees) === amt ? "1px solid #7c3aed" : "1px solid var(--line)",
                      background: Number(amountRupees) === amt ? "rgba(124, 58, 237, 0.1)" : "var(--hover)",
                      color: Number(amountRupees) === amt ? "#7c3aed" : "var(--muted)",
                      fontSize: "0.82rem",
                      fontWeight: 600,
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                  >
                    +₹{amt.toLocaleString("en-IN")}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text)", display: "block", marginBottom: "0.4rem" }}>
                Payment Purpose / Note
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                style={{
                  width: "100%",
                  padding: "0.75rem 0.9rem",
                  borderRadius: "0.5rem",
                  border: "1px solid var(--line)",
                  fontSize: "0.9rem",
                  background: "var(--panel)",
                  color: "var(--text)",
                }}
              />
            </div>

            <Button
              type="submit"
              disabled={transferMutation.isPending || walletQuery.isError || !recipient || Number(amountRupees) <= 0}
              style={{
                width: "100%",
                padding: "0.9rem",
                fontSize: "1rem",
                fontWeight: 700,
                background: "#7c3aed",
                color: "#fff",
                borderRadius: "0.5rem",
                marginTop: "0.5rem",
              }}
            >
              <Send size={16} />
              {transferMutation.isPending
                ? "Processing Ledger Transfer..."
                : `Transfer ₹${Number(amountRupees || 0).toFixed(2)} →`}
            </Button>
          </form>
        </div>
      </div>
    </>
  );
}
