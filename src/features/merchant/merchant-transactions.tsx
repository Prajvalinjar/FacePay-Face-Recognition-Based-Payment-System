"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History, Download, Search, FileText, ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Badge, Failure } from "@/components/ui/common";
import { DirectoryTableSkeleton } from "@/components/ui/skeletons";
import { Button } from "@/components/ui/button";
import {
  buildTransactionsCsv,
  computeStoreMetrics,
  formatCustomerDisplayName,
  formatDateTimeIST,
  formatPaymentReference,
  formatTerminalDisplayId,
  getFriendlyStatusLabel,
  isCompletedPayment,
  isFailedPayment,
  isPendingPayment,
  isRefundedPayment,
  normalizePaymentStatus,
} from "./store-helpers";

type StatusFilter = "ALL" | "SUCCEEDED" | "PENDING" | "FAILED" | "REFUNDED";
const MERCHANT_TX_PAGE_SIZE = 25;

export function MerchantTransactionsFeature() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [page, setPage] = useState(1);

  const txQuery = useQuery({
    queryKey: ["merchantTransactions"],
    queryFn: () => api.merchantTransactions(),
    staleTime: 15_000,
    placeholderData: (prev) => prev,
    refetchInterval: 10000,
  });

  const txs = txQuery.data || [];
  const metrics = useMemo(() => computeStoreMetrics(txs), [txs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return txs.filter((t) => {
      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "SUCCEEDED" && isCompletedPayment(t)) ||
        (statusFilter === "PENDING" && isPendingPayment(t)) ||
        (statusFilter === "FAILED" && isFailedPayment(t)) ||
        (statusFilter === "REFUNDED" && isRefundedPayment(t));
      if (!matchesStatus) return false;
      if (!q) return true;
      return (
        formatCustomerDisplayName(t.customer_name).toLowerCase().includes(q) ||
        formatPaymentReference(t).toLowerCase().includes(q) ||
        formatTerminalDisplayId(t).toLowerCase().includes(q)
      );
    });
  }, [txs, statusFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / MERCHANT_TX_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleTxs = useMemo(
    () =>
      filtered.length > MERCHANT_TX_PAGE_SIZE
        ? filtered.slice((safePage - 1) * MERCHANT_TX_PAGE_SIZE, safePage * MERCHANT_TX_PAGE_SIZE)
        : filtered,
    [filtered, safePage],
  );

  const completedVolumeFiltered = useMemo(
    () =>
      filtered
        .filter(isCompletedPayment)
        .reduce((acc, t) => acc + (Number(t.amount_rupees) || 0), 0),
    [filtered],
  );

  function handleExportCsv() {
    if (filtered.length === 0) return;
    const csv = buildTransactionsCsv(filtered);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `facepay-transactions-${statusFilter.toLowerCase()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ display: "grid", gap: "1.5rem" }}>
      <PageTitle
        tag="Store Management"
        title="Store Transactions & Settlement Summary"
        subtitle="Authentic ledger view distinguishing confirmed payments, pending requests, failed scans, and refunds."
      >
        <Button
          type="button"
          variant="outline"
          onClick={handleExportCsv}
          disabled={filtered.length === 0}
        >
          <Download size={15} />
          Export CSV
        </Button>
      </PageTitle>

      {/* Consolidated Settlement & Ledger Summary */}
      <div className="grid-4" style={{ gap: "1rem" }}>
        <div className="fintech-card">
          <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            Settled Gross Value
          </div>
          <div style={{ fontSize: "1.55rem", fontWeight: 800, color: "#059669", marginTop: "0.25rem" }}>
            ₹{metrics.completedValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: "0.74rem", color: "var(--muted)", marginTop: "0.25rem" }}>
            {metrics.completedCount} SUCCEEDED settlement{metrics.completedCount === 1 ? "" : "s"}
          </div>
        </div>

        <div className="fintech-card">
          <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            Pending Requests
          </div>
          <div style={{ fontSize: "1.55rem", fontWeight: 800, color: "#d97706", marginTop: "0.25rem" }}>
            {metrics.pendingCount}
          </div>
          <div style={{ fontSize: "0.74rem", color: "var(--muted)", marginTop: "0.25rem" }}>
            Excluded from settled volume
          </div>
        </div>

        <div className="fintech-card">
          <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            Failed / Cancelled / Expired
          </div>
          <div style={{ fontSize: "1.55rem", fontWeight: 800, color: "var(--text)", marginTop: "0.25rem" }}>
            {metrics.failedTotalCount}
          </div>
          <div style={{ fontSize: "0.74rem", color: "var(--muted)", marginTop: "0.25rem" }}>
            Zero wallet funds transferred
          </div>
        </div>

        <div className="fintech-card">
          <div style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
            Refunded Ledger Value
          </div>
          <div style={{ fontSize: "1.55rem", fontWeight: 800, color: "var(--text)", marginTop: "0.25rem" }}>
            ₹{metrics.refundedValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: "0.74rem", color: "var(--muted)", marginTop: "0.25rem" }}>
            {metrics.refundedCount} reversed payment{metrics.refundedCount === 1 ? "" : "s"}
          </div>
        </div>
      </div>

      <div className="fintech-card" style={{ padding: "1.5rem" }}>
        {/* Search, Status Filter Tabs & Settled Volume */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "1rem",
            marginBottom: "1.25rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", flex: "1 1 320px" }}>
            <div style={{ position: "relative", width: "100%", maxWidth: "300px" }}>
              <Search
                size={16}
                style={{
                  position: "absolute",
                  left: "0.85rem",
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--muted)",
                }}
              />
              <input
                type="text"
                aria-label="Search store transactions"
                placeholder="Search customer, session ID, terminal..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                style={{
                  width: "100%",
                  padding: "0.55rem 0.8rem 0.55rem 2.35rem",
                  borderRadius: "0.5rem",
                  border: "1px solid var(--line)",
                  fontSize: "0.86rem",
                  background: "var(--panel)",
                  color: "var(--text)",
                }}
              />
            </div>

            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
              {(
                [
                  ["ALL", "All"],
                  ["SUCCEEDED", "Succeeded"],
                  ["PENDING", "Pending"],
                  ["FAILED", "Failed / Cancelled"],
                  ["REFUNDED", "Refunded"],
                ] as const
              ).map(([tab, label]) => (
                <Button
                  key={tab}
                  type="button"
                  size="sm"
                  variant={statusFilter === tab ? "default" : "outline"}
                  onClick={() => {
                    setStatusFilter(tab);
                    setPage(1);
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.85rem", fontSize: "0.84rem", color: "var(--muted)" }}>
            <span>
              Showing <strong style={{ color: "var(--text)" }}>{filtered.length}</strong> records
            </span>
            <span>•</span>
            <span>
              Completed Volume:{" "}
              <strong style={{ color: "#059669" }}>
                ₹{completedVolumeFiltered.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </span>
          </div>
        </div>

        {txQuery.isLoading ? (
          <DirectoryTableSkeleton rows={6} />
        ) : txQuery.isError ? (
          <Failure error={txQuery.error} retry={() => void txQuery.refetch()} />
        ) : filtered.length === 0 ? (
          <div style={{ textAlign: "center", padding: "3.5rem 1rem", color: "var(--muted)" }}>
            <History size={40} style={{ margin: "0 auto 0.75rem", opacity: 0.35 }} />
            <p style={{ margin: 0, fontSize: "0.95rem" }}>No matching store transactions found.</p>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.88rem" }}>
              <thead>
                <tr
                  style={{
                    borderBottom: "1px solid var(--line)",
                    textAlign: "left",
                    color: "var(--muted)",
                    fontSize: "0.74rem",
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                  }}
                >
                  <th style={{ padding: "0.85rem 1rem" }}>PAYMENT REF &amp; TIME (IST)</th>
                  <th style={{ padding: "0.85rem 1rem" }}>CUSTOMER</th>
                  <th style={{ padding: "0.85rem 1rem" }}>POS TERMINAL</th>
                  <th style={{ padding: "0.85rem 1rem", textAlign: "right" }}>AMOUNT</th>
                  <th style={{ padding: "0.85rem 1rem", textAlign: "center" }}>STATUS</th>
                  <th style={{ padding: "0.85rem 1rem", textAlign: "center" }}>RECEIPT</th>
                </tr>
              </thead>
              <tbody>
                {visibleTxs.map((t) => {
                  const statusNorm = normalizePaymentStatus(t.status) || "UNKNOWN";
                  const succeeded = isCompletedPayment(t);
                  const refunded = isRefundedPayment(t);
                  const failed = isFailedPayment(t);
                  return (
                    <tr
                      key={t.id}
                      style={{
                        borderBottom: "1px solid var(--line)",
                      }}
                    >
                      <td style={{ padding: "0.95rem 1rem" }}>
                        <div style={{ fontFamily: "monospace", fontSize: "0.82rem", fontWeight: 700 }}>
                          {formatPaymentReference(t)}
                        </div>
                        <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.2rem" }}>
                          {formatDateTimeIST(t.created_at)}
                        </div>
                      </td>
                      <td style={{ padding: "0.95rem 1rem" }}>
                        <div style={{ fontWeight: 700, color: "var(--text)" }}>
                          {formatCustomerDisplayName(t.customer_name)}
                        </div>
                        <div style={{ fontSize: "0.74rem", color: succeeded ? "#059669" : "var(--muted)", marginTop: "0.15rem" }}>
                          {succeeded
                            ? "Biometric Verified & Settled"
                            : refunded
                              ? "Settled then Refunded"
                              : failed
                                ? getFriendlyStatusLabel(statusNorm)
                                : "Awaiting Customer Verification"}
                        </div>
                      </td>
                      <td style={{ padding: "0.95rem 1rem", fontFamily: "monospace", fontSize: "0.82rem", color: "var(--muted)" }}>
                        {formatTerminalDisplayId(t)}
                      </td>
                      <td
                        style={{
                          padding: "0.95rem 1rem",
                          textAlign: "right",
                          fontWeight: 800,
                          fontSize: "0.98rem",
                          color: succeeded ? "#059669" : failed ? "var(--muted)" : "var(--text)",
                        }}
                      >
                        {succeeded ? "+" : ""}₹{Number(t.amount_rupees || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td style={{ padding: "0.95rem 1rem", textAlign: "center" }}>
                        <Badge value={statusNorm} />
                      </td>
                      <td style={{ padding: "0.95rem 1rem", textAlign: "center" }}>
                        {t.receipt_number ? (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "0.35rem",
                              fontSize: "0.76rem",
                              color: "var(--text)",
                              fontFamily: "monospace",
                            }}
                          >
                            <FileText size={14} />
                            {t.receipt_number}
                          </span>
                        ) : (
                          <span style={{ color: "var(--muted)", fontSize: "0.8rem" }}>—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filtered.length > MERCHANT_TX_PAGE_SIZE && (
              <footer className="pagination" style={{ marginTop: "1rem" }}>
                <span>
                  Page {safePage} of {totalPages}
                </span>
                <div>
                  <Button
                    size="icon"
                    variant="outline"
                    aria-label="Previous page"
                    disabled={safePage <= 1}
                    onClick={() => setPage(safePage - 1)}
                  >
                    <ChevronLeft size={16} />
                  </Button>
                  <Button
                    size="icon"
                    variant="outline"
                    aria-label="Next page"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage(safePage + 1)}
                  >
                    <ChevronRight size={16} />
                  </Button>
                </div>
              </footer>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
