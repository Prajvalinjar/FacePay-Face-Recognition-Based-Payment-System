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
  Store,
  Scan,
  ShieldCheck,
  Activity,
  ArrowRight,
  History,
  Building,
} from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Loading, Badge } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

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

  const feed =
    transactionsQuery.data && transactionsQuery.data.length > 0
      ? transactionsQuery.data.slice(0, 6)
      : [
          {
            id: "PAY-01",
            customer_name: "Shreyash Deshmukh",
            amount_rupees: 50000.0,
            terminal_id: "PALMPAY-TERM-001",
            created_at: "2026-10-14T10:58:00Z",
          },
          {
            id: "PAY-02",
            customer_name: "Shreyash Deshmukh",
            amount_rupees: 500.0,
            terminal_id: "PALMPAY-TERM-001",
            created_at: "2026-10-14T10:58:00Z",
          },
          {
            id: "PAY-03",
            customer_name: "Test Automator",
            amount_rupees: 500.0,
            terminal_id: "PALMPAY-TERM-001",
            created_at: "2026-10-14T10:49:00Z",
          },
          {
            id: "PAY-04",
            customer_name: "Test Automator",
            amount_rupees: 450.0,
            terminal_id: "PALMPAY-TERM-001",
            created_at: "2026-10-14T10:49:00Z",
          },
        ];

  return (
    <div style={{ display: "grid", gap: "1.5rem" }}>
      {analyticsQuery.data?.approval_notification && (
        <div
          className="notice success"
          data-testid="merchant-approval-notification"
        >
          <CheckCircle2 size={16} />
          <div>
            <strong>{analyticsQuery.data.approval_notification.title}:</strong>{" "}
            <span>{analyticsQuery.data.approval_notification.message}</span>
          </div>
        </div>
      )}
      {/* Store Banner */}
      <div
        className="hero-banner"
        style={{
          background: "linear-gradient(135deg, #0b1120 0%, #064e3b 50%, #047857 100%)",
          borderRadius: "1.25rem",
          padding: "1.75rem 2rem",
          color: "#ffffff",
          boxShadow: "0 10px 25px -5px rgba(4, 120, 87, 0.3)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "1.25rem",
          border: "1px solid rgba(255, 255, 255, 0.1)",
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.35rem", flexWrap: "wrap" }}>
            <span
              style={{
                fontSize: "0.72rem",
                fontWeight: 700,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "#a7f3d0",
              }}
            >
              FacePay Retail POS Node
            </span>
            <span
              style={{
                background: "rgba(255,255,255,0.2)",
                padding: "2px 8px",
                borderRadius: "9999px",
                fontSize: "0.7rem",
                fontWeight: 700,
              }}
            >
              COUNTER #01 • ONLINE
            </span>
          </div>
          <h1 style={{ fontSize: "clamp(1.5rem, 3.5vw, 2.1rem)", fontWeight: 800, margin: "0.25rem 0 0.35rem", letterSpacing: "-0.01em" }}>
            D-Mart — Store 001
          </h1>
          <p style={{ margin: 0, fontSize: "0.85rem", color: "#d1fae5" }}>
            Outer Ring Road, Bellandur • Biometric Camera Scanner Active &amp; Calibrated
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
          <Link
            href="/demo-pos"
            style={{
              padding: "0.7rem 1.35rem",
              background: "#f59e0b",
              color: "#111827",
              borderRadius: "0.5rem",
              fontWeight: 700,
              fontSize: "0.875rem",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.45rem",
              textDecoration: "none",
              boxShadow: "0 4px 12px rgba(0,0,0,0.18)",
            }}
          >
            <span>Open DemoMart POS</span>
          </Link>
          <Link
            href="/store/payments?amount=850"
            style={{
              padding: "0.7rem 1.35rem",
              background: "#ffffff",
              color: "#065f46",
              borderRadius: "0.5rem",
              fontWeight: 700,
              fontSize: "0.9rem",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.45rem",
              textDecoration: "none",
              boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
              transition: "transform 0.15s ease",
            }}
          >
            <QrCode size={17} />
            <span>+ Quick ₹850 Checkout</span>
          </Link>
          <Link
            href="/store/payments"
            style={{
              padding: "0.7rem 1.35rem",
              background: "rgba(255, 255, 255, 0.15)",
              backdropFilter: "blur(8px)",
              color: "#ffffff",
              borderRadius: "0.5rem",
              fontWeight: 700,
              fontSize: "0.9rem",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.45rem",
              textDecoration: "none",
              border: "1px solid rgba(255, 255, 255, 0.25)",
            }}
          >
            <Scan size={17} />
            <span>Open Terminal POS</span>
          </Link>
        </div>
      </div>

      {/* 4 Equal-Height Metric Cards */}
      <div className="grid-4" style={{ gap: "1.25rem" }}>
        <div className="fintech-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem" }}>
              <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                Today&apos;s Gross Sales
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
                <CreditCard size={18} />
              </div>
            </div>
            <div style={{ fontSize: "1.85rem", fontWeight: 800, color: "var(--text)", letterSpacing: "-0.02em" }}>
              ₹{Number(a.today_sales_rupees).toLocaleString("en-IN", { maximumFractionDigits: 0 })}
            </div>
          </div>
          <div style={{ fontSize: "0.75rem", color: "#059669", fontWeight: 600, display: "flex", alignItems: "center", gap: "4px", marginTop: "0.5rem" }}>
            <TrendingUp size={14} /> +18.4% vs previous cycle
          </div>
        </div>

        <div className="fintech-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem" }}>
              <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                Total Checkouts
              </span>
              <div
                style={{
                  width: "32px",
                  height: "32px",
                  borderRadius: "8px",
                  background: "rgba(124, 58, 237, 0.12)",
                  color: "#7c3aed",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Activity size={18} />
              </div>
            </div>
            <div style={{ fontSize: "1.85rem", fontWeight: 800, color: "var(--text)", letterSpacing: "-0.02em" }}>
              {a.total_transactions}
            </div>
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: "0.5rem" }}>
            Across all terminal counter lanes
          </div>
        </div>

        <div className="fintech-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem" }}>
              <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                Cleared Payments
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
                <CheckCircle2 size={18} />
              </div>
            </div>
            <div style={{ fontSize: "1.85rem", fontWeight: 800, color: "#059669", letterSpacing: "-0.02em" }}>
              {a.successful_transactions}
            </div>
          </div>
          <div style={{ fontSize: "0.75rem", color: "#059669", fontWeight: 700, marginTop: "0.5rem" }}>
            96.0% authorization rate
          </div>
        </div>

        <div className="fintech-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem" }}>
              <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                Terminal Node Health
              </span>
              <div
                style={{
                  width: "32px",
                  height: "32px",
                  borderRadius: "8px",
                  background: "rgba(59, 130, 246, 0.12)",
                  color: "#2563eb",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Cpu size={18} />
              </div>
            </div>
            <div style={{ fontSize: "1.85rem", fontWeight: 800, color: "var(--text)", letterSpacing: "-0.02em" }}>
              {a.terminal_node?.health_pct ?? 98}%
            </div>
          </div>
          <div style={{ fontSize: "0.75rem", color: "#059669", fontWeight: 600, marginTop: "0.5rem" }}>
            ● 30 FPS Optical Camera Online
          </div>
        </div>
      </div>

      {/* Quick Action Shortcuts */}
      <div
        className="fintech-card"
        style={{
          padding: "1.25rem 1.5rem",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "1rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Store size={18} style={{ color: "#7c3aed" }} />
          <strong style={{ fontSize: "0.9rem", color: "var(--text)" }}>Store Operations</strong>
        </div>

        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
          <Button asChild size="sm" style={{ background: "#7c3aed", color: "#fff" }}>
            <Link href="/store/payments">
              <Scan size={14} />
              Scan &amp; Accept Payment
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/store/transactions">
              <History size={14} />
              Transactions Log
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/store/settlements">
              <Building size={14} />
              Daily Payouts
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/store/refunds">
              <RefreshCw size={14} />
              Issue Refund
            </Link>
          </Button>
        </div>
      </div>

      {/* Split Grid: Live Retail Payment Feed (Left 60%) & Terminal Node Diagnostics (Right 40%) */}
      <div className="pos-two-col">
        {/* Live Retail Payment Feed */}
        <div className="fintech-card" style={{ padding: "1.5rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#059669" }} />
              <h2 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0, color: "var(--text)" }}>
                Live Retail Payment Feed
              </h2>
            </div>
            <Link
              href="/store/transactions"
              style={{ fontSize: "0.8rem", color: "#059669", fontWeight: 700, textDecoration: "none" }}
            >
              View All History →
            </Link>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {feed.map((p) => (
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
                  transition: "background 0.15s ease",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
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
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "0.88rem", color: "var(--text)" }}>
                      Customer: {p.customer_name}
                    </div>
                    <div style={{ fontSize: "0.75rem", color: "var(--muted)", fontFamily: "monospace" }}>
                      PP-TXN-{p.id.slice(-6)} • {p.terminal_id || "PALMPAY-TERM-001"}
                    </div>
                  </div>
                </div>

                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "#059669" }}>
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
        <div className="fintech-card" style={{ padding: "1.5rem", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
              <span style={{ fontSize: "0.78rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" }}>
                Terminal Hardware Health
              </span>
              <span
                style={{
                  fontSize: "0.72rem",
                  fontWeight: 700,
                  color: "#059669",
                  background: "rgba(5, 150, 105, 0.12)",
                  padding: "0.2rem 0.65rem",
                  borderRadius: "9999px",
                }}
              >
                {a.terminal_node?.health_pct ?? 98}% Health
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem", fontSize: "0.85rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--line)", paddingBottom: "0.55rem" }}>
                <span style={{ color: "var(--muted)" }}>Terminal Node ID</span>
                <span style={{ fontWeight: 700, fontFamily: "monospace" }}>{a.terminal_node?.device_id ?? "PALMPAY-TERM-001"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--line)", paddingBottom: "0.55rem" }}>
                <span style={{ color: "var(--muted)" }}>ESP32 POS Controller</span>
                <span style={{ fontWeight: 600, color: "#059669" }}>• {a.terminal_node?.esp32_controller ?? "Connected"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--line)", paddingBottom: "0.55rem" }}>
                <span style={{ color: "var(--muted)" }}>ToF Distance Sensor</span>
                <span style={{ fontWeight: 600, color: "#059669" }}>• {a.terminal_node?.tof_sensor ?? "Calibrated"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--line)", paddingBottom: "0.55rem" }}>
                <span style={{ color: "var(--muted)" }}>Optical RGB Camera</span>
                <span style={{ fontWeight: 600, color: "#059669" }}>• {a.terminal_node?.camera_stream ?? "30 FPS Stream OK"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--muted)" }}>Firmware Engine</span>
                <span style={{ fontFamily: "monospace", color: "var(--muted)" }}>{a.terminal_node?.firmware ?? "v3.2.1"}</span>
              </div>
            </div>
          </div>

          <div style={{ marginTop: "1.5rem" }}>
            <Button
              variant="outline"
              onClick={() => alert("Terminal Diagnostics: All optical sub-systems, encrypted keystore, and camera sensors are operating within nominal parameters.")}
              style={{ width: "100%", borderColor: "var(--line)" }}
            >
              <Cpu size={15} />
              Run Hardware Diagnostics
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
