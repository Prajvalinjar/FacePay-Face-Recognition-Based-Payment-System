"use client";

import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Clock,
  Download,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  ScanFace,
  Send,
  ShieldCheck,
  TrendingUp,
  Wallet as WalletIcon,
} from "lucide-react";
import type { CashfreeOrderStatusItem, Transaction, Wallet } from "@/types";
import { Failure, Loading } from "@/components/ui/common";
import { Button } from "@/components/ui/button";
import { formatDateTimeIST } from "@/features/merchant/store-helpers";
import type {
  EnrichedWalletTransaction,
  WalletAccountStats,
} from "./wallet-analytics";

export type LedgerDirectionFilter = "all" | "credit" | "debit";

interface WalletLedgerViewProps {
  wallet: Wallet | undefined;
  walletLoading: boolean;
  walletError: unknown;
  onRetryWallet: () => void;
  historyLoading: boolean;
  historyError: unknown;
  onRetryHistory: () => void;
  stats: WalletAccountStats;
  enrichedList: EnrichedWalletTransaction[];
  ledgerFilter: LedgerDirectionFilter;
  onChangeLedgerFilter: (filter: LedgerDirectionFilter) => void;
  gatewayOrders: CashfreeOrderStatusItem[];
  gatewayFetching: boolean;
  onRefreshGatewayOrders: () => void;
  onResumePendingOrder: (order: CashfreeOrderStatusItem) => void;
  onVerifyCashfreeOrder: (orderId: string) => void;
  verifyOrderPending: boolean;
  onOpenAddMoney: () => void;
  onExportLedger: () => void;
  onSelectTx: (tx: Transaction) => void;
}

function formatRupees(value: number): string {
  return `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function WalletLedgerView({
  wallet,
  walletLoading,
  walletError,
  onRetryWallet,
  historyLoading,
  historyError,
  onRetryHistory,
  stats,
  enrichedList,
  ledgerFilter,
  onChangeLedgerFilter,
  gatewayOrders,
  gatewayFetching,
  onRefreshGatewayOrders,
  onResumePendingOrder,
  onVerifyCashfreeOrder,
  verifyOrderPending,
  onOpenAddMoney,
  onExportLedger,
  onSelectTx,
}: WalletLedgerViewProps) {
  const filteredEntries = enrichedList.filter((tx) => {
    if (ledgerFilter === "credit") return tx.isCredit;
    if (ledgerFilter === "debit") return !tx.isCredit;
    return true;
  });

  const maxChartValue = Math.max(
    1,
    ...stats.flowSeries.flatMap((p) => [p.credits, p.debits]),
  );
  const maxDistValue = Math.max(
    1,
    ...stats.distribution.map((item) => item.amount),
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      {/* 1. Financial Account Hero */}
      <section
        data-testid="wallet-account-hero"
        className="hero-banner"
        style={{
          background: "linear-gradient(135deg, #4c1d95 0%, #6d28d9 55%, #7c3aed 100%)",
          borderRadius: "1.25rem",
          padding: "1.75rem 2rem",
          color: "#ffffff",
          boxShadow: "0 12px 28px -6px rgba(109, 40, 217, 0.32)",
          display: "block",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            flexWrap: "wrap",
            gap: "1rem",
            marginBottom: "1.15rem",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <span
                style={{
                  fontSize: "0.74rem",
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  opacity: 0.92,
                  textTransform: "uppercase",
                }}
              >
                FACEPAY DIGITAL WALLET &amp; LEDGER
              </span>
              {wallet?.status && (
                <span
                  style={{
                    fontSize: "0.7rem",
                    fontWeight: 700,
                    padding: "0.15rem 0.55rem",
                    borderRadius: "999px",
                    background: "rgba(16, 185, 129, 0.22)",
                    border: "1px solid rgba(167, 243, 208, 0.45)",
                    color: "#ecfdf5",
                    textTransform: "uppercase",
                  }}
                >
                  {wallet.status}
                </span>
              )}
            </div>

            <div style={{ fontSize: "0.9rem", opacity: 0.88, marginTop: "0.55rem" }}>
              Available Account Balance (Simulated Ledger)
            </div>
            <div
              data-testid="wallet-page-balance"
              style={{
                fontSize: "clamp(1.9rem, 4.8vw, 2.9rem)",
                fontWeight: 800,
                letterSpacing: "-0.02em",
                marginTop: "0.15rem",
                lineHeight: 1.1,
              }}
            >
              {walletLoading ? (
                <Loading label="Loading balance…" />
              ) : walletError ? (
                <div style={{ fontSize: "1rem", fontWeight: 600 }}>Unable to load wallet balance</div>
              ) : (
                formatRupees(wallet?.balance_rupees ?? 0)
              )}
            </div>
          </div>

          <div style={{ display: "grid", gap: "0.45rem", justifyItems: "end" }}>
            <div
              style={{
                padding: "0.45rem 0.85rem",
                background: "rgba(255, 255, 255, 0.14)",
                backdropFilter: "blur(8px)",
                borderRadius: "2rem",
                border: "1px solid rgba(255, 255, 255, 0.25)",
                display: "flex",
                alignItems: "center",
                gap: "0.4rem",
                fontSize: "0.76rem",
                fontWeight: 600,
              }}
            >
              <ShieldCheck size={15} />
              <span>Double-Entry ACID Ledger Protected</span>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.45rem",
                fontSize: "0.75rem",
                opacity: 0.85,
              }}
            >
              <Clock size={13} />
              <span>
                {stats.lastUpdatedAt
                  ? `Last entry: ${formatDateTimeIST(stats.lastUpdatedAt)}`
                  : wallet?.id
                    ? `Account ${wallet.id}`
                    : "Ready for transactions"}
              </span>
            </div>
          </div>
        </div>

        {Boolean(walletError) && (
          <div style={{ marginBottom: "1rem" }}>
            <Failure error={walletError} retry={onRetryWallet} />
          </div>
        )}

        {/* Primary Wallet Actions */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.75rem",
            paddingTop: "0.4rem",
          }}
        >
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={onOpenAddMoney}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.45rem",
                padding: "0.65rem 1.15rem",
                borderRadius: "0.65rem",
                background: "#ffffff",
                color: "#5b21b6",
                fontWeight: 700,
                fontSize: "0.875rem",
                border: "none",
                cursor: "pointer",
                boxShadow: "0 4px 8px -2px rgba(0,0,0,0.14)",
              }}
            >
              <PlusCircle size={16} />
              Add Money
            </button>

            <Link
              href="/user/send-money"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.45rem",
                padding: "0.65rem 1.1rem",
                borderRadius: "0.65rem",
                background: "rgba(255, 255, 255, 0.16)",
                color: "#ffffff",
                fontWeight: 600,
                fontSize: "0.875rem",
                textDecoration: "none",
                border: "1px solid rgba(255, 255, 255, 0.25)",
              }}
            >
              <Send size={15} />
              Send Money
            </Link>

            <Link
              href="/user/enroll"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.45rem",
                padding: "0.65rem 1.1rem",
                borderRadius: "0.65rem",
                background: "rgba(255, 255, 255, 0.12)",
                color: "#ffffff",
                fontWeight: 600,
                fontSize: "0.875rem",
                textDecoration: "none",
                border: "1px solid rgba(255, 255, 255, 0.2)",
              }}
            >
              <ScanFace size={15} />
              Face Enrollment
            </Link>
          </div>

          <button
            type="button"
            onClick={onExportLedger}
            disabled={!enrichedList.length}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.62rem 1.05rem",
              borderRadius: "0.65rem",
              background: "rgba(255, 255, 255, 0.1)",
              color: "#ffffff",
              fontWeight: 600,
              fontSize: "0.84rem",
              border: "1px solid rgba(255, 255, 255, 0.24)",
              cursor: enrichedList.length ? "pointer" : "not-allowed",
              opacity: enrichedList.length ? 1 : 0.55,
            }}
          >
            <Download size={15} />
            Export Statement CSV
          </button>
        </div>
      </section>

      {/* 2. Wallet Summary KPI Cards */}
      <section
        data-testid="wallet-summary-cards"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))",
          gap: "0.85rem",
        }}
      >
        <div className="card" style={{ padding: "1rem 1.1rem", display: "grid", gap: "0.3rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.76rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            <span>Total Credits</span>
            <ArrowDownLeft size={15} style={{ color: "#16a34a" }} />
          </div>
          <div style={{ fontSize: "1.3rem", fontWeight: 800, color: "#16a34a" }}>
            +{formatRupees(stats.totalCredits)}
          </div>
          <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
            {stats.creditCount} credit ledger {stats.creditCount === 1 ? "entry" : "entries"}
          </div>
        </div>

        <div className="card" style={{ padding: "1rem 1.1rem", display: "grid", gap: "0.3rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.76rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            <span>Total Debits</span>
            <ArrowUpRight size={15} style={{ color: "#dc2626" }} />
          </div>
          <div style={{ fontSize: "1.3rem", fontWeight: 800, color: "#dc2626" }}>
            -{formatRupees(stats.totalDebits)}
          </div>
          <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
            {stats.debitCount} debit ledger {stats.debitCount === 1 ? "entry" : "entries"}
          </div>
        </div>

        <div className="card" style={{ padding: "1rem 1.1rem", display: "grid", gap: "0.3rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.76rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            <span>This Month Spending</span>
            <TrendingUp size={15} style={{ color: "#7c3aed" }} />
          </div>
          <div style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--text)" }}>
            {formatRupees(stats.thisMonthSpending)}
          </div>
          <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
            Net flow: {stats.netFlow >= 0 ? "+" : "-"}{formatRupees(Math.abs(stats.netFlow))}
          </div>
        </div>

        <div className="card" style={{ padding: "1rem 1.1rem", display: "grid", gap: "0.3rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.76rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            <span>Last Top-Up</span>
            <PlusCircle size={15} style={{ color: "#0284c7" }} />
          </div>
          <div style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--text)" }}>
            {stats.lastTopUp ? formatRupees(stats.lastTopUp.amountRupees) : "—"}
          </div>
          <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
            {stats.lastTopUp ? formatDateTimeIST(stats.lastTopUp.createdAt) : "No top-ups recorded"}
          </div>
        </div>

        <div className="card" style={{ padding: "1rem 1.1rem", display: "grid", gap: "0.3rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.76rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            <span>Refunds Credited</span>
            <RotateCcw size={15} style={{ color: "#0d9488" }} />
          </div>
          <div style={{ fontSize: "1.3rem", fontWeight: 800, color: "#0d9488" }}>
            {formatRupees(stats.refundTotal)}
          </div>
          <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
            {stats.refundCount} refunded {stats.refundCount === 1 ? "item" : "items"}
          </div>
        </div>
      </section>

      {/* 3. Mini Financial Insights Row */}
      <section
        data-testid="wallet-insights-panel"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
          gap: "1rem",
        }}
      >
        {/* Left: Credits vs Debits Trend Chart */}
        <div className="card" style={{ padding: "1.2rem", display: "grid", gap: "0.9rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
            <div>
              <h3 style={{ fontSize: "1rem", fontWeight: 700, margin: 0, display: "flex", alignItems: "center", gap: "0.45rem" }}>
                <BarChart3 size={17} style={{ color: "#7c3aed" }} />
                Credit vs Debit Cashflow
              </h3>
              <p style={{ fontSize: "0.78rem", color: "var(--muted)", margin: "0.15rem 0 0" }}>
                Recent daily inflow and outflow across ledger entries
              </p>
            </div>
            <div style={{ display: "flex", gap: "0.65rem", fontSize: "0.74rem", fontWeight: 600 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", color: "#16a34a" }}>
                <span style={{ width: "8px", height: "8px", borderRadius: "2px", background: "#16a34a" }} />
                Credit
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", color: "#dc2626" }}>
                <span style={{ width: "8px", height: "8px", borderRadius: "2px", background: "#dc2626" }} />
                Debit
              </span>
            </div>
          </div>

          {stats.flowSeries.length === 0 ? (
            <div
              style={{
                padding: "1.6rem 1rem",
                borderRadius: "0.75rem",
                background: "var(--panel-subtle, #f8fafc)",
                textAlign: "center",
                fontSize: "0.82rem",
                color: "var(--muted)",
              }}
            >
              Credits and debits chart will populate once ledger activity posts.
            </div>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: `repeat(${stats.flowSeries.length}, minmax(0, 1fr))`,
                gap: "0.55rem",
                alignItems: "end",
                minHeight: "130px",
                paddingTop: "0.5rem",
              }}
            >
              {stats.flowSeries.map((pt) => {
                const creditHeight = pt.credits > 0 ? Math.max(10, Math.round((pt.credits / maxChartValue) * 86)) : 3;
                const debitHeight = pt.debits > 0 ? Math.max(10, Math.round((pt.debits / maxChartValue) * 86)) : 3;
                return (
                  <div
                    key={pt.dateKey}
                    style={{
                      display: "grid",
                      justifyItems: "center",
                      gap: "0.35rem",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-end",
                        gap: "4px",
                        height: "92px",
                      }}
                    >
                      <div
                        title={`Credits: ${formatRupees(pt.credits)}`}
                        style={{
                          width: "14px",
                          height: `${creditHeight}px`,
                          borderRadius: "4px 4px 0 0",
                          background: pt.credits > 0 ? "#16a34a" : "var(--line, #e2e8f0)",
                        }}
                      />
                      <div
                        title={`Debits: ${formatRupees(pt.debits)}`}
                        style={{
                          width: "14px",
                          height: `${debitHeight}px`,
                          borderRadius: "4px 4px 0 0",
                          background: pt.debits > 0 ? "#dc2626" : "var(--line, #e2e8f0)",
                        }}
                      />
                    </div>
                    <span style={{ fontSize: "0.7rem", fontWeight: 600, color: "var(--muted)" }}>
                      {pt.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Ledger Distribution & Daily Allowance */}
        <div className="card" style={{ padding: "1.2rem", display: "grid", gap: "0.85rem" }}>
          <div>
            <h3 style={{ fontSize: "1rem", fontWeight: 700, margin: 0 }}>
              Account Breakdown &amp; Daily Cap
            </h3>
            <p style={{ fontSize: "0.78rem", color: "var(--muted)", margin: "0.15rem 0 0" }}>
              Distribution by ledger category and daily spending limit
            </p>
          </div>

          <div style={{ display: "grid", gap: "0.6rem" }}>
            {stats.distribution.map((item) => {
              const pct = item.amount > 0 ? Math.max(6, Math.round((item.amount / maxDistValue) * 100)) : 0;
              return (
                <div key={item.key} style={{ display: "grid", gap: "0.22rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem" }}>
                    <span style={{ fontWeight: 600, color: "var(--text)" }}>{item.label}</span>
                    <span style={{ fontWeight: 700, color: "var(--text)" }}>{formatRupees(item.amount)}</span>
                  </div>
                  <div
                    style={{
                      height: "6px",
                      borderRadius: "999px",
                      background: "var(--panel-subtle, #f1f5f9)",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        width: `${pct}%`,
                        height: "100%",
                        background: item.color,
                        borderRadius: "999px",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {stats.dailyLimitRupees > 0 && (
            <div
              style={{
                paddingTop: "0.65rem",
                borderTop: "1px dashed var(--line, #e2e8f0)",
                display: "grid",
                gap: "0.3rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.76rem" }}>
                <span style={{ color: "var(--muted)", fontWeight: 600 }}>Daily Biometric Spend Cap</span>
                <span style={{ fontWeight: 700, color: "#6d28d9" }}>
                  {formatRupees(stats.dailySpentRupees)} / {formatRupees(stats.dailyLimitRupees)} ({stats.dailyUsagePercent}%)
                </span>
              </div>
              <div
                style={{
                  height: "7px",
                  borderRadius: "999px",
                  background: "#ede9fe",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${stats.dailyUsagePercent}%`,
                    height: "100%",
                    background: "#7c3aed",
                    borderRadius: "999px",
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 4. Authoritative Account Statement Ledger */}
      <section data-testid="wallet-ledger-table-card" className="card" style={{ padding: "1.25rem" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.85rem",
            marginBottom: "1rem",
          }}
        >
          <div>
            <h2 style={{ fontSize: "1.2rem", fontWeight: 700, margin: "0 0 0.2rem" }}>
              Account Statement &amp; Ledger
            </h2>
            <p style={{ fontSize: "0.84rem", color: "var(--muted)", margin: 0 }}>
              Double-entry debit and credit postings with closing balance per entry
            </p>
          </div>

          <div
            style={{
              display: "flex",
              gap: "0.3rem",
              flexWrap: "wrap",
              background: "var(--panel-subtle, #f1f5f9)",
              padding: "0.25rem",
              borderRadius: "0.55rem",
            }}
          >
            {(
              [
                ["all", "All Entries"],
                ["credit", "Credits Only"],
                ["debit", "Debits Only"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => onChangeLedgerFilter(key)}
                style={{
                  padding: "0.4rem 0.85rem",
                  fontSize: "0.8rem",
                  fontWeight: 600,
                  borderRadius: "0.4rem",
                  border: "none",
                  cursor: "pointer",
                  background: ledgerFilter === key ? "#ffffff" : "transparent",
                  color:
                    ledgerFilter === key
                      ? key === "credit"
                        ? "#16a34a"
                        : key === "debit"
                          ? "#dc2626"
                          : "#6d28d9"
                      : "var(--muted)",
                  boxShadow: ledgerFilter === key ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {historyLoading ? (
          <div style={{ padding: "2.5rem", textAlign: "center" }}>
            <Loading label="Loading account ledger…" />
          </div>
        ) : historyError ? (
          <Failure error={historyError} retry={onRetryHistory} />
        ) : filteredEntries.length === 0 ? (
          <div style={{ textAlign: "center", padding: "3.25rem 1rem", color: "var(--muted)" }}>
            <WalletIcon size={38} style={{ margin: "0 auto 0.7rem", opacity: 0.4 }} />
            <p style={{ fontWeight: 600, margin: "0 0 0.25rem" }}>No ledger entries match this view.</p>
            <p style={{ fontSize: "0.84rem", margin: 0 }}>
              Use <strong>Add Money</strong> to post your first wallet top-up entry.
            </p>
          </div>
        ) : (
          <div className="table-scroll">
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.86rem" }}>
              <thead>
                <tr
                  style={{
                    borderBottom: "1px solid var(--line, #e2e8f0)",
                    textAlign: "left",
                    color: "var(--muted)",
                    fontSize: "0.73rem",
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                  }}
                >
                  <th style={{ padding: "0.75rem 0.9rem", fontWeight: 600 }}>DATE &amp; ENTRY</th>
                  <th style={{ padding: "0.75rem 0.9rem", fontWeight: 600 }}>DR / CR</th>
                  <th style={{ padding: "0.75rem 0.9rem", fontWeight: 600 }}>PARTICULARS &amp; REFERENCE</th>
                  <th style={{ padding: "0.75rem 0.9rem", fontWeight: 600, textAlign: "right" }}>CREDIT (+)</th>
                  <th style={{ padding: "0.75rem 0.9rem", fontWeight: 600, textAlign: "right" }}>DEBIT (-)</th>
                  <th style={{ padding: "0.75rem 0.9rem", fontWeight: 600, textAlign: "right" }}>CLOSING BALANCE</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((tx) => (
                  <tr
                    key={tx.id}
                    onClick={() => onSelectTx(tx)}
                    style={{
                      borderBottom: "1px solid var(--line, #f1f5f9)",
                      cursor: "pointer",
                    }}
                  >
                    <td style={{ padding: "0.9rem", whiteSpace: "nowrap" }}>
                      <div style={{ fontWeight: 600, fontSize: "0.8rem", color: "var(--text)" }}>
                        {formatDateTimeIST(tx.created_at)}
                      </div>
                      <div style={{ fontFamily: "monospace", fontSize: "0.74rem", color: "var(--muted)", marginTop: "0.15rem" }}>
                        {tx.id}
                      </div>
                    </td>
                    <td style={{ padding: "0.9rem" }}>
                      {tx.isCredit ? (
                        <span
                          style={{
                            display: "inline-block",
                            padding: "0.22rem 0.52rem",
                            borderRadius: "0.35rem",
                            background: "rgba(22, 163, 74, 0.12)",
                            color: "#16a34a",
                            fontWeight: 700,
                            fontSize: "0.73rem",
                          }}
                        >
                          CR • CREDIT
                        </span>
                      ) : (
                        <span
                          style={{
                            display: "inline-block",
                            padding: "0.22rem 0.52rem",
                            borderRadius: "0.35rem",
                            background: "rgba(220, 38, 38, 0.12)",
                            color: "#dc2626",
                            fontWeight: 700,
                            fontSize: "0.73rem",
                          }}
                        >
                          DR • DEBIT
                        </span>
                      )}
                    </td>
                    <td style={{ padding: "0.9rem", maxWidth: "330px" }}>
                      <div style={{ fontWeight: 600, color: "var(--text)" }}>{tx.displayDesc}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.18rem" }}>
                        {tx.counterparty} • <span className="mono">{tx.reference}</span>
                      </div>
                    </td>
                    <td
                      style={{
                        padding: "0.9rem",
                        textAlign: "right",
                        fontWeight: 700,
                        color: tx.isCredit ? "#16a34a" : "var(--muted)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {tx.isCredit ? `+${formatRupees(tx.amount_rupees)}` : "—"}
                    </td>
                    <td
                      style={{
                        padding: "0.9rem",
                        textAlign: "right",
                        fontWeight: 700,
                        color: !tx.isCredit ? "#dc2626" : "var(--muted)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {!tx.isCredit ? `-${formatRupees(tx.amount_rupees)}` : "—"}
                    </td>
                    <td
                      style={{
                        padding: "0.9rem",
                        textAlign: "right",
                        fontWeight: 700,
                        color: "var(--text)",
                        fontFamily: "ui-monospace, monospace",
                        fontSize: "0.86rem",
                      }}
                    >
                      {tx.balanceAfter !== undefined ? formatRupees(tx.balanceAfter) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 5. Top-Up Gateway Orders & Receipts */}
      {gatewayOrders.length > 0 && (
        <section className="card" style={{ padding: "1.25rem" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.5rem",
              marginBottom: "0.85rem",
            }}
          >
            <div>
              <h3 style={{ fontSize: "1.05rem", fontWeight: 700, margin: "0 0 0.15rem" }}>
                Top-Up Gateway Orders &amp; Receipts
              </h3>
              <p style={{ fontSize: "0.78rem", color: "var(--muted)", fontWeight: 500, margin: 0 }}>
                Simulation Mode · No real money transferred
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={onRefreshGatewayOrders}
              disabled={gatewayFetching}
            >
              <RefreshCw size={14} />
              Refresh Orders
            </Button>
          </div>
          <div className="table-scroll">
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
              <thead>
                <tr
                  style={{
                    borderBottom: "1px solid var(--line)",
                    textAlign: "left",
                    color: "var(--muted)",
                    fontSize: "0.72rem",
                    textTransform: "uppercase",
                  }}
                >
                  <th style={{ padding: "0.6rem 0.75rem" }}>Order ID</th>
                  <th style={{ padding: "0.6rem 0.75rem" }}>Provider &amp; Method</th>
                  <th style={{ padding: "0.6rem 0.75rem" }}>Status</th>
                  <th style={{ padding: "0.6rem 0.75rem" }}>Receipt / Ref</th>
                  <th style={{ padding: "0.6rem 0.75rem", textAlign: "right" }}>Amount</th>
                  <th style={{ padding: "0.6rem 0.75rem", textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {gatewayOrders.map((o) => {
                  const isSuccess = o.credited || o.order_status === "SUCCESS" || o.order_status === "PAID";
                  const isPending =
                    !o.credited &&
                    ["CREATED", "AWAITING_AUTHORIZATION", "PROCESSING", "PENDING", "ACTIVE"].includes(o.order_status);
                  return (
                    <tr key={o.id} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "0.65rem 0.75rem", fontFamily: "monospace", fontWeight: 600 }}>
                        {o.order_id}
                        <div style={{ fontSize: "0.72rem", color: "var(--muted)", fontWeight: 400 }}>
                          {new Date(o.created_at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                        </div>
                      </td>
                      <td style={{ padding: "0.65rem 0.75rem" }}>
                        <div style={{ fontWeight: 600 }}>
                          {o.provider_mode === "cashfree_sandbox" ? "Cashfree Sandbox" : "FacePay Checkout"}
                        </div>
                        <div style={{ fontSize: "0.72rem", color: "var(--muted)" }}>
                          {o.dummy_instrument || (o.payment_method === "demo_upi" ? "UPI" : o.payment_method) || "UPI"}
                        </div>
                      </td>
                      <td style={{ padding: "0.65rem 0.75rem" }}>
                        <span
                          style={{
                            padding: "0.2rem 0.5rem",
                            borderRadius: "0.35rem",
                            fontWeight: 700,
                            fontSize: "0.72rem",
                            background: isSuccess
                              ? "rgba(22, 163, 74, 0.12)"
                              : isPending
                                ? "rgba(245, 158, 11, 0.14)"
                                : "rgba(220, 38, 38, 0.12)",
                            color: isSuccess ? "#16a34a" : isPending ? "#d97706" : "#dc2626",
                          }}
                        >
                          {o.order_status}
                        </span>
                      </td>
                      <td style={{ padding: "0.65rem 0.75rem", fontFamily: "monospace", color: "var(--muted)" }}>
                        {o.receipt_number || o.cf_payment_id || "—"}
                      </td>
                      <td style={{ padding: "0.65rem 0.75rem", textAlign: "right", fontWeight: 700 }}>
                        {formatRupees(o.amount_rupees)}
                      </td>
                      <td style={{ padding: "0.65rem 0.75rem", textAlign: "right" }}>
                        {isPending && o.provider_mode !== "cashfree_sandbox" ? (
                          <Button size="sm" variant="outline" onClick={() => onResumePendingOrder(o)}>
                            Open Checkout
                          </Button>
                        ) : isPending && o.provider_mode === "cashfree_sandbox" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={verifyOrderPending}
                            onClick={() => onVerifyCashfreeOrder(o.order_id)}
                          >
                            Verify Status
                          </Button>
                        ) : isSuccess ? (
                          <span style={{ fontSize: "0.75rem", color: "#16a34a", fontWeight: 600 }}>Credited</span>
                        ) : (
                          <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>No Debit/Credit</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
