"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CreditCard,
  CheckCircle2,
  AlertCircle,
  Clock,
  RefreshCw,
  ScanLine,
  ArrowRight,
  History,
  BarChart3,
  ShieldCheck,
  Camera,
  Server,
} from "lucide-react";
import { api } from "@/lib/api/client";
import { Badge, Loading } from "@/components/ui/common";
import { Button } from "@/components/ui/button";
import {
  checkBrowserCameraStatus,
  computeStoreMetrics,
  formatCustomerDisplayName,
  formatPaymentReference,
  formatTerminalDisplayId,
  formatTimeIST,
  isCompletedPayment,
  type BrowserCameraCheckResult,
} from "./store-helpers";

interface HealthProbeResult {
  reachable: boolean;
  label: string;
  checkedAt: string;
}

async function fetchServiceHealth(): Promise<HealthProbeResult> {
  const checkedAt = new Date().toISOString();
  try {
    const res = await fetch("/api/health?deep=true", { cache: "no-store" });
    const data = (await res.json().catch(() => ({}))) as {
      status?: string;
      backend_reachable?: boolean | null;
      mock_mode?: boolean;
      backend_status?: string;
    };
    const backendOk = data.mock_mode ? res.ok : data.backend_reachable === true && res.ok;
    return {
      reachable: backendOk,
      label: backendOk
        ? data.mock_mode
          ? "Connected (Simulated API)"
          : "Connected"
        : data.backend_status
          ? `Unavailable (${data.backend_status})`
          : "Unavailable",
      checkedAt,
    };
  } catch {
    return {
      reachable: false,
      label: "Unavailable",
      checkedAt,
    };
  }
}

export function MerchantOverviewFeature() {
  const [cameraStatus, setCameraStatus] = useState<BrowserCameraCheckResult>({
    state: "Permission Required",
    detail: "Checking browser camera support…",
    deviceCount: null,
  });
  const [lastManualCheckAt, setLastManualCheckAt] = useState<string | null>(null);

  const transactionsQuery = useQuery({
    queryKey: ["merchantTransactions"],
    queryFn: () => api.merchantTransactions(),
    staleTime: 15_000,
    refetchInterval: 10000,
  });

  const devicesQuery = useQuery({
    queryKey: ["merchantDevices"],
    queryFn: () => api.merchantDevices(),
    staleTime: 30_000,
  });

  const healthQuery = useQuery({
    queryKey: ["storeServiceHealth"],
    queryFn: fetchServiceHealth,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const refreshCameraCheck = useCallback(async () => {
    const res = await checkBrowserCameraStatus();
    setCameraStatus(res);
  }, []);

  useEffect(() => {
    void refreshCameraCheck();
  }, [refreshCameraCheck]);

  const handleCheckServiceStatus = useCallback(async () => {
    await Promise.all([
      healthQuery.refetch(),
      devicesQuery.refetch(),
      transactionsQuery.refetch(),
      refreshCameraCheck(),
    ]);
    setLastManualCheckAt(new Date().toISOString());
  }, [healthQuery, devicesQuery, transactionsQuery, refreshCameraCheck]);

  const transactions = transactionsQuery.data ?? [];
  const metrics = computeStoreMetrics(transactions);
  const recentSucceeded = transactions.filter(isCompletedPayment).slice(0, 6);

  const stores = devicesQuery.data?.stores ?? [];
  const devices = devicesQuery.data?.devices ?? [];
  const activeDevices = devices.filter((d) => (d.status || "").toLowerCase() === "active");
  const primaryStore = stores[0] ?? null;
  const primaryTerminal = activeDevices[0] ?? devices[0] ?? null;

  const apiConnected = healthQuery.data?.reachable ?? false;
  const apiStatusLabel = healthQuery.isPending
    ? "Checking…"
    : healthQuery.isError
      ? "Unavailable"
      : healthQuery.data?.label || "Unavailable";

  const paymentProcessingReady = apiConnected && activeDevices.length > 0;
  const lastRefreshIso =
    lastManualCheckAt ||
    healthQuery.data?.checkedAt ||
    (transactionsQuery.dataUpdatedAt
      ? new Date(transactionsQuery.dataUpdatedAt).toISOString()
      : null);

  return (
    <div style={{ display: "grid", gap: "1.5rem" }}>
      {/* Store Banner */}
      <div
        className="hero-banner"
        style={{
          background: "linear-gradient(135deg, #0b1120 0%, #064e3b 50%, #047857 100%)",
          borderRadius: "1.25rem",
          padding: "1.75rem 2rem",
          color: "#ffffff",
          boxShadow: "0 10px 25px -5px rgba(4, 120, 87, 0.25)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "1.25rem",
          border: "1px solid rgba(255, 255, 255, 0.1)",
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", marginBottom: "0.35rem", flexWrap: "wrap" }}>
            <span
              style={{
                fontSize: "0.72rem",
                fontWeight: 700,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "#a7f3d0",
              }}
            >
              FacePay Store Operations
            </span>
            <span
              style={{
                background: "rgba(255,255,255,0.16)",
                padding: "2px 10px",
                borderRadius: "9999px",
                fontSize: "0.7rem",
                fontWeight: 700,
              }}
            >
              {devicesQuery.isPending
                ? "Checking Terminals…"
                : activeDevices.length > 0
                  ? `${activeDevices.length} Active POS Terminal${activeDevices.length === 1 ? "" : "s"}`
                  : "No Active POS Terminal"}
            </span>
          </div>
          <h1
            style={{
              fontSize: "clamp(1.45rem, 3.2vw, 2rem)",
              fontWeight: 800,
              margin: "0.2rem 0 0.35rem",
              letterSpacing: "-0.01em",
            }}
          >
            {primaryStore?.name || "Store Operations Dashboard"}
          </h1>
          <p style={{ margin: 0, fontSize: "0.85rem", color: "#d1fae5" }}>
            {primaryTerminal
              ? `Primary terminal: ${primaryTerminal.name} (${primaryTerminal.id})`
              : "Register an active POS terminal to start contactless customer checkouts."}
          </p>
        </div>

        <div>
          <Link
            href="/store/payments"
            style={{
              padding: "0.75rem 1.4rem",
              background: "#ffffff",
              color: "#065f46",
              borderRadius: "0.55rem",
              fontWeight: 700,
              fontSize: "0.92rem",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.5rem",
              textDecoration: "none",
              boxShadow: "0 2px 8px rgba(0,0,0,0.16)",
            }}
          >
            <CreditCard size={17} />
            <span>Quick Checkout</span>
          </Link>
        </div>
      </div>

      {/* Store KPI Cards (Derived exclusively from real backend transactions) */}
      <div className="grid-4" style={{ gap: "1.25rem" }}>
        <div className="fintech-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem" }}>
              <span style={{ fontSize: "0.76rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                Today&apos;s Completed Value
              </span>
              <div
                style={{
                  width: "32px",
                  height: "32px",
                  borderRadius: "8px",
                  background: "rgba(16, 185, 129, 0.12)",
                  color: "#059669",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <CreditCard size={17} />
              </div>
            </div>
            <div style={{ fontSize: "1.8rem", fontWeight: 800, color: "var(--text)", letterSpacing: "-0.02em" }}>
              {transactionsQuery.isPending
                ? "…"
                : `₹${metrics.todayCompletedValue.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`}
            </div>
          </div>
          <div style={{ fontSize: "0.75rem", color: "#059669", fontWeight: 600, marginTop: "0.5rem" }}>
            {transactionsQuery.isPending
              ? "Loading today's total"
              : `${metrics.todayCompletedCount} succeeded checkout${metrics.todayCompletedCount === 1 ? "" : "s"} today (IST)`}
          </div>
        </div>

        <div className="fintech-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem" }}>
              <span style={{ fontSize: "0.76rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                Today&apos;s Successful Payments
              </span>
              <div
                style={{
                  width: "32px",
                  height: "32px",
                  borderRadius: "8px",
                  background: "rgba(16, 185, 129, 0.12)",
                  color: "#059669",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <CheckCircle2 size={17} />
              </div>
            </div>
            <div style={{ fontSize: "1.8rem", fontWeight: 800, color: "#059669", letterSpacing: "-0.02em" }}>
              {transactionsQuery.isPending ? "…" : metrics.todayCompletedCount}
            </div>
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.5rem" }}>
            {metrics.completedCount} total completed in last {metrics.totalLoaded} sessions
          </div>
        </div>

        <div className="fintech-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem" }}>
              <span style={{ fontSize: "0.76rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                Pending Payment Requests
              </span>
              <div
                style={{
                  width: "32px",
                  height: "32px",
                  borderRadius: "8px",
                  background: "rgba(245, 158, 11, 0.14)",
                  color: "#d97706",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Clock size={17} />
              </div>
            </div>
            <div style={{ fontSize: "1.8rem", fontWeight: 800, color: "var(--text)", letterSpacing: "-0.02em" }}>
              {transactionsQuery.isPending ? "…" : metrics.pendingCount}
            </div>
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.5rem" }}>
            Awaiting face scan or authorization
          </div>
        </div>

        <div className="fintech-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem" }}>
              <span style={{ fontSize: "0.76rem", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                Failed / Cancelled
              </span>
              <div
                style={{
                  width: "32px",
                  height: "32px",
                  borderRadius: "8px",
                  background: "rgba(239, 68, 68, 0.12)",
                  color: "#dc2626",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <AlertCircle size={17} />
              </div>
            </div>
            <div style={{ fontSize: "1.8rem", fontWeight: 800, color: "var(--text)", letterSpacing: "-0.02em" }}>
              {transactionsQuery.isPending ? "…" : metrics.failedTotalCount}
            </div>
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", fontWeight: 600, marginTop: "0.5rem" }}>
            {metrics.authorizationRatePct !== null
              ? `Authorization rate: ${metrics.authorizationRatePct}%`
              : "Authorization rate: No resolved checkouts yet"}
          </div>
        </div>
      </div>

      {/* Functional Quick Actions */}
      <div
        className="fintech-card"
        style={{
          padding: "1.1rem 1.4rem",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "0.9rem",
        }}
      >
        <strong style={{ fontSize: "0.9rem", color: "var(--text)" }}>Quick Actions</strong>
        <div style={{ display: "flex", gap: "0.7rem", flexWrap: "wrap" }}>
          <Button asChild size="sm" style={{ background: "#0d9488", color: "#fff" }}>
            <Link href="/store/payments">
              <CreditCard size={14} />
              Quick Checkout
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/store/transactions">
              <History size={14} />
              View Transactions
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/store/reports">
              <BarChart3 size={14} />
              View Reports
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/store/devices">
              <ScanLine size={14} />
              Manage POS Terminals
            </Link>
          </Button>
        </div>
      </div>

      {/* Split Grid: Recent Successful Payments & FacePay POS & Service Status */}
      <div className="pos-two-col">
        {/* Recent Successful Payments */}
        <div className="fintech-card" style={{ padding: "1.5rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.15rem", gap: "0.75rem", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <ShieldCheck size={18} style={{ color: "#059669" }} />
              <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0, color: "var(--text)" }}>
                Recent Successful Payments
              </h2>
            </div>
            <Link
              href="/store/transactions"
              style={{
                fontSize: "0.8rem",
                color: "#059669",
                fontWeight: 700,
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
              }}
            >
              <span>View All Transactions</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          {transactionsQuery.isPending ? (
            <Loading label="Loading recent confirmed payments…" />
          ) : transactionsQuery.isError ? (
            <div style={{ padding: "1rem", borderRadius: "0.6rem", background: "rgba(239,68,68,0.08)", color: "#dc2626", fontSize: "0.85rem" }}>
              Could not load store transactions. Use &quot;Check Service Status&quot; to retry.
            </div>
          ) : recentSucceeded.length === 0 ? (
            <div
              style={{
                padding: "2rem 1rem",
                borderRadius: "0.75rem",
                border: "1px dashed var(--line)",
                textAlign: "center",
                color: "var(--muted)",
                fontSize: "0.88rem",
              }}
            >
              No confirmed payments yet. Pending, failed, or cancelled sessions are excluded from this feed.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              {recentSucceeded.map((p) => (
                <div
                  key={p.id}
                  style={{
                    padding: "0.85rem 1rem",
                    borderRadius: "0.65rem",
                    background: "var(--hover)",
                    border: "1px solid var(--line)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.75rem",
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0 }}>
                    <div
                      style={{
                        width: "34px",
                        height: "34px",
                        borderRadius: "50%",
                        background: "rgba(5, 150, 105, 0.12)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: "#059669",
                        flexShrink: 0,
                      }}
                    >
                      <CheckCircle2 size={18} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--text)" }}>
                        {formatCustomerDisplayName(p.customer_name)}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)", fontFamily: "monospace", wordBreak: "break-all" }}>
                        {formatPaymentReference(p)} • {formatTerminalDisplayId(p)}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginLeft: "auto" }}>
                    <Badge value={p.status || "SUCCEEDED"} />
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: "1rem", fontWeight: 800, color: "#059669" }}>
                        +₹{Number(p.amount_rupees).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div style={{ fontSize: "0.72rem", color: "var(--muted)" }}>
                        {formatTimeIST(p.created_at)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* FacePay POS & Service Status */}
        <div className="fintech-card" style={{ padding: "1.5rem", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.15rem", gap: "0.5rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <Server size={17} style={{ color: "#0d9488" }} />
                <span style={{ fontSize: "0.82rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--text)" }}>
                  FacePay POS &amp; Service Status
                </span>
              </div>
              <Badge value={paymentProcessingReady ? "Ready" : "Unavailable"} />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.8rem", fontSize: "0.84rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", borderBottom: "1px solid var(--line)", paddingBottom: "0.5rem" }}>
                <span style={{ color: "var(--muted)" }}>API Connection</span>
                <span style={{ fontWeight: 700, color: apiConnected ? "#059669" : "#d97706" }}>
                  {apiStatusLabel}
                </span>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", borderBottom: "1px solid var(--line)", paddingBottom: "0.5rem" }}>
                <span style={{ color: "var(--muted)" }}>POS Terminal Status</span>
                <span style={{ fontWeight: 700, color: activeDevices.length > 0 ? "#059669" : "#d97706" }}>
                  {devicesQuery.isPending
                    ? "Checking…"
                    : activeDevices.length > 0
                      ? `Registered (${activeDevices.length} Active)`
                      : "Inactive / Unregistered"}
                </span>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", borderBottom: "1px solid var(--line)", paddingBottom: "0.5rem" }}>
                <span style={{ color: "var(--muted)" }}>Primary Terminal ID</span>
                <span style={{ fontWeight: 700, fontFamily: "monospace", color: "var(--text)" }}>
                  {primaryTerminal?.id || "Not assigned"}
                </span>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", borderBottom: "1px solid var(--line)", paddingBottom: "0.5rem" }}>
                <span style={{ color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                  <Camera size={14} /> Camera Access
                </span>
                <span
                  title={cameraStatus.detail}
                  style={{
                    fontWeight: 700,
                    color:
                      cameraStatus.state === "Available"
                        ? "#059669"
                        : cameraStatus.state === "Permission Required"
                          ? "#d97706"
                          : "#dc2626",
                  }}
                >
                  {cameraStatus.state}
                </span>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", borderBottom: "1px solid var(--line)", paddingBottom: "0.5rem" }}>
                <span style={{ color: "var(--muted)" }}>Payment Processing</span>
                <span style={{ fontWeight: 700, color: paymentProcessingReady ? "#059669" : "#d97706" }}>
                  {paymentProcessingReady ? "Available" : "Unavailable"}
                </span>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                <span style={{ color: "var(--muted)" }}>Last Refresh (IST)</span>
                <span style={{ fontFamily: "monospace", color: "var(--muted)", fontSize: "0.78rem" }}>
                  {lastRefreshIso ? formatTimeIST(lastRefreshIso) : "—"}
                </span>
              </div>
            </div>

            {!devicesQuery.isPending && activeDevices.length === 0 && (
              <div
                style={{
                  marginTop: "0.9rem",
                  padding: "0.65rem 0.8rem",
                  borderRadius: "0.5rem",
                  background: "rgba(245, 158, 11, 0.1)",
                  border: "1px solid rgba(245, 158, 11, 0.3)",
                  color: "#92400e",
                  fontSize: "0.78rem",
                }}
              >
                Operational alert: Register or activate a POS terminal under POS Terminals before scanning customers.
              </div>
            )}
          </div>

          <div style={{ marginTop: "1.25rem" }}>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleCheckServiceStatus()}
              disabled={healthQuery.isFetching || devicesQuery.isFetching}
              style={{ width: "100%", borderColor: "var(--line)" }}
            >
              <RefreshCw size={15} />
              {healthQuery.isFetching || devicesQuery.isFetching
                ? "Checking Service Status…"
                : "Check Service Status"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
