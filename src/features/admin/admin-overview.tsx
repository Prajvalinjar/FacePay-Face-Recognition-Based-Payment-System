"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Users,
  Store,
  Activity,
  IndianRupee,
  ShieldCheck,
  MonitorSmartphone,
  RefreshCw,
  ArrowRight,
  Clock,
} from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { api } from "@/lib/api/client";
import { Badge, Failure, Loading } from "@/components/ui/common";

function StatusDot({ ok }: { ok: boolean }) {
  return (
    <span
      style={{
        width: "8px",
        height: "8px",
        borderRadius: "50%",
        background: ok ? "#10b981" : "#f59e0b",
        display: "inline-block",
        flexShrink: 0,
      }}
    />
  );
}

export function AdminOverviewFeature() {
  const [selectedDate, setSelectedDate] = useState<string>("");

  const overviewQuery = useQuery({
    queryKey: ["adminOverview", selectedDate || "today"],
    queryFn: () => api.adminOverview(selectedDate || undefined),
    staleTime: 30_000,
  });

  if (overviewQuery.isLoading) {
    return <Loading label="Loading platform telemetry..." />;
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <Failure
        error={
          overviewQuery.error ?? "Could not load admin dashboard telemetry."
        }
        retry={() => void overviewQuery.refetch()}
      />
    );
  }

  const d = overviewQuery.data;
  const health = d.system_health;
  const apiHealthy = health.api_status.toLowerCase() === "healthy";
  const dbConnected = health.database_status.toLowerCase() === "connected";
  const allCoreHealthy = apiHealthy && dbConnected;

  const merchantSummary =
    d.active_merchant_names.length > 0
      ? d.active_merchant_names.slice(0, 2).join(", ") +
        (d.active_merchant_names.length > 2
          ? ` +${d.active_merchant_names.length - 2} more`
          : "")
      : "No active merchants";

  const metrics = [
    {
      label: "Total Registered Users",
      value: d.total_registered_users.toLocaleString("en-IN"),
      sub:
        d.pending_users > 0
          ? `${d.active_users} active · ${d.pending_users} pending`
          : `${d.active_users} active accounts`,
      color: "#6366f1",
      bg: "#eef2ff",
      Icon: Users,
    },
    {
      label: "Active Merchants",
      value: d.active_merchants.toLocaleString("en-IN"),
      sub:
        d.pending_store_approvals > 0
          ? `${merchantSummary} · ${d.pending_store_approvals} pending`
          : merchantSummary,
      color: "#8b5cf6",
      bg: "#f5f3ff",
      Icon: Store,
    },
    {
      label: `Transactions (${d.selected_date})`,
      value: d.transactions_today.toLocaleString("en-IN"),
      sub:
        d.transactions_today > 0
          ? `${d.transactions_cleared} cleared`
          : "No transactions recorded",
      color: "#10b981",
      bg: "#ecfdf5",
      Icon: Activity,
    },
    {
      label: "Transaction Volume (Demo)",
      value: `₹${d.transactions_volume_rupees.toLocaleString("en-IN", {
        maximumFractionDigits: 2,
      })}`,
      sub: `All-time settled: ₹${d.total_settled_volume_rupees.toLocaleString("en-IN", {
        maximumFractionDigits: 0,
      })} (Demo)`,
      color: "#059669",
      bg: "#d1fae5",
      Icon: IndianRupee,
    },
    {
      label: "Biometric Match Rate",
      value:
        d.biometric_match_rate_pct !== null
          ? `${d.biometric_match_rate_pct}%`
          : "No data available",
      sub:
        d.total_identification_attempts > 0
          ? `${d.matched_identifications} / ${d.total_identification_attempts} scans matched`
          : "No scans recorded yet",
      color: "#0ea5e9",
      bg: "#e0f2fe",
      Icon: ShieldCheck,
    },
    {
      label: "Active POS Devices",
      value: d.active_pos_devices.toLocaleString("en-IN"),
      sub:
        d.active_pos_devices > 0
          ? `${d.online_pos_devices} active & ready`
          : "No terminals registered",
      color: "#f59e0b",
      bg: "#fef3c7",
      Icon: MonitorSmartphone,
    },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      {/* Hero Banner */}
      <div
        style={{
          background:
            "linear-gradient(135deg, #0f172a 0%, #1e1b4b 55%, #312e81 100%)",
          color: "white",
          padding: "1.75rem 2rem",
          borderRadius: "1rem",
          boxShadow: "0 14px 30px -10px rgba(30, 27, 75, 0.45)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "1rem",
        }}
      >
        <div>
          <span
            style={{
              fontSize: "0.72rem",
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.1em",
              color: "#a5b4fc",
            }}
          >
            Platform Governance & Live Telemetry
          </span>
          <h1 style={{ margin: "0.25rem 0 0", fontSize: "1.6rem", fontWeight: 800 }}>
            FacePay Platform Command Center
          </h1>
          <p style={{ margin: "0.35rem 0 0", fontSize: "0.88rem", color: "#cbd5e1" }}>
            Database-backed biometric ledger metrics and health monitoring (Academic Demo Data)
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              background: "rgba(255,255,255,0.1)",
              padding: "0.5rem 0.9rem",
              borderRadius: "999px",
              fontSize: "0.8rem",
              fontWeight: 600,
            }}
          >
            <StatusDot ok={allCoreHealthy} />
            {allCoreHealthy
              ? "API HEALTHY · DB CONNECTED"
              : `API ${health.api_status.toUpperCase()} · DB ${health.database_status.toUpperCase()}`}
          </div>

          <button
            type="button"
            className="btn ghost"
            style={{ color: "#e2e8f0", borderColor: "rgba(255,255,255,0.22)" }}
            onClick={() => void overviewQuery.refetch()}
            disabled={overviewQuery.isFetching}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {/* KPI Metrics Grid */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: "1rem",
        }}
      >
        {metrics.map((m) => (
          <div
            key={m.label}
            className="card"
            style={{ padding: "1.15rem", display: "flex", flexDirection: "column", gap: "0.45rem" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
              <span style={{ fontSize: "0.78rem", color: "var(--muted)", fontWeight: 600 }}>
                {m.label}
              </span>
              <div style={{ padding: "0.35rem", borderRadius: "0.5rem", background: m.bg, color: m.color }}>
                <m.Icon size={15} />
              </div>
            </div>
            <div style={{ fontSize: "1.55rem", fontWeight: 800, letterSpacing: "-0.02em" }}>
              {m.value}
            </div>
            <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>{m.sub}</div>
          </div>
        ))}
      </div>

      {/* Main Analytics Split */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: "1.25rem",
        }}
      >
        {/* Hourly Volume Chart */}
        <div className="card" style={{ padding: "1.35rem", gridColumn: "span 1" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              gap: "0.75rem",
              flexWrap: "wrap",
              marginBottom: "1rem",
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 700 }}>
                Hourly Retail Volume (₹ INR · Demo)
              </h3>
              <p style={{ margin: "0.2rem 0 0", fontSize: "0.8rem", color: "var(--muted)" }}>
                Cleared transaction volume in IST for {d.selected_date}
              </p>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <input
                type="date"
                aria-label="Filter telemetry date"
                value={selectedDate || d.selected_date}
                onChange={(e) => setSelectedDate(e.target.value)}
                style={{
                  fontSize: "0.8rem",
                  padding: "0.35rem 0.55rem",
                  borderRadius: "0.5rem",
                  border: "1px solid var(--line)",
                  background: "var(--surface)",
                }}
              />
              {d.has_hourly_transactions && d.peak_hour_label && (
                <div
                  style={{
                    fontSize: "0.74rem",
                    background: "var(--surface-muted)",
                    color: "var(--accent)",
                    padding: "0.3rem 0.65rem",
                    borderRadius: "999px",
                    fontWeight: 700,
                  }}
                >
                  Peak: {d.peak_hour_label}
                </div>
              )}
            </div>
          </div>

          {!d.has_hourly_transactions || d.hourly_volume.length === 0 ? (
            <div
              style={{
                height: "230px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: "0.75rem",
                border: "1px dashed var(--line)",
                color: "var(--muted)",
                fontSize: "0.88rem",
              }}
            >
              No transactions recorded for {d.selected_date}.
            </div>
          ) : (
            <div style={{ width: "100%", height: "230px" }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={d.hourly_volume} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="adminVolumeGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#7c3aed" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#7c3aed" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                  <XAxis dataKey="hour" tick={{ fontSize: 11, fill: "#64748b" }} />
                  <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
                  <Tooltip
                    formatter={(val) => [`₹${Number(val || 0).toLocaleString("en-IN")} (Demo)`, "Cleared Volume"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="amount_rupees"
                    stroke="#7c3aed"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#adminVolumeGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* System Health & Biometric Readiness */}
        <div className="card" style={{ padding: "1.35rem", display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 700 }}>
              System Health & Readiness
            </h3>
            <p style={{ margin: "0.2rem 0 0", fontSize: "0.8rem", color: "var(--muted)" }}>
              Live runtime telemetry, biometric pipeline, and review queues
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
            {[
              {
                label: "FastAPI Backend",
                ok: apiHealthy,
                value: health.api_status,
              },
              {
                label: "Primary Database",
                ok: dbConnected,
                value: health.database_status,
              },
              {
                label: "Face Detection & Matching",
                ok: health.scrfd_available && health.arcface_available,
                value:
                  health.scrfd_available && health.arcface_available
                    ? "SCRFD + ArcFace Ready"
                    : "Engine Degraded",
              },
              {
                label: "Anti-Spoofing PAD",
                ok: health.pad_ensemble_ready,
                value: health.pad_ensemble_ready
                  ? "MiniFASNet Ensemble Ready"
                  : "Partial / Offline",
              },
            ].map((row) => (
              <div
                key={row.label}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "0.6rem 0.85rem",
                  borderRadius: "0.65rem",
                  background: "var(--surface-muted)",
                  border: "1px solid var(--line)",
                  fontSize: "0.84rem",
                }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 600 }}>
                  <StatusDot ok={row.ok} />
                  {row.label}
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <span className="muted" style={{ fontSize: "0.78rem" }}>{row.value}</span>
                  <Badge value={row.ok ? "Ready" : "Failed"} />
                </span>
              </div>
            ))}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.65rem", marginTop: "0.25rem" }}>
            <Link
              href="/admin/enrollment-reviews"
              style={{
                padding: "0.7rem 0.8rem",
                borderRadius: "0.65rem",
                border: "1px solid var(--line)",
                textDecoration: "none",
                color: "inherit",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <div style={{ fontSize: "0.74rem", color: "var(--muted)" }}>Biometric Queue</div>
                <div style={{ fontWeight: 800, fontSize: "1.05rem" }}>
                  {health.pending_biometric_reviews} pending
                </div>
              </div>
              <ArrowRight size={15} className="muted" />
            </Link>

            <Link
              href="/admin/stores"
              style={{
                padding: "0.7rem 0.8rem",
                borderRadius: "0.65rem",
                border: "1px solid var(--line)",
                textDecoration: "none",
                color: "inherit",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <div style={{ fontSize: "0.74rem", color: "var(--muted)" }}>Store Queue</div>
                <div style={{ fontWeight: 800, fontSize: "1.05rem" }}>
                  {health.pending_store_approvals} pending
                </div>
              </div>
              <ArrowRight size={15} className="muted" />
            </Link>
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "0.74rem",
              color: "var(--muted)",
              marginTop: "auto",
            }}
          >
            <span>Env: {health.environment}</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
              <Clock size={12} />{" "}
              {new Date(health.checked_at).toLocaleTimeString("en-IN", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })}
            </span>
          </div>
        </div>
      </div>

      {/* Recent Platform Activity */}
      <div className="card" style={{ padding: "1.35rem" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.75rem",
            marginBottom: "0.9rem",
            flexWrap: "wrap",
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 700 }}>
              Recent Platform Activity
            </h3>
            <p style={{ margin: "0.2rem 0 0", fontSize: "0.8rem", color: "var(--muted)" }}>
              Latest persisted demo transactions, biometric reviews, store registrations, and admin events
            </p>
          </div>
          <Link href="/admin/audit" className="btn ghost">
            View Audit Logs
          </Link>
        </div>

        {d.recent_activity.length === 0 ? (
          <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
            No recent platform activity recorded yet.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
            {d.recent_activity.map((item) => (
              <div
                key={item.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "1rem",
                  padding: "0.7rem 0.9rem",
                  borderRadius: "0.65rem",
                  background: "var(--surface-muted)",
                  border: "1px solid var(--line)",
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>{item.title}</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {item.detail}
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
                  <Badge value={item.status} />
                  <span className="muted" style={{ fontSize: "0.76rem", whiteSpace: "nowrap" }}>
                    {item.timestamp
                      ? new Date(item.timestamp).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "—"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
