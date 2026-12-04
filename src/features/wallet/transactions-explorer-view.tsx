"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpDown,
  Award,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  History,
  PlusCircle,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Store,
  Wallet as WalletIcon,
  XCircle,
} from "lucide-react";
import type { Transaction, Wallet } from "@/types";
import { Failure, Loading } from "@/components/ui/common";
import { formatDateTimeIST } from "@/features/merchant/store-helpers";
import type {
  EnrichedWalletTransaction,
  NormalizedTxStatus,
  NormalizedTxType,
  TransactionActivityStats,
} from "./wallet-analytics";

export type ActivityCategoryFilter =
  | "all"
  | "payment"
  | "topup"
  | "refund"
  | "transfer"
  | "credit"
  | "debit";

export type ActivityStatusFilter = "all" | "success" | "pending" | "failed";
export type ActivitySortOrder = "newest" | "oldest" | "highest" | "lowest";

interface TransactionsExplorerViewProps {
  wallet: Wallet | undefined;
  historyLoading: boolean;
  historyError: unknown;
  onRetryHistory: () => void;
  stats: TransactionActivityStats;
  enrichedList: EnrichedWalletTransaction[];
  onExportLedger: () => void;
  onSelectTx: (tx: Transaction) => void;
}

function formatRupees(value: number): string {
  return `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getTypeMeta(type: NormalizedTxType, isCredit: boolean) {
  switch (type) {
    case "payment":
      return {
        label: "Payment",
        Icon: Store,
        iconBg: "rgba(124, 58, 237, 0.12)",
        iconColor: "#6d28d9",
      };
    case "topup":
      return {
        label: "Top-Up",
        Icon: PlusCircle,
        iconBg: "rgba(22, 163, 74, 0.12)",
        iconColor: "#16a34a",
      };
    case "refund":
      return {
        label: "Refund",
        Icon: RotateCcw,
        iconBg: "rgba(13, 148, 136, 0.12)",
        iconColor: "#0d9488",
      };
    case "transfer":
      return {
        label: "Transfer",
        Icon: Send,
        iconBg: "rgba(37, 99, 235, 0.12)",
        iconColor: "#2563eb",
      };
    default:
      return {
        label: isCredit ? "Credit" : "Debit",
        Icon: isCredit ? ArrowDownLeft : CreditCard,
        iconBg: "rgba(100, 116, 139, 0.12)",
        iconColor: "#475569",
      };
  }
}

function getStatusMeta(status: NormalizedTxStatus, rawStatus?: string) {
  if (status === "success") {
    return {
      label: rawStatus?.toUpperCase() === "SUCCEEDED" ? "Succeeded" : "Success",
      bg: "rgba(22, 163, 74, 0.12)",
      color: "#15803d",
      Icon: CheckCircle2,
    };
  }
  if (status === "failed") {
    return {
      label: rawStatus ? rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1).toLowerCase() : "Failed",
      bg: "rgba(220, 38, 38, 0.12)",
      color: "#dc2626",
      Icon: XCircle,
    };
  }
  return {
    label: "Pending",
    bg: "rgba(245, 158, 11, 0.14)",
    color: "#b45309",
    Icon: Clock,
  };
}

export function TransactionsExplorerView({
  wallet,
  historyLoading,
  historyError,
  onRetryHistory,
  stats,
  enrichedList,
  onExportLedger,
  onSelectTx,
}: TransactionsExplorerViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<ActivityCategoryFilter>("all");
  const [statusFilter, setStatusFilter] = useState<ActivityStatusFilter>("all");
  const [sortOrder, setSortOrder] = useState<ActivitySortOrder>("newest");

  const filteredAndSorted = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    const list = enrichedList.filter((tx) => {
      if (categoryFilter === "credit" && !tx.isCredit) return false;
      if (categoryFilter === "debit" && tx.isCredit) return false;
      if (categoryFilter === "payment" && tx.normalizedType !== "payment") return false;
      if (categoryFilter === "topup" && tx.normalizedType !== "topup") return false;
      if (categoryFilter === "refund" && tx.normalizedType !== "refund") return false;
      if (categoryFilter === "transfer" && tx.normalizedType !== "transfer") return false;
      if (statusFilter !== "all" && tx.normalizedStatus !== statusFilter) return false;
      if (qLower) {
        const hay =
          `${tx.id} ${tx.merchantLabel} ${tx.displayDesc} ${tx.counterparty} ${tx.reference} ${tx.receipt_number || ""} ${tx.transaction_type} ${tx.status}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortOrder === "oldest") {
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      }
      if (sortOrder === "highest") {
        return (Number(b.amount_rupees) || 0) - (Number(a.amount_rupees) || 0);
      }
      if (sortOrder === "lowest") {
        return (Number(a.amount_rupees) || 0) - (Number(b.amount_rupees) || 0);
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [enrichedList, searchQuery, categoryFilter, statusFilter, sortOrder]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 || categoryFilter !== "all" || statusFilter !== "all" || sortOrder !== "newest";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.4rem" }}>
      {/* 1. Distinct Light Activity Explorer Header */}
      <header
        data-testid="transactions-explorer-header"
        className="card"
        style={{
          padding: "1.35rem 1.5rem",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "1rem",
          borderLeft: "4px solid #7c3aed",
        }}
      >
        <div style={{ minWidth: "240px", flex: "1 1 380px" }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              fontSize: "0.73rem",
              fontWeight: 700,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#6d28d9",
            }}
          >
            <History size={14} />
            <span>PAYMENT ACTIVITY &amp; RECORDS</span>
          </div>
          <h1 style={{ fontSize: "1.55rem", fontWeight: 800, margin: "0.25rem 0 0.25rem", color: "var(--text)" }}>
            Transaction History
          </h1>
          <p style={{ fontSize: "0.875rem", color: "var(--muted)", margin: 0 }}>
            Search, filter, and inspect contactless merchant payments, wallet top-ups, transfers, and refunds.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", flexWrap: "wrap" }}>
          <Link
            href="/user/wallet"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.45rem",
              padding: "0.55rem 0.9rem",
              borderRadius: "0.6rem",
              border: "1px solid var(--line, #e2e8f0)",
              background: "var(--panel-subtle, #f8fafc)",
              color: "var(--text)",
              fontSize: "0.82rem",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            <WalletIcon size={14} style={{ color: "#7c3aed" }} />
            <span>
              {wallet ? `Wallet: ${formatRupees(wallet.balance_rupees)}` : "Manage Wallet"}
            </span>
          </Link>

          <button
            type="button"
            onClick={onExportLedger}
            disabled={!enrichedList.length}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.55rem 0.95rem",
              borderRadius: "0.6rem",
              background: "#7c3aed",
              color: "#ffffff",
              fontWeight: 600,
              fontSize: "0.82rem",
              border: "none",
              cursor: enrichedList.length ? "pointer" : "not-allowed",
              opacity: enrichedList.length ? 1 : 0.55,
            }}
          >
            <Download size={14} />
            Export CSV
          </button>
        </div>
      </header>

      {/* 2. Activity Summary Cards */}
      <section
        data-testid="transactions-summary-cards"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
          gap: "0.8rem",
        }}
      >
        <div className="card" style={{ padding: "0.95rem 1.05rem", display: "grid", gap: "0.25rem" }}>
          <span style={{ fontSize: "0.73rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            Total Transactions
          </span>
          <strong style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--text)" }}>
            {stats.totalCount}
          </strong>
          <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>All recorded activities</span>
        </div>

        <div className="card" style={{ padding: "0.95rem 1.05rem", display: "grid", gap: "0.25rem" }}>
          <span style={{ fontSize: "0.73rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            Successful Payments
          </span>
          <strong style={{ fontSize: "1.3rem", fontWeight: 800, color: "#6d28d9" }}>
            {stats.successfulPaymentsCount}
          </strong>
          <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
            {formatRupees(stats.successfulPaymentsVolume)} paid
          </span>
        </div>

        <div className="card" style={{ padding: "0.95rem 1.05rem", display: "grid", gap: "0.25rem" }}>
          <span style={{ fontSize: "0.73rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            Top-Ups
          </span>
          <strong style={{ fontSize: "1.3rem", fontWeight: 800, color: "#16a34a" }}>
            {stats.topUpCount}
          </strong>
          <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
            {formatRupees(stats.topUpVolume)} added
          </span>
        </div>

        <div className="card" style={{ padding: "0.95rem 1.05rem", display: "grid", gap: "0.25rem" }}>
          <span style={{ fontSize: "0.73rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            Refund Transactions
          </span>
          <strong style={{ fontSize: "1.3rem", fontWeight: 800, color: "#0d9488" }}>
            {stats.refundCount}
          </strong>
          <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
            {formatRupees(stats.refundVolume)} refunded
          </span>
        </div>

        <div className="card" style={{ padding: "0.95rem 1.05rem", display: "grid", gap: "0.25rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.73rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            <span>Largest Transaction</span>
            <Award size={14} style={{ color: "#d97706" }} />
          </div>
          <strong style={{ fontSize: "1.2rem", fontWeight: 800, color: "var(--text)" }}>
            {stats.largestTransaction ? formatRupees(stats.largestTransaction.amount_rupees) : "—"}
          </strong>
          <span style={{ fontSize: "0.75rem", color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {stats.largestTransaction ? stats.largestTransaction.merchantLabel : "No transactions yet"}
          </span>
        </div>

        <div className="card" style={{ padding: "0.95rem 1.05rem", display: "grid", gap: "0.25rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.73rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            <span>Most Recent Merchant</span>
            <Store size={14} style={{ color: "#7c3aed" }} />
          </div>
          <strong
            style={{
              fontSize: "1rem",
              fontWeight: 800,
              color: "var(--text)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {stats.mostRecentMerchant ? stats.mostRecentMerchant.name : "—"}
          </strong>
          <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
            {stats.mostRecentMerchant
              ? `${formatRupees(stats.mostRecentMerchant.amountRupees)} • ${formatDateTimeIST(stats.mostRecentMerchant.createdAt)}`
              : "No merchant payments yet"}
          </span>
        </div>
      </section>

      {/* 3. Search, Filter & Sort Controls + Activity Feed */}
      <section data-testid="transactions-explorer" className="card" style={{ padding: "1.25rem", display: "grid", gap: "1rem" }}>
        {/* Filter Bar */}
        <div style={{ display: "grid", gap: "0.75rem" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.7rem", alignItems: "center", justifyContent: "space-between" }}>
            {/* Search Box */}
            <div style={{ position: "relative", flex: "1 1 260px", maxWidth: "420px" }}>
              <Search
                size={15}
                style={{
                  position: "absolute",
                  left: "0.75rem",
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--muted)",
                }}
              />
              <input
                type="search"
                aria-label="Search transactions"
                placeholder="Search merchant, store, receipt ID, reference..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  width: "100%",
                  padding: "0.52rem 0.8rem 0.52rem 2.2rem",
                  borderRadius: "0.55rem",
                  border: "1px solid var(--line, #e2e8f0)",
                  fontSize: "0.85rem",
                  background: "var(--panel)",
                  color: "var(--text)",
                }}
              />
            </div>

            {/* Status & Sort Controls */}
            <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap", alignItems: "center" }}>
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as ActivityStatusFilter)}
                style={{
                  padding: "0.5rem 0.75rem",
                  borderRadius: "0.55rem",
                  border: "1px solid var(--line, #e2e8f0)",
                  fontSize: "0.82rem",
                  fontWeight: 600,
                  background: "var(--panel)",
                  color: "var(--text)",
                }}
              >
                <option value="all">All Statuses</option>
                <option value="success">Success Only</option>
                <option value="pending">Pending Only</option>
                <option value="failed">Failed Only</option>
              </select>

              <div style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                <ArrowUpDown size={14} style={{ color: "var(--muted)" }} />
                <select
                  aria-label="Sort transactions"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as ActivitySortOrder)}
                  style={{
                    padding: "0.5rem 0.75rem",
                    borderRadius: "0.55rem",
                    border: "1px solid var(--line, #e2e8f0)",
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    background: "var(--panel)",
                    color: "var(--text)",
                  }}
                >
                  <option value="newest">Newest First</option>
                  <option value="oldest">Oldest First</option>
                  <option value="highest">Highest Amount</option>
                  <option value="lowest">Lowest Amount</option>
                </select>
              </div>
            </div>
          </div>

          {/* Category Filter Chips + Result Count */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
            <div
              style={{
                display: "flex",
                gap: "0.35rem",
                flexWrap: "wrap",
                background: "var(--panel-subtle, #f1f5f9)",
                padding: "0.28rem",
                borderRadius: "0.55rem",
              }}
            >
              {(
                [
                  ["all", "All"],
                  ["payment", "Payments"],
                  ["topup", "Top-Ups"],
                  ["refund", "Refunds"],
                  ["transfer", "Transfers"],
                  ["credit", "Credits"],
                  ["debit", "Debits"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCategoryFilter(key)}
                  style={{
                    padding: "0.38rem 0.8rem",
                    fontSize: "0.79rem",
                    fontWeight: 600,
                    borderRadius: "0.4rem",
                    border: "none",
                    cursor: "pointer",
                    background: categoryFilter === key ? "#ffffff" : "transparent",
                    color: categoryFilter === key ? "#6d28d9" : "var(--muted)",
                    boxShadow: categoryFilter === key ? "0 1px 3px rgba(0,0,0,0.1)" : "none",
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", fontSize: "0.78rem", color: "var(--muted)" }}>
              <span>
                Showing <strong>{filteredAndSorted.length}</strong> of <strong>{enrichedList.length}</strong>
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setCategoryFilter("all");
                    setStatusFilter("all");
                    setSortOrder("newest");
                  }}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#7c3aed",
                    fontWeight: 600,
                    cursor: "pointer",
                    padding: 0,
                    fontSize: "0.78rem",
                  }}
                >
                  Reset Filters
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Activity Feed List */}
        {historyLoading ? (
          <div style={{ padding: "2.5rem", textAlign: "center" }}>
            <Loading label="Loading payment activity…" />
          </div>
        ) : historyError ? (
          <Failure error={historyError} retry={onRetryHistory} />
        ) : filteredAndSorted.length === 0 ? (
          <div style={{ textAlign: "center", padding: "3.25rem 1rem", color: "var(--muted)" }}>
            <History size={38} style={{ margin: "0 auto 0.7rem", opacity: 0.4 }} />
            <p style={{ fontWeight: 600, margin: "0 0 0.25rem" }}>
              {enrichedList.length === 0
                ? "No payment activity recorded yet."
                : "No transactions match your search or filters."}
            </p>
            <p style={{ fontSize: "0.84rem", margin: 0 }}>
              {enrichedList.length === 0
                ? "Top up your wallet or complete a biometric store checkout to see activity here."
                : "Try clearing the search term or switching category/status filters."}
            </p>
          </div>
        ) : (
          <div data-testid="transaction-activity-list" style={{ display: "grid", gap: "0.65rem" }}>
            {filteredAndSorted.map((tx) => {
              const typeMeta = getTypeMeta(tx.normalizedType, tx.isCredit);
              const statusMeta = getStatusMeta(tx.normalizedStatus, tx.status);
              const TypeIcon = typeMeta.Icon;
              const StatusIcon = statusMeta.Icon;

              return (
                <div
                  key={tx.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectTx(tx)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectTx(tx);
                    }
                  }}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "0.9rem",
                    padding: "0.95rem 1.05rem",
                    borderRadius: "0.85rem",
                    border: "1px solid var(--line, #e2e8f0)",
                    background: "var(--panel, #ffffff)",
                    cursor: "pointer",
                  }}
                >
                  {/* Left: Icon + Merchant & Metadata */}
                  <div style={{ display: "flex", alignItems: "flex-start", gap: "0.85rem", flex: "1 1 280px", minWidth: 0 }}>
                    <div
                      style={{
                        width: "42px",
                        height: "42px",
                        borderRadius: "12px",
                        background: typeMeta.iconBg,
                        color: typeMeta.iconColor,
                        display: "grid",
                        placeItems: "center",
                        flexShrink: 0,
                      }}
                    >
                      <TypeIcon size={20} />
                    </div>

                    <div style={{ minWidth: 0, display: "grid", gap: "0.28rem" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                        <span style={{ fontWeight: 700, fontSize: "0.94rem", color: "var(--text)" }}>
                          {tx.merchantLabel}
                        </span>
                        <span
                          style={{
                            fontSize: "0.7rem",
                            fontWeight: 700,
                            padding: "0.14rem 0.5rem",
                            borderRadius: "999px",
                            background: typeMeta.iconBg,
                            color: typeMeta.iconColor,
                          }}
                        >
                          {typeMeta.label}
                        </span>
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.22rem",
                            fontSize: "0.7rem",
                            fontWeight: 700,
                            padding: "0.14rem 0.5rem",
                            borderRadius: "999px",
                            background: statusMeta.bg,
                            color: statusMeta.color,
                          }}
                        >
                          <StatusIcon size={11} />
                          {statusMeta.label}
                        </span>
                      </div>

                      {tx.displayDesc !== tx.merchantLabel && (
                        <div style={{ fontSize: "0.8rem", color: "var(--muted)" }}>{tx.displayDesc}</div>
                      )}

                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.6rem",
                          flexWrap: "wrap",
                          fontSize: "0.75rem",
                          color: "var(--muted)",
                        }}
                      >
                        <span>{formatDateTimeIST(tx.created_at)}</span>
                        <span>•</span>
                        <span className="mono">{tx.reference}</span>
                        {tx.biometric_verified ? (
                          <>
                            <span>•</span>
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "0.25rem",
                                color: "#0f766e",
                                fontWeight: 600,
                              }}
                            >
                              <ShieldCheck size={12} />
                              Biometric Verified
                            </span>
                          </>
                        ) : tx.normalizedType === "topup" ? (
                          <>
                            <span>•</span>
                            <span>Wallet Top-Up</span>
                          </>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* Right: Amount + Balance Caption */}
                  <div style={{ textAlign: "right", flexShrink: 0, display: "grid", gap: "0.18rem", justifyItems: "end" }}>
                    <strong
                      style={{
                        fontSize: "1.05rem",
                        fontWeight: 800,
                        color: tx.isCredit ? "#16a34a" : "#dc2626",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {tx.isCredit ? "+" : "-"}
                      {formatRupees(tx.amount_rupees)}
                    </strong>
                    <span style={{ fontSize: "0.73rem", color: "var(--muted)", fontFamily: "monospace" }}>
                      {tx.id}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
