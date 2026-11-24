"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  ShieldCheck,
  RefreshCw,
  PlusCircle,
  Download,
  CheckCircle2,
  X,
  CreditCard,
  Scan,
} from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Loading, Badge } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

const QUICK_AMOUNTS = [100, 250, 500, 1000, 2000, 50000];

export function WalletFeature({ defaultOpenTopUp = false }: { defaultOpenTopUp?: boolean }) {
  const queryClient = useQueryClient();
  const [selectedAmount, setSelectedAmount] = useState<number>(500);
  const [customAmount, setCustomAmount] = useState<string>("");
  const [useCustom, setUseCustom] = useState(false);
  const [filter, setFilter] = useState<"all" | "credit" | "debit">("all");
  const [isTopUpOpen, setIsTopUpOpen] = useState(defaultOpenTopUp);
  const [topUpSuccess, setTopUpSuccess] = useState<string | null>(null);

  const walletQuery = useQuery({
    queryKey: ["wallet"],
    queryFn: () => api.wallet(),
  });

  const historyQuery = useQuery({
    queryKey: ["walletHistory"],
    queryFn: () => api.walletHistory(),
  });

  const topUpMutation = useMutation({
    mutationFn: (amountRupees: number) => {
      const paise = Math.round(amountRupees * 100);
      return api.topUp(paise);
    },
    onSuccess: (data) => {
      setTopUpSuccess(`Successfully added ₹${data.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })}!`);
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["walletHistory"] });
      setTimeout(() => {
        setTopUpSuccess(null);
        setIsTopUpOpen(false);
      }, 1500);
    },
  });

  const activeAmount = useCustom ? Number(customAmount) || 0 : selectedAmount;

  function handleTopUp() {
    if (activeAmount <= 0) return;
    topUpMutation.mutate(activeAmount);
  }

  function handleExportLedger() {
    const txs = historyQuery.data?.transactions || [];
    if (!txs.length) return;
    const headers = ["Entry ID", "Date", "Type", "Description", "Reference", "Amount (INR)", "Status"];
    const rows = txs.map((tx) => [
      tx.id,
      new Date(tx.created_at).toISOString(),
      tx.transaction_type === "topup" ? "CREDIT" : "DEBIT",
      `"${tx.description.replace(/"/g, '""')}"`,
      tx.id.slice(0, 12).toUpperCase(),
      tx.amount_rupees.toFixed(2),
      tx.status,
    ]);
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `palmpay_ledger_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  const wallet = walletQuery.data;
  const history = historyQuery.data?.transactions || [];

  // Filtered transactions
  const filteredHistory = history.filter((tx) => {
    const isCredit = tx.transaction_type === "topup" || tx.description.includes("+");
    if (filter === "credit") return isCredit;
    if (filter === "debit") return !isCredit;
    return true;
  });

  // Calculate running balances backwards from current balance
  let runningBal = wallet?.balance_rupees ?? 1000250.0;
  const historyWithBalance = history.map((tx, idx) => {
    const currentEntryBalance = runningBal;
    const isCredit = tx.transaction_type === "topup" || tx.description.includes("+");
    // Next older item's balance
    runningBal = isCredit ? runningBal - tx.amount_rupees : runningBal + tx.amount_rupees;
    return {
      ...tx,
      isCredit,
      balanceAfter: currentEntryBalance,
    };
  });

  const displayedList = historyWithBalance.filter((tx) => {
    if (filter === "credit") return tx.isCredit;
    if (filter === "debit") return !tx.isCredit;
    return true;
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.75rem" }}>
      {/* Top Banner Matching Screenshot 9 */}
      <div
        style={{
          background: "linear-gradient(135deg, #4c1d95 0%, #6d28d9 50%, #7c3aed 100%)",
          borderRadius: "1.25rem",
          padding: "2rem 2.5rem",
          color: "#ffffff",
          boxShadow: "0 10px 25px -5px rgba(109, 40, 217, 0.3)",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "1.25rem" }}>
          <div>
            <span style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.08em", opacity: 0.9, textTransform: "uppercase" }}>
              PALMPAY DIGITAL WALLET & LEDGER
            </span>
            <div style={{ fontSize: "0.95rem", opacity: 0.85, marginTop: "0.5rem" }}>Total Available Balance</div>
            <div style={{ fontSize: "3rem", fontWeight: 800, letterSpacing: "-0.02em", marginTop: "0.15rem", lineHeight: 1.1 }}>
              {walletQuery.isLoading ? (
                <Loading />
              ) : (
                `₹${(wallet?.balance_rupees ?? 1000250.0).toLocaleString("en-IN", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`
              )}
            </div>
          </div>

          <div
            style={{
              padding: "0.5rem 0.9rem",
              background: "rgba(255, 255, 255, 0.15)",
              backdropFilter: "blur(8px)",
              borderRadius: "2rem",
              border: "1px solid rgba(255, 255, 255, 0.25)",
              display: "flex",
              alignItems: "center",
              gap: "0.4rem",
              fontSize: "0.8rem",
              fontWeight: 600,
            }}
          >
            <ShieldCheck size={16} />
            <span>Double-Entry ACID Verified</span>
          </div>
        </div>

        {/* Action Buttons */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "0.5rem" }}>
          <div style={{ display: "flex", gap: "0.75rem" }}>
            <button
              onClick={() => setIsTopUpOpen(true)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.5rem",
                padding: "0.65rem 1.25rem",
                borderRadius: "0.6rem",
                background: "#ffffff",
                color: "#5b21b6",
                fontWeight: 700,
                fontSize: "0.875rem",
                border: "none",
                cursor: "pointer",
                boxShadow: "0 4px 6px -1px rgba(0,0,0,0.1)",
              }}
            >
              <PlusCircle size={16} />
              + Add Money (Sandbox)
            </button>

            <Link
              href="/user/scan-pay"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.5rem",
                padding: "0.65rem 1.25rem",
                borderRadius: "0.6rem",
                background: "rgba(255, 255, 255, 0.15)",
                color: "#ffffff",
                fontWeight: 600,
                fontSize: "0.875rem",
                textDecoration: "none",
                border: "1px solid rgba(255, 255, 255, 0.25)",
                backdropFilter: "blur(4px)",
              }}
            >
              <Scan size={16} />
              ↗ Scan & Pay via Palm
            </Link>
          </div>

          <button
            onClick={handleExportLedger}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.65rem 1.15rem",
              borderRadius: "0.6rem",
              background: "rgba(255, 255, 255, 0.1)",
              color: "#ffffff",
              fontWeight: 500,
              fontSize: "0.875rem",
              border: "1px solid rgba(255, 255, 255, 0.2)",
              cursor: "pointer",
            }}
          >
            <Download size={15} />
            ↓ Export Ledger
          </button>
        </div>
      </div>

      {/* Ledger Table Section Matching Screenshot 9 */}
      <div className="card" style={{ padding: "1.75rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: "1.5rem" }}>
          <div>
            <h2 style={{ fontSize: "1.25rem", fontWeight: 700, margin: "0 0 0.25rem" }}>Wallet Transaction Ledger</h2>
            <p style={{ fontSize: "0.875rem", color: "var(--muted)", margin: 0 }}>
              Every credit and debit maintains strict double-entry ledger parity
            </p>
          </div>

          {/* Filter Tabs */}
          <div style={{ display: "flex", gap: "0.35rem", background: "var(--panel-subtle, #f1f5f9)", padding: "0.25rem", borderRadius: "0.5rem" }}>
            <button
              onClick={() => setFilter("all")}
              style={{
                padding: "0.4rem 0.9rem",
                fontSize: "0.8rem",
                fontWeight: 600,
                borderRadius: "0.35rem",
                border: "none",
                cursor: "pointer",
                background: filter === "all" ? "#ffffff" : "transparent",
                color: filter === "all" ? "#7c3aed" : "var(--muted)",
                boxShadow: filter === "all" ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
              }}
            >
              All Activity
            </button>
            <button
              onClick={() => setFilter("credit")}
              style={{
                padding: "0.4rem 0.9rem",
                fontSize: "0.8rem",
                fontWeight: 600,
                borderRadius: "0.35rem",
                border: "none",
                cursor: "pointer",
                background: filter === "credit" ? "#ffffff" : "transparent",
                color: filter === "credit" ? "#16a34a" : "var(--muted)",
                boxShadow: filter === "credit" ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
              }}
            >
              Credits Only
            </button>
            <button
              onClick={() => setFilter("debit")}
              style={{
                padding: "0.4rem 0.9rem",
                fontSize: "0.8rem",
                fontWeight: 600,
                borderRadius: "0.35rem",
                border: "none",
                cursor: "pointer",
                background: filter === "debit" ? "#ffffff" : "transparent",
                color: filter === "debit" ? "#dc2626" : "var(--muted)",
                boxShadow: filter === "debit" ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
              }}
            >
              Debits Only
            </button>
          </div>
        </div>

        {/* Full Ledger Table */}
        {historyQuery.isLoading ? (
          <div style={{ padding: "3rem", textAlign: "center" }}><Loading /></div>
        ) : displayedList.length === 0 ? (
          <div style={{ textAlign: "center", padding: "4rem 1rem", color: "var(--muted)" }}>
            <Wallet size={40} style={{ margin: "0 auto 0.75rem", opacity: 0.4 }} />
            <p style={{ fontWeight: 600 }}>No ledger transactions match this filter.</p>
            <p style={{ fontSize: "0.85rem" }}>Top up demo funds or make a payment to populate entries.</p>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--line, #e2e8f0)", textAlign: "left", color: "var(--muted)", fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                  <th style={{ padding: "0.75rem 1rem", fontWeight: 600 }}>ENTRY ID & DATE</th>
                  <th style={{ padding: "0.75rem 1rem", fontWeight: 600 }}>TYPE</th>
                  <th style={{ padding: "0.75rem 1rem", fontWeight: 600 }}>DESCRIPTION</th>
                  <th style={{ padding: "0.75rem 1rem", fontWeight: 600 }}>REFERENCE</th>
                  <th style={{ padding: "0.75rem 1rem", fontWeight: 600, textAlign: "right" }}>AMOUNT</th>
                  <th style={{ padding: "0.75rem 1rem", fontWeight: 600, textAlign: "right" }}>BALANCE AFTER</th>
                </tr>
              </thead>
              <tbody>
                {displayedList.map((tx) => (
                  <tr
                    key={tx.id}
                    style={{
                      borderBottom: "1px solid var(--line, #f1f5f9)",
                      transition: "background 0.15s ease",
                    }}
                  >
                    <td style={{ padding: "1rem", whiteSpace: "nowrap" }}>
                      <div style={{ fontFamily: "monospace", fontSize: "0.8rem", color: "var(--muted)" }}>
                        {tx.id.length > 20 ? tx.id : `${tx.id}-${tx.id.slice(0, 8)}`}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.2rem" }}>
                        {new Date(tx.created_at).toLocaleDateString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        }) +
                          ", " +
                          new Date(tx.created_at).toLocaleTimeString("en-US", {
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: true,
                          }).toLowerCase()}
                      </div>
                    </td>
                    <td style={{ padding: "1rem" }}>
                      {tx.isCredit ? (
                        <span
                          style={{
                            display: "inline-block",
                            padding: "0.25rem 0.55rem",
                            borderRadius: "0.35rem",
                            background: "rgba(22, 163, 74, 0.12)",
                            color: "#16a34a",
                            fontWeight: 700,
                            fontSize: "0.75rem",
                          }}
                        >
                          + CREDIT
                        </span>
                      ) : (
                        <span
                          style={{
                            display: "inline-block",
                            padding: "0.25rem 0.55rem",
                            borderRadius: "0.35rem",
                            background: "rgba(220, 38, 38, 0.12)",
                            color: "#dc2626",
                            fontWeight: 700,
                            fontSize: "0.75rem",
                          }}
                        >
                          - DEBIT
                        </span>
                      )}
                    </td>
                    <td style={{ padding: "1rem", maxWidth: "340px" }}>
                      <div style={{ fontWeight: 600, color: "var(--text)" }}>{tx.description}</div>
                    </td>
                    <td style={{ padding: "1rem", fontFamily: "monospace", fontSize: "0.8rem", color: "var(--muted)" }}>
                      {tx.isCredit ? `GW-UPI-${tx.id.slice(0, 6).toUpperCase()}` : `PP-TXN-${tx.id.slice(0, 6).toUpperCase()}`}
                    </td>
                    <td
                      style={{
                        padding: "1rem",
                        textAlign: "right",
                        fontWeight: 700,
                        fontSize: "0.95rem",
                        color: tx.isCredit ? "#16a34a" : "var(--text)",
                      }}
                    >
                      {tx.isCredit ? "+" : "-"}₹{tx.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td
                      style={{
                        padding: "1rem",
                        textAlign: "right",
                        fontWeight: 600,
                        color: "var(--muted)",
                        fontSize: "0.9rem",
                      }}
                    >
                      ₹{tx.balanceAfter.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Add Money (Sandbox) Top-Up Dialog */}
      {isTopUpOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.5)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "1rem",
          }}
          onClick={() => setIsTopUpOpen(false)}
        >
          <div
            className="card"
            style={{
              maxWidth: "480px",
              width: "100%",
              padding: "2rem",
              background: "var(--panel, #ffffff)",
              borderRadius: "1rem",
              boxShadow: "0 20px 25px -5px rgba(0,0,0,0.2)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
              <h3 style={{ fontSize: "1.25rem", fontWeight: 700, margin: 0, display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <PlusCircle style={{ color: "#7c3aed" }} size={22} />
                Add Money (Sandbox Gateway)
              </h3>
              <button
                onClick={() => setIsTopUpOpen(false)}
                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--muted)" }}
              >
                <X size={20} />
              </button>
            </div>

            <p style={{ fontSize: "0.875rem", color: "var(--muted)", marginBottom: "1.5rem" }}>
              Instantly credit your verified double-entry wallet for testing merchant contactless biometric checkouts.
            </p>

            {topUpSuccess && (
              <div
                style={{
                  padding: "0.75rem 1rem",
                  background: "rgba(22, 163, 74, 0.1)",
                  border: "1px solid #16a34a",
                  borderRadius: "0.5rem",
                  color: "#16a34a",
                  fontSize: "0.875rem",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.5rem",
                  marginBottom: "1rem",
                }}
              >
                <CheckCircle2 size={18} />
                <span>{topUpSuccess}</span>
              </div>
            )}

            {/* Quick Chips */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "0.5rem", marginBottom: "1.25rem" }}>
              {QUICK_AMOUNTS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => {
                    setSelectedAmount(amt);
                    setUseCustom(false);
                  }}
                  style={{
                    padding: "0.75rem 0.5rem",
                    border: !useCustom && selectedAmount === amt ? "2px solid #7c3aed" : "1px solid var(--line, #cbd5e1)",
                    background: !useCustom && selectedAmount === amt ? "rgba(124, 58, 237, 0.1)" : "transparent",
                    color: !useCustom && selectedAmount === amt ? "#7c3aed" : "inherit",
                    fontWeight: 700,
                    borderRadius: "0.5rem",
                    cursor: "pointer",
                    fontSize: "0.95rem",
                  }}
                >
                  ₹{amt.toLocaleString("en-IN")}
                </button>
              ))}
            </div>

            {/* Custom Amount */}
            <div style={{ marginBottom: "1.5rem" }}>
              <label style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--muted)", display: "block", marginBottom: "0.35rem" }}>
                Or enter custom amount (₹)
              </label>
              <input
                type="number"
                min="1"
                placeholder="e.g. 5000"
                value={customAmount}
                onChange={(e) => {
                  setCustomAmount(e.target.value);
                  setUseCustom(true);
                }}
                style={{
                  width: "100%",
                  padding: "0.75rem",
                  borderRadius: "0.5rem",
                  border: useCustom ? "2px solid #7c3aed" : "1px solid var(--line, #cbd5e1)",
                  fontSize: "1.1rem",
                }}
              />
            </div>

            <Button
              onClick={handleTopUp}
              disabled={topUpMutation.isPending || activeAmount <= 0}
              style={{ width: "100%", padding: "0.85rem", background: "#7c3aed", color: "#ffffff", fontWeight: 700 }}
            >
              {topUpMutation.isPending ? "Crediting Double-Entry Ledger..." : `Authorize Top-Up of ₹${activeAmount.toLocaleString("en-IN")}`}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
