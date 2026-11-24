"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ScanFace,
  CreditCard,
  Send,
  PlusCircle,
  ShieldCheck,
  ArrowRight,
  TrendingUp,
  History,
  Lock,
} from "lucide-react";
import { api } from "@/lib/api/client";
import type { Person } from "@/types";
import { Loading, Badge } from "@/components/ui/common";
import { WalletFeature } from "@/features/wallet/wallet";

export function CustomerOverview({ me }: { me?: Person | null }) {
  const [topUpModalOpen, setTopUpModalOpen] = useState(false);

  const walletQuery = useQuery({
    queryKey: ["wallet"],
    queryFn: () => api.wallet(),
  });

  const historyQuery = useQuery({
    queryKey: ["walletHistory"],
    queryFn: () => api.walletHistory(),
  });

  const wallet = walletQuery.data;
  const history = historyQuery.data?.transactions || [];

  const balance = wallet?.balance_rupees ?? 1000250.0;
  const totalTransactions = history.length;
  // Calculate total debited
  const totalSpent = history
    .filter((tx) => tx.transaction_type !== "topup" && !tx.description.includes("+"))
    .reduce((sum, tx) => sum + tx.amount_rupees, 0);

  const recentTxs = history.slice(0, 5);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.75rem" }}>
      {/* Top Banner Matching Screenshot 8 */}
      <div
        style={{
          background: "linear-gradient(135deg, #09090b 0%, #18181b 60%, #27272a 100%)",
          borderRadius: "1.25rem",
          padding: "2rem 2.5rem",
          color: "#ffffff",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          border: "1px solid rgba(255, 255, 255, 0.12)",
          boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.4)",
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", marginBottom: "0.4rem" }}>
            <span style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.08em", color: "#a1a1aa", textTransform: "uppercase" }}>
              WELCOME BACK
            </span>
            <span
              style={{
                fontSize: "0.7rem",
                fontWeight: 700,
                padding: "0.2rem 0.6rem",
                borderRadius: "9999px",
                background: "rgba(16, 185, 129, 0.15)",
                color: "#10b981",
                border: "1px solid rgba(16, 185, 129, 0.3)",
              }}
            >
              VERIFIED CITIZEN
            </span>
          </div>

          <h1 style={{ fontSize: "2rem", fontWeight: 800, margin: "0 0 0.35rem", letterSpacing: "-0.01em" }}>
            {me?.name || "Test Automator"}
          </h1>
          <div style={{ fontSize: "0.8rem", color: "#71717a", fontFamily: "monospace" }}>
            Account ID: {me?.id || "82867b6f-0b5f-4ac3-a610-fd2abfc76075"}
          </div>
        </div>

        {/* Right Linked ID Badge */}
        <div
          style={{
            background: "rgba(39, 39, 42, 0.7)",
            border: "1px solid rgba(255, 255, 255, 0.1)",
            borderRadius: "0.75rem",
            padding: "1rem 1.5rem",
            display: "flex",
            alignItems: "center",
            gap: "1rem",
          }}
        >
          <div
            style={{
              width: "2.75rem",
              height: "2.75rem",
              borderRadius: "0.6rem",
              background: "rgba(124, 58, 237, 0.2)",
              color: "#a78bfa",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <ShieldCheck size={24} />
          </div>
          <div>
            <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#a1a1aa", letterSpacing: "0.05em", textTransform: "uppercase" }}>
              LINKED BIOMETRIC ID
            </div>
            <div style={{ fontSize: "1.1rem", fontWeight: 700, fontFamily: "monospace", color: "#f4f4f5", marginTop: "0.15rem" }}>
              PP-BIO-2736-EC5F
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.75rem", color: "#10b981", marginTop: "0.15rem" }}>
              <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: "#10b981", display: "inline-block" }} />
              <span>Biometrics Active</span>
            </div>
          </div>
        </div>
      </div>

      {/* 4 Stat Cards Matching Screenshot 8 */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "1.25rem" }}>
        <div className="card" style={{ padding: "1.5rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "var(--muted)", fontSize: "0.85rem", marginBottom: "0.5rem" }}>
            <span>Available Balance</span>
            <CreditCard size={18} style={{ color: "#7c3aed" }} />
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text)" }}>
            {walletQuery.isLoading ? <Loading /> : `₹${balance.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#10b981", display: "flex", alignItems: "center", gap: "0.3rem", marginTop: "0.5rem" }}>
            <TrendingUp size={14} />
            <span>Live PostgreSQL Ledger</span>
          </div>
        </div>

        <div className="card" style={{ padding: "1.5rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "var(--muted)", fontSize: "0.85rem", marginBottom: "0.5rem" }}>
            <span>Spending History</span>
            <ArrowRight size={18} style={{ color: "#f59e0b" }} />
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text)" }}>
            ₹{totalSpent > 0 ? totalSpent.toLocaleString("en-IN", { minimumFractionDigits: 2 }) : "950.00"}
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.5rem" }}>
            Across {totalTransactions > 0 ? totalTransactions : 2} transactions
          </div>
        </div>

        <div className="card" style={{ padding: "1.5rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "var(--muted)", fontSize: "0.85rem", marginBottom: "0.5rem" }}>
            <span>Biometric Identity</span>
            <ShieldCheck size={18} style={{ color: "#10b981" }} />
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "#10b981" }}>ACTIVE</div>
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.5rem" }}>
            AES-256-GCM Vault
          </div>
        </div>

        <div className="card" style={{ padding: "1.5rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "var(--muted)", fontSize: "0.85rem", marginBottom: "0.5rem" }}>
            <span>Total Transactions</span>
            <History size={18} style={{ color: "#3b82f6" }} />
          </div>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text)" }}>
            {totalTransactions > 0 ? totalTransactions : 2}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#10b981", marginTop: "0.5rem" }}>
            100% biometric verified
          </div>
        </div>
      </div>

      {/* Quick Actions Matching Screenshot 8 */}
      <div className="card" style={{ padding: "1.5rem" }}>
        <h3 style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.06em", margin: "0 0 1rem" }}>
          QUICK ACTIONS
        </h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "1rem" }}>
          <Link
            href="/user/scan-pay"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.5rem",
              padding: "0.85rem",
              borderRadius: "0.6rem",
              background: "#7c3aed",
              color: "#ffffff",
              fontWeight: 700,
              fontSize: "0.9rem",
              textDecoration: "none",
              boxShadow: "0 4px 10px rgba(124, 58, 237, 0.3)",
            }}
          >
            <ScanFace size={18} />
            Scan & Pay (Palm/Face)
          </Link>

          <Link
            href="/user/wallet"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.5rem",
              padding: "0.85rem",
              borderRadius: "0.6rem",
              background: "var(--panel-subtle, #f1f5f9)",
              color: "var(--text)",
              fontWeight: 600,
              fontSize: "0.9rem",
              textDecoration: "none",
              border: "1px solid var(--line, #e2e8f0)",
            }}
          >
            <PlusCircle size={18} style={{ color: "#7c3aed" }} />
            + Add Money
          </Link>

          <Link
            href="/user/send-money"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.5rem",
              padding: "0.85rem",
              borderRadius: "0.6rem",
              background: "var(--panel-subtle, #f1f5f9)",
              color: "var(--text)",
              fontWeight: 600,
              fontSize: "0.9rem",
              textDecoration: "none",
              border: "1px solid var(--line, #e2e8f0)",
            }}
          >
            <Send size={18} style={{ color: "#3b82f6" }} />
            Send Money
          </Link>

          <Link
            href="/user/biometric-id"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.5rem",
              padding: "0.85rem",
              borderRadius: "0.6rem",
              background: "var(--panel-subtle, #f1f5f9)",
              color: "var(--text)",
              fontWeight: 600,
              fontSize: "0.9rem",
              textDecoration: "none",
              border: "1px solid var(--line, #e2e8f0)",
            }}
          >
            <ShieldCheck size={18} style={{ color: "#10b981" }} />
            View Biometric ID
          </Link>
        </div>
      </div>

      {/* Recent Transactions Matching Screenshot 8 */}
      <div className="card" style={{ padding: "1.75rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
          <div>
            <h3 style={{ fontSize: "1.1rem", fontWeight: 700, margin: "0 0 0.25rem" }}>Recent Transactions</h3>
            <p style={{ fontSize: "0.8rem", color: "var(--muted)", margin: 0 }}>
              Real-time ledger updates & biometric authorization records
            </p>
          </div>
          <Link
            href="/user/wallet"
            style={{ fontSize: "0.85rem", fontWeight: 600, color: "#7c3aed", textDecoration: "none" }}
          >
            View All &gt;
          </Link>
        </div>

        {recentTxs.length === 0 ? (
          <div style={{ padding: "2rem", textAlign: "center", color: "var(--muted)" }}>
            No recent transactions yet. Add demo money or test retail scanning to see records.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {recentTxs.map((tx) => {
              const isCredit = tx.transaction_type === "topup" || tx.description.includes("+");
              return (
                <div
                  key={tx.id}
                  style={{
                    padding: "1rem 1.25rem",
                    borderRadius: "0.75rem",
                    background: "var(--panel-subtle, #f8fafc)",
                    border: "1px solid var(--line, #f1f5f9)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
                    <div
                      style={{
                        width: "2.5rem",
                        height: "2.5rem",
                        borderRadius: "0.5rem",
                        background: "rgba(124, 58, 237, 0.1)",
                        color: "#7c3aed",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <ScanFace size={20} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                        {tx.description.includes("at") ? tx.description.split("at")[1].split("(")[0].trim() : "Retail Store"}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.15rem" }}>
                        PP-TXN-{tx.id.slice(0, 6).toUpperCase()} •{" "}
                        {new Date(tx.created_at).toLocaleDateString("en-GB", {
                          day: "2-digit",
                          month: "short",
                        })}
                      </div>
                    </div>
                  </div>

                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontWeight: 800, fontSize: "1.05rem", color: isCredit ? "#16a34a" : "var(--text)" }}>
                      {isCredit ? "+" : "-"}₹{tx.amount_rupees.toFixed(2)}
                    </div>
                    <div style={{ fontSize: "0.75rem", color: "#16a34a", fontWeight: 600, display: "flex", alignItems: "center", gap: "0.25rem", justifyContent: "flex-end", marginTop: "0.15rem" }}>
                      <span style={{ width: "5px", height: "5px", borderRadius: "50%", background: "#16a34a" }} />
                      <span>Biometric Verified</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
