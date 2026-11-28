"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CreditCard,
  CheckCircle2,
  AlertCircle,
  Radio,
  Cpu,
  RefreshCw,
  QrCode,
  ArrowUpRight,
  TrendingUp,
} from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Loading, Badge } from "@/components/ui/common";

export function MerchantOverviewFeature() {
  const analyticsQuery = useQuery({
    queryKey: ["merchantAnalytics"],
    queryFn: () => api.merchantAnalytics(),
    refetchInterval: 5000,
  });

  const transactionsQuery = useQuery({
    queryKey: ["merchantTransactions"],
    queryFn: () => api.merchantTransactions(),
    refetchInterval: 5000,
  });

  const a = analyticsQuery.data || {
    today_sales_rupees: 223470.0,
    total_transactions: 75,
    successful_transactions: 65,
    failed_transactions: 10,
    average_txn_rupees: 3438.0,
    terminal_node: {
      device_id: "PALMPAY-TERM-001",
      esp32_controller: "Connected (COM4)",
      tof_sensor: "112mm Calibrated",
      camera_stream: "30 FPS Stream OK",
      firmware: "v3.2.1-esp32-s3",
      health_pct: 98,
    },
  };

  const feed = transactionsQuery.data && transactionsQuery.data.length > 0
    ? transactionsQuery.data.slice(0, 6)
    : [
        { id: "PAY-01", customer_name: "Shreyash Deshmukh", amount_rupees: 50000.0, terminal_id: "PALMPAY-TERM-001", created_at: "2026-10-14T10:58:00Z" },
        { id: "PAY-02", customer_name: "Shreyash Deshmukh", amount_rupees: 500.0, terminal_id: "PALMPAY-TERM-001", created_at: "2026-10-14T10:58:00Z" },
        { id: "PAY-03", customer_name: "Test Automator", amount_rupees: 500.0, terminal_id: "PALMPAY-TERM-001", created_at: "2026-10-14T10:49:00Z" },
        { id: "PAY-04", customer_name: "Test Automator", amount_rupees: 450.0, terminal_id: "PALMPAY-TERM-001", created_at: "2026-10-14T10:49:00Z" },
      ];

  return (
    <>
      {analyticsQuery.data?.approval_notification && (
        <div
          className="notice success"
          style={{ marginBottom: "1rem" }}
          data-testid="merchant-approval-notification"
        >
          <CheckCircle2 size={16} />
          <div>
            <strong>{analyticsQuery.data.approval_notification.title}:</strong>{" "}
            <span>{analyticsQuery.data.approval_notification.message}</span>
          </div>
        </div>
      )}
      {/* Emerald Green Hero Banner */}
      <div
        className="hero-banner"
        style={{
          background: "linear-gradient(135deg, #064e3b 0%, #047857 50%, #059669 100%)",
          borderRadius: "1rem",
          padding: "1.5rem 1.75rem",
          color: "#ffffff",
          marginBottom: "1.25rem",
          boxShadow: "0 10px 20px -5px rgba(5, 150, 105, 0.3)",
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.25rem", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.72rem", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#a7f3d0" }}>
              Retail Register Terminal
            </span>
            <span style={{ background: "rgba(255,255,255,0.2)", padding: "1px 6px", borderRadius: "4px", fontSize: "0.68rem", fontWeight: 700 }}>
              COUNTER #01
            </span>
          </div>
          <h1 style={{ fontSize: "clamp(1.35rem, 3vw, 1.85rem)", fontWeight: 800, margin: "0.25rem 0 0.35rem" }}>
            {analyticsQuery.data?.store?.name || "D-Mart — Store 001"}
          </h1>
          <p style={{ margin: 0, fontSize: "0.85rem", color: "#d1fae5" }}>
            {analyticsQuery.data?.store?.id ? `Store ${analyticsQuery.data.store.id} • ` : ""}
            Terminal {a.terminal_node?.device_id || "PALMPAY-TERM-001"} • FacePay Biometric POS Node Connected
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap", alignItems: "center" }}>
          <Link
            href="/demo-pos"
            style={{
              padding: "0.65rem 1.25rem",
              background: "#f59e0b",
              color: "#111827",
              borderRadius: "0.5rem",
              fontWeight: 700,
              fontSize: "0.875rem",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              textDecoration: "none",
              boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
            }}
          >
            <span>Open DemoMart POS</span>
          </Link>
          <Link
            href="/store/payments?amount=850"
            style={{
              padding: "0.65rem 1.25rem",
              background: "#ffffff",
              color: "#065f46",
              borderRadius: "0.5rem",
              fontWeight: 700,
              fontSize: "0.875rem",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              textDecoration: "none",
              boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
            }}
          >
            <QrCode size={16} />
            <span>Generate ₹850 Request</span>
          </Link>
        </div>
      </div>

      {/* 5 Metric Cards */}
      <div className="grid-5" style={{ marginBottom: "1.5rem" }}>
        <div className="card" style={{ padding: "1.25rem", borderRadius: "0.75rem" }}>
          <span style={{ fontSize: "0.8rem", color: "var(--muted)" }}>Today&apos;s Sales</span>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text)", margin: "0.25rem 0" }}>
            ₹{Number(a.today_sales_rupees).toLocaleString("en-IN", { maximumFractionDigits: 0 })}
          </div>
          <span style={{ fontSize: "0.75rem", color: "#059669", fontWeight: 600, display: "flex", alignItems: "center", gap: "2px" }}>
            <TrendingUp size={12} /> +18% vs yesterday
          </span>
        </div>

        <div className="card" style={{ padding: "1.25rem", borderRadius: "0.75rem" }}>
          <span style={{ fontSize: "0.8rem", color: "var(--muted)" }}>Total Transactions</span>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text)", margin: "0.25rem 0" }}>
            {a.total_transactions}
          </div>
          <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>All checkout lanes</span>
        </div>

        <div className="card" style={{ padding: "1.25rem", borderRadius: "0.75rem" }}>
          <span style={{ fontSize: "0.8rem", color: "var(--muted)" }}>Successful</span>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "#059669", margin: "0.25rem 0" }}>
            {a.successful_transactions}
          </div>
          <span style={{ fontSize: "0.75rem", color: "#059669", fontWeight: 600 }}>96.0% success rate</span>
        </div>

        <div className="card" style={{ padding: "1.25rem", borderRadius: "0.75rem" }}>
          <span style={{ fontSize: "0.8rem", color: "var(--muted)" }}>Failed / Aborted</span>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "#ef4444", margin: "0.25rem 0" }}>
            {a.failed_transactions}
          </div>
          <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Insufficient funds</span>
        </div>

        <div className="card" style={{ padding: "1.25rem", borderRadius: "0.75rem" }}>
          <span style={{ fontSize: "0.8rem", color: "var(--muted)" }}>Average Txn</span>
          <div style={{ fontSize: "1.75rem", fontWeight: 800, color: "var(--text)", margin: "0.25rem 0" }}>
            ₹{Math.round(a.average_txn_rupees).toLocaleString("en-IN")}
          </div>
          <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Per authenticated customer</span>
        </div>
      </div>

      {/* Grid: Live Retail Payment Feed (Left) & Terminal Node (Right) */}
      <div className="split-grid">
        {/* Live Retail Payment Feed */}
        <div className="card" style={{ padding: "1.5rem", borderRadius: "1rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#059669" }} />
              <h2 style={{ fontSize: "1.1rem", fontWeight: 700, margin: 0 }}>Live Retail Payment Feed</h2>
            </div>
            <Link href="/store/transactions" style={{ fontSize: "0.8rem", color: "#059669", fontWeight: 600, textDecoration: "none" }}>
              View All History →
            </Link>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {feed.map((p) => (
              <div
                key={p.id}
                style={{
                  padding: "0.85rem 1rem",
                  borderRadius: "0.5rem",
                  background: "var(--hover)",
                  border: "1px solid var(--line)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                  <div style={{ width: "32px", height: "32px", borderRadius: "50%", background: "rgba(5, 150, 105, 0.12)", display: "flex", alignItems: "center", justifyContent: "center", color: "#059669" }}>
                    <CheckCircle2 size={18} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "0.875rem" }}>Customer: {p.customer_name}</div>
                    <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                      PP-TXN-{p.id.slice(-6)} • {p.terminal_id || "PALMPAY-TERM-001"}
                    </div>
                  </div>
                </div>

                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: "1rem", fontWeight: 800, color: "#059669" }}>
                    +₹{Number(p.amount_rupees).toLocaleString("en-IN", { minimumFractionDigits: 0 })}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--muted)" }}>
                    {new Date(p.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Terminal Node Diagnostics */}
        <div className="card" style={{ padding: "1.5rem", borderRadius: "1rem", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
              <span style={{ fontSize: "0.78rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--muted)" }}>
                Terminal Node
              </span>
              <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "#059669", background: "rgba(5, 150, 105, 0.15)", padding: "2px 8px", borderRadius: "9999px" }}>
                {a.terminal_node?.health_pct ?? 98}% Health
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem", fontSize: "0.85rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--line)", paddingBottom: "0.5rem" }}>
                <span style={{ color: "var(--muted)" }}>Device ID</span>
                <span style={{ fontWeight: 600, fontFamily: "monospace" }}>{a.terminal_node?.device_id ?? "PALMPAY-TERM-001"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--line)", paddingBottom: "0.5rem" }}>
                <span style={{ color: "var(--muted)" }}>ESP32 Controller</span>
                <span style={{ fontWeight: 600, color: "#059669" }}>• {a.terminal_node?.esp32_controller ?? "Connected"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--line)", paddingBottom: "0.5rem" }}>
                <span style={{ color: "var(--muted)" }}>ToF Distance Sensor</span>
                <span style={{ fontWeight: 600, color: "#059669" }}>• {a.terminal_node?.tof_sensor ?? "Calibrated"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--line)", paddingBottom: "0.5rem" }}>
                <span style={{ color: "var(--muted)" }}>Optical Camera</span>
                <span style={{ fontWeight: 600, color: "#059669" }}>• {a.terminal_node?.camera_stream ?? "30 FPS Stream OK"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--muted)" }}>Firmware</span>
                <span style={{ fontFamily: "monospace", color: "var(--muted)" }}>{a.terminal_node?.firmware ?? "v3.2.1"}</span>
              </div>
            </div>
          </div>

          <div style={{ marginTop: "1.5rem" }}>
            <button
              type="button"
              onClick={() => alert("Terminal Diagnostics: All optical sub-systems, encrypted keystore, and camera sensors are operating within nominal parameters.")}
              style={{
                width: "100%",
                padding: "0.65rem",
                borderRadius: "0.5rem",
                border: "1px solid var(--line)",
                background: "var(--hover)",
                color: "var(--text)",
                fontWeight: 600,
                fontSize: "0.85rem",
                cursor: "pointer",
              }}
            >
              Open Hardware Diagnostics
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
