"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from "recharts";
import { BarChart3, Download, Calendar, ScanLine } from "lucide-react";
import { api } from "@/lib/api/client";
import { Badge, Empty, Failure, Loading, PageTitle } from "@/components/ui/common";
import { Button } from "@/components/ui/button";
import {
  buildTransactionsCsv,
  computeStoreMetrics,
  formatTerminalDisplayId,
  getISTDateKey,
  isCompletedPayment,
  isFailedPayment,
  isPendingPayment,
  isRefundedPayment,
  normalizePaymentStatus,
} from "./store-helpers";

type DatePreset = "today" | "7d" | "30d" | "all" | "custom";

function shiftISTDateKey(daysAgo: number): string {
  const dt = new Date(Date.now() - daysAgo * 86_400_000);
  return getISTDateKey(dt.toISOString());
}

export function MerchantReportsFeature() {
  const [preset, setPreset] = useState<DatePreset>("30d");
  const [customStart, setCustomStart] = useState<string>(() => shiftISTDateKey(7));
  const [customEnd, setCustomEnd] = useState<string>(() => shiftISTDateKey(0));

  const txQuery = useQuery({
    queryKey: ["merchantTransactions"],
    queryFn: () => api.merchantTransactions(),
    staleTime: 15000,
  });

  const allTxs = txQuery.data ?? [];

  const filteredTxs = useMemo(() => {
    const todayKey = shiftISTDateKey(0);
    const key7d = shiftISTDateKey(6);
    const key30d = shiftISTDateKey(29);

    return allTxs.filter((tx) => {
      const txKey = getISTDateKey(tx.created_at);
      if (!txKey) return preset === "all";
      if (preset === "today") return txKey === todayKey;
      if (preset === "7d") return txKey >= key7d && txKey <= todayKey;
      if (preset === "30d") return txKey >= key30d && txKey <= todayKey;
      if (preset === "custom") {
        if (customStart && txKey < customStart) return false;
        if (customEnd && txKey > customEnd) return false;
        return true;
      }
      return true;
    });
  }, [allTxs, preset, customStart, customEnd]);

  const metrics = useMemo(() => computeStoreMetrics(filteredTxs), [filteredTxs]);

  const dailyTrends = useMemo(() => {
    const byDate = new Map<
      string,
      { date: string; completedVolume: number; succeededCount: number; failedCount: number }
    >();

    for (const tx of filteredTxs) {
      const dateKey = getISTDateKey(tx.created_at) || "Unknown";
      const existing = byDate.get(dateKey) || {
        date: dateKey,
        completedVolume: 0,
        succeededCount: 0,
        failedCount: 0,
      };
      if (isCompletedPayment(tx)) {
        existing.completedVolume += Number(tx.amount_rupees) || 0;
        existing.succeededCount += 1;
      } else if (isFailedPayment(tx)) {
        existing.failedCount += 1;
      }
      byDate.set(dateKey, existing);
    }

    return Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        ...d,
        completedVolume: Number(d.completedVolume.toFixed(2)),
      }));
  }, [filteredTxs]);

  const statusBreakdown = useMemo(() => {
    const completed = filteredTxs.filter(isCompletedPayment);
    const pending = filteredTxs.filter(isPendingPayment);
    const failed = filteredTxs.filter((t) => normalizePaymentStatus(t.status) === "FAILED");
    const cancelled = filteredTxs.filter((t) => normalizePaymentStatus(t.status) === "CANCELLED");
    const expired = filteredTxs.filter((t) => normalizePaymentStatus(t.status) === "EXPIRED");
    const refunded = filteredTxs.filter(isRefundedPayment);

    return [
      { label: "Completed (SUCCEEDED)", badge: "SUCCEEDED", count: completed.length },
      { label: "Pending (CREATED / SCAN / AUTH)", badge: "AWAITING_SCAN", count: pending.length },
      { label: "Failed", badge: "FAILED", count: failed.length },
      { label: "Cancelled", badge: "CANCELLED", count: cancelled.length },
      { label: "Expired", badge: "EXPIRED", count: expired.length },
      { label: "Refunded", badge: "REFUNDED", count: refunded.length },
    ];
  }, [filteredTxs]);

  const terminalPerformance = useMemo(() => {
    const byTerminal = new Map<
      string,
      { terminalId: string; succeededCount: number; completedValue: number; failedCount: number; pendingCount: number }
    >();

    for (const tx of filteredTxs) {
      const tid = formatTerminalDisplayId(tx);
      const entry = byTerminal.get(tid) || {
        terminalId: tid,
        succeededCount: 0,
        completedValue: 0,
        failedCount: 0,
        pendingCount: 0,
      };
      if (isCompletedPayment(tx)) {
        entry.succeededCount += 1;
        entry.completedValue += Number(tx.amount_rupees) || 0;
      } else if (isPendingPayment(tx)) {
        entry.pendingCount += 1;
      } else if (isFailedPayment(tx)) {
        entry.failedCount += 1;
      }
      byTerminal.set(tid, entry);
    }

    return Array.from(byTerminal.values()).sort((a, b) => b.completedValue - a.completedValue);
  }, [filteredTxs]);

  function handleExportCsv() {
    if (filteredTxs.length === 0) return;
    const csv = buildTransactionsCsv(filteredTxs);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `facepay-store-report-${preset}-${shiftISTDateKey(0)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ display: "grid", gap: "1.5rem" }}>
      <PageTitle
        tag="Business Insights"
        title="Reports & Analytics"
        subtitle="Historical checkout performance, daily payment volume trends, status mix, and per-terminal throughput."
      >
        <Button
          type="button"
          variant="outline"
          onClick={handleExportCsv}
          disabled={filteredTxs.length === 0}
        >
          <Download size={15} />
          Export CSV ({filteredTxs.length})
        </Button>
      </PageTitle>

      {/* Date Filter Bar */}
      <div
        className="fintech-card"
        style={{
          padding: "1rem 1.25rem",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.75rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <Calendar size={16} style={{ color: "#0d9488" }} />
          <span style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--muted)", marginRight: "0.25rem" }}>
            Period (IST):
          </span>
          {(
            [
              ["today", "Today"],
              ["7d", "Last 7 Days"],
              ["30d", "Last 30 Days"],
              ["all", "All Loaded"],
              ["custom", "Custom Range"],
            ] as const
          ).map(([id, label]) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant={preset === id ? "default" : "outline"}
              onClick={() => setPreset(id)}
            >
              {label}
            </Button>
          ))}
        </div>

        {preset === "custom" && (
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <input
              type="date"
              aria-label="Report start date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              style={{
                padding: "0.4rem 0.6rem",
                borderRadius: "0.45rem",
                border: "1px solid var(--line)",
                background: "var(--panel)",
                color: "var(--text)",
                fontSize: "0.82rem",
              }}
            />
            <span style={{ fontSize: "0.8rem", color: "var(--muted)" }}>to</span>
            <input
              type="date"
              aria-label="Report end date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              style={{
                padding: "0.4rem 0.6rem",
                borderRadius: "0.45rem",
                border: "1px solid var(--line)",
                background: "var(--panel)",
                color: "var(--text)",
                fontSize: "0.82rem",
              }}
            />
          </div>
        )}
      </div>

      {txQuery.isPending ? (
        <Loading label="Calculating merchant analytics…" />
      ) : txQuery.isError ? (
        <Failure error={txQuery.error} retry={() => void txQuery.refetch()} />
      ) : filteredTxs.length === 0 ? (
        <div className="fintech-card" style={{ padding: "2.5rem 1.5rem" }}>
          <Empty>No transactions for this period.</Empty>
        </div>
      ) : (
        <>
          {/* Section A: Payment Performance KPIs */}
          <div className="grid-4" style={{ gap: "1.25rem" }}>
            <div className="fintech-card">
              <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
                Total Successful Value
              </div>
              <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "#059669", marginTop: "0.35rem" }}>
                ₹{metrics.completedValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.3rem" }}>
                Confirmed SUCCEEDED settlements only
              </div>
            </div>

            <div className="fintech-card">
              <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
                Successful Transactions
              </div>
              <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text)", marginTop: "0.35rem" }}>
                {metrics.completedCount}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.3rem" }}>
                Failed / Cancelled / Expired: {metrics.failedTotalCount}
              </div>
            </div>

            <div className="fintech-card">
              <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
                Average Ticket Value
              </div>
              <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text)", marginTop: "0.35rem" }}>
                {metrics.averageCompletedValue !== null
                  ? `₹${metrics.averageCompletedValue.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
                  : "—"}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.3rem" }}>
                Across completed checkouts
              </div>
            </div>

            <div className="fintech-card">
              <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
                Checkout Success Rate
              </div>
              <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "#0d9488", marginTop: "0.35rem" }}>
                {metrics.authorizationRatePct !== null ? `${metrics.authorizationRatePct}%` : "—"}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.3rem" }}>
                Excludes pending requests ({metrics.pendingCount})
              </div>
            </div>
          </div>

          {/* Section B: Recharts Payment Trends */}
          <div className="pos-two-col">
            <div className="fintech-card" style={{ padding: "1.5rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem" }}>
                <BarChart3 size={18} style={{ color: "#059669" }} />
                <h2 style={{ fontSize: "1.02rem", fontWeight: 700, margin: 0, color: "var(--text)" }}>
                  Daily Completed Payment Volume (INR)
                </h2>
              </div>
              <div style={{ width: "100%", height: 240 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyTrends}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(value) => [`₹${Number(value ?? 0).toLocaleString("en-IN")}`, "Completed Volume"]} />
                    <Bar dataKey="completedVolume" name="Completed Volume (INR)" fill="#0d9488" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="fintech-card" style={{ padding: "1.5rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem" }}>
                <BarChart3 size={18} style={{ color: "#7c3aed" }} />
                <h2 style={{ fontSize: "1.02rem", fontWeight: 700, margin: 0, color: "var(--text)" }}>
                  Succeeded vs. Failed / Cancelled Count
                </h2>
              </div>
              <div style={{ width: "100%", height: 240 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyTrends}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="succeededCount" name="Succeeded" fill="#10b981" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="failedCount" name="Failed / Cancelled / Expired" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Sections C & D: Transaction Breakdown & Terminal Performance */}
          <div className="pos-two-col">
            <div className="fintech-card" style={{ padding: "1.5rem" }}>
              <h2 style={{ fontSize: "1.02rem", fontWeight: 700, margin: "0 0 1rem", color: "var(--text)" }}>
                Transaction Status Breakdown
              </h2>
              <div style={{ display: "grid", gap: "0.65rem" }}>
                {statusBreakdown.map((item) => (
                  <div
                    key={item.badge}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "0.65rem 0.85rem",
                      borderRadius: "0.5rem",
                      background: "var(--hover)",
                      border: "1px solid var(--line)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
                      <Badge value={item.badge} />
                      <span style={{ fontSize: "0.86rem", fontWeight: 600 }}>{item.label}</span>
                    </div>
                    <strong style={{ fontSize: "0.95rem" }}>{item.count}</strong>
                  </div>
                ))}
              </div>
            </div>

            <div className="fintech-card" style={{ padding: "1.5rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem" }}>
                <ScanLine size={18} style={{ color: "#0d9488" }} />
                <h2 style={{ fontSize: "1.02rem", fontWeight: 700, margin: 0, color: "var(--text)" }}>
                  Terminal Performance
                </h2>
              </div>
              {terminalPerformance.length === 0 ? (
                <Empty>No terminal activity for this period.</Empty>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Terminal ID</th>
                        <th>Succeeded</th>
                        <th>Completed Value</th>
                        <th>Pending</th>
                        <th>Failed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {terminalPerformance.map((term) => (
                        <tr key={term.terminalId}>
                          <td style={{ fontFamily: "monospace", fontWeight: 700 }}>{term.terminalId}</td>
                          <td>{term.succeededCount}</td>
                          <td style={{ fontWeight: 700, color: "#059669" }}>
                            ₹{term.completedValue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </td>
                          <td>{term.pendingCount}</td>
                          <td>{term.failedCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <p style={{ margin: 0, fontSize: "0.75rem", color: "var(--muted)" }}>
            Reporting window reflects up to the latest 50 payment sessions returned by the merchant ledger API.
          </p>
        </>
      )}
    </div>
  );
}
