"use client";
import { useState, useEffect, useCallback, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CreditCard,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  RotateCcw,
  UserCheck,
  Printer,
  AlertTriangle,
  Timer,
  Scan,
  Store,
  RefreshCw,
  Camera,
  QrCode,
  ArrowRight,
  Sparkles,
  Download,
  Check,
  Cpu,
  Volume2,
} from "lucide-react";
import { api } from "@/lib/api/client";
import type { PaymentSession, Capture } from "@/types";
import { CaptureStation } from "@/components/camera/capture-station";
import { PageTitle, Loading, Badge } from "@/components/ui/common";
import { Button } from "@/components/ui/button";
import { usePaymentAudio } from "@/context/payment-audio-context";

const PRESET_AMOUNTS = [500, 850, 5000, 50000];

export function PaymentTerminalFeature({ mock = false }: { mock?: boolean }) {
  const queryClient = useQueryClient();
  const { soundEnabled, audioUnlocked, enableSound, setSettingsOpen } = usePaymentAudio();
  const [amountRupees, setAmountRupees] = useState<number>(50000);
  const [customAmount, setCustomAmount] = useState<string>("50000");
  const [useCustom, setUseCustom] = useState(false);
  const [orderId, setOrderId] = useState<string>("DMART-2026-00128");
  const [itemNote, setItemNote] = useState<string>("D-Mart Retail Purchase");
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("DEV-101");
  const [session, setSession] = useState<PaymentSession | null>(null);
  const [countdown, setCountdown] = useState<number>(15);
  const [liveHint, setLiveHint] = useState<string | null>(null);

  const scannersQuery = useQuery({
    queryKey: ["scanners"],
    queryFn: () => api.scanners(),
    refetchInterval: 10000,
  });

  const terminalOnline = useMemo(() => {
    if (scannersQuery.isLoading) return "connecting";
    if (scannersQuery.isError) return "offline";
    const devs = scannersQuery.data || [];
    return devs.length > 0 || !mock ? "online" : "offline";
  }, [scannersQuery.isLoading, scannersQuery.isError, scannersQuery.data, mock]);

  const createPaymentMutation = useMutation({
    mutationFn: (amount: number) => {
      const paise = Math.round(amount * 100);
      return api.createPayment(paise, selectedDeviceId);
    },
    onSuccess: (data) => {
      setSession(data);
      setCountdown(15);
      setLiveHint(null);
    },
  });

  const scanMutation = useMutation({
    mutationFn: (capture: Capture) => {
      return api.scanPayment(session!.id, capture, session?.challenge_nonce || undefined);
    },
    onSuccess: (data) => {
      if (data.status === "AWAITING_AUTHORIZATION" || data.status === "SUCCEEDED") {
        setSession(data);
        setLiveHint(null);
      } else if (
        data.failure_reason?.includes("SPOOF_DETECTED") ||
        data.liveness_status === "SPOOF_DETECTED" ||
        data.liveness_status === "SPOOF"
      ) {
        setSession(data);
        const attack = data.attack_type && data.attack_type !== "NONE" ? ` [${data.attack_type}]` : "";
        setLiveHint(
          `⚠️ Presentation Attack Detected${attack}: Physical live face required. Printed photos and electronic screens are strictly prohibited.`,
        );
      } else if (data.failure_reason?.includes("REPLAY_ATTACK_DETECTED")) {
        setSession(data);
        setLiveHint("⚠️ Frame Replay Detected: Re-submitting identical video or photo frames is prohibited.");
      } else if (
        data.failure_reason?.includes("LIVENESS_INCONCLUSIVE") ||
        data.liveness_status === "LIVENESS_INCONCLUSIVE" ||
        data.liveness_status === "INCONCLUSIVE"
      ) {
        setLiveHint("⚠️ Liveness Inconclusive: Optical reflection check failed. Please face the camera squarely in even lighting.");
      } else if (data.failure_reason?.includes("MODEL_UNAVAILABLE") || data.liveness_status === "MODEL_UNAVAILABLE") {
        setLiveHint("⚠️ Anti-Spoofing Model Unavailable: Face verification declined for security.");
      } else if (data.failure_reason?.includes("INSUFFICIENT_FUNDS")) {
        setSession(data);
        setLiveHint(null);
      } else if (data.failure_reason?.includes("RETRY_REQUIRED") || data.failure_reason?.includes("VALIDATION_FAILED")) {
        let msg = "Align face steadily inside the biometric oval guide";
        if (data.failure_reason.includes("MULTIPLE_FACES") || data.failure_reason.includes("Multiple faces")) {
          msg = "Multiple faces detected. Ensure only one person is in camera view.";
        } else if (data.failure_reason.includes("EXTREME_YAW") || data.failure_reason.includes("Turn head")) {
          msg = "Face angle too steep. Please look directly forward at the camera.";
        } else if (data.failure_reason.includes("EXTREME_PITCH") || data.failure_reason.includes("tilt")) {
          msg = "Keep head level and face the camera directly.";
        } else if (data.failure_reason.includes("POOR_QUALITY") || data.failure_reason.includes("blurry")) {
          msg = "Image blurry or low contrast. Hold steady in adequate lighting.";
        } else if (data.failure_reason.includes("TOO_FAR") || data.failure_reason.includes("closer")) {
          msg = "Move slightly closer to the center biometric oval guide.";
        } else if (data.failure_reason.includes("TOO_CLOSE") || data.failure_reason.includes("further")) {
          msg = "Step slightly back so your full face fits within the oval.";
        } else if (data.failure_reason.includes("NO_FACE_DETECTED") || data.failure_reason.includes("No face")) {
          msg = "Position your face clearly within the oval guide.";
        } else if (data.failure_reason.includes("LIVENESS_FAILED")) {
          msg = "Live face verification required. Please look naturally at the camera.";
        }
        setLiveHint(msg);
      } else if (data.failure_reason?.includes("UNKNOWN_USER")) {
        setLiveHint("Searching registered FacePay customer profiles... Hold face steady");
      } else {
        setLiveHint(data.failure_reason || "Scanning customer face...");
      }
    },
    onError: () => {
      setLiveHint("Temporary connection delay, continuing to scan...");
    },
  });

  // Countdown timer for automatic detection during payment checkout
  useEffect(() => {
    if (!session || session.status !== "AWAITING_SCAN") return;

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setSession((cur) =>
            cur && cur.status === "AWAITING_SCAN"
              ? {
                ...cur,
                status: "FAILED",
                failure_reason:
                  "UNKNOWN_USER: No registered user found matching the presented face. Please verify biometric enrollment or align face squarely within the oval guide.",
              }
              : cur,
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [session?.id, session?.status]);

  const authorizeMutation = useMutation({
    mutationFn: (confirmed: boolean) => {
      return api.authorizePayment(
        session!.id,
        confirmed,
        undefined,
        session?.capture_auth_token || undefined,
      );
    },
    onSuccess: (data) => {
      setSession(data);
      void queryClient.invalidateQueries({ queryKey: ["merchantAnalytics"] });
      void queryClient.invalidateQueries({ queryKey: ["merchantTransactions"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["records"] });
    },
  });

  const activeAmount = useCustom ? Number(customAmount) || 0 : amountRupees;

  function handleCreate() {
    if (activeAmount <= 0) return;
    createPaymentMutation.mutate(activeAmount);
  }

  function handleReset() {
    setSession(null);
    setCountdown(15);
    setLiveHint(null);
    createPaymentMutation.reset();
    scanMutation.reset();
    authorizeMutation.reset();
  }

  function handleRetryScan() {
    if (!session) return;
    if (session.status === "EXPIRED") {
      const currentAmount = session.amount_rupees;
      handleReset();
      createPaymentMutation.mutate(currentAmount);
      return;
    }
    setLiveHint(null);
    setCountdown(15);
    scanMutation.reset();
    setSession({
      ...session,
      status: "AWAITING_SCAN",
      failure_reason: undefined,
    });
  }

  const handleCapture = useCallback(
    (cap: Capture) => {
      if (scanMutation.isPending || !session || session.status !== "AWAITING_SCAN") {
        return;
      }
      scanMutation.mutate(cap);
    },
    [scanMutation, session],
  );

  function handleDownloadReceipt() {
    if (!session) return;
    const rc = session.receipt;
    const text = `
========================================
       FACEPAY OFFICIAL PAYMENT RECEIPT
========================================
Receipt Number: ${rc?.receipt_number || "RCP-" + session.id.slice(0, 8).toUpperCase()}
Order ID:       ${orderId}
Store:          ${rc?.merchant_name || "D-Mart - Store 001"}
Terminal ID:    ${session.device_id || selectedDeviceId}
Customer:       ${session.customer_name || "Enrolled Customer"}
Date & Time:    ${rc ? new Date(rc.timestamp).toLocaleString("en-IN") : new Date().toLocaleString("en-IN")}
----------------------------------------
AMOUNT PAID:    INR ${session.amount_rupees.toFixed(2)}
STATUS:         COMPLETED (Biometric Verified)
========================================
Thank you for using FacePay contactless payments!
    `.trim();

    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `FacePay_Receipt_${session.id.slice(0, 8)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // Determine current button label and state
  const buttonStateLabel = useMemo(() => {
    if (createPaymentMutation.isPending) return "Creating Contactless Request...";
    if (session?.status === "AWAITING_SCAN") return "Waiting for Customer Scan...";
    if (session?.status === "AWAITING_AUTHORIZATION") return "Awaiting Customer Authorization";
    if (authorizeMutation.isPending) return "Debiting Wallet Funds...";
    if (session?.status === "SUCCEEDED") return "Payment Completed";
    if (session?.status === "FAILED") return `Retry Payment of ₹${activeAmount.toLocaleString("en-IN")}`;
    return `Request Contactless Payment of ₹${activeAmount.toLocaleString("en-IN")}`;
  }, [createPaymentMutation.isPending, session?.status, authorizeMutation.isPending, activeAmount]);

  const isButtonDisabled =
    createPaymentMutation.isPending ||
    authorizeMutation.isPending ||
    activeAmount <= 0 ||
    session?.status === "AWAITING_SCAN" ||
    session?.status === "AWAITING_AUTHORIZATION";

  return (
    <div className="payment-terminal-container">
      {/* 1. COMPACT PAGE HEADING */}
      <div className="payment-page-head">
        <div style={{ minWidth: 0, flex: "1 1 480px" }}>
          <div className="payment-kicker">
            <CreditCard size={13} />
            <span>Merchant Billing &amp; POS Desk</span>
          </div>
          <h1 className="payment-title">
            Payment Requests
          </h1>
          <p className="payment-desc">
            Create and manage contactless payment requests for your customers using FacePay biometric authentication.
          </p>
        </div>

        {/* Live Terminal & Soundbox Connection Status Badges */}
        <div className="payment-head-badges">
          <div
            className="payment-status-pill"
            style={{
              background:
                terminalOnline === "online"
                  ? "rgba(16, 185, 129, 0.12)"
                  : terminalOnline === "connecting"
                    ? "rgba(245, 158, 11, 0.12)"
                    : "rgba(239, 68, 68, 0.12)",
              border:
                terminalOnline === "online"
                  ? "1px solid rgba(16, 185, 129, 0.3)"
                  : terminalOnline === "connecting"
                    ? "1px solid rgba(245, 158, 11, 0.3)"
                    : "1px solid rgba(239, 68, 68, 0.3)",
              color:
                terminalOnline === "online"
                  ? "#059669"
                  : terminalOnline === "connecting"
                    ? "#d97706"
                    : "#dc2626",
            }}
          >
            <span
              style={{
                width: "7px",
                height: "7px",
                borderRadius: "50%",
                background:
                  terminalOnline === "online"
                    ? "#10b981"
                    : terminalOnline === "connecting"
                      ? "#f59e0b"
                      : "#ef4444",
                boxShadow:
                  terminalOnline === "online"
                    ? "0 0 6px #10b981"
                    : "none",
                display: "inline-block",
              }}
            />
            <span>
              {terminalOnline === "online"
                ? "Terminal #001 Online"
                : terminalOnline === "connecting"
                  ? "Terminal Connecting..."
                  : "Terminal Offline"}
            </span>
          </div>

          {/* Laptop Soundbox Status Pill */}
          <button
            type="button"
            className="payment-soundbox-pill"
            onClick={() => {
              if (!audioUnlocked) void enableSound();
              else setSettingsOpen(true);
            }}
            title={
              soundEnabled && audioUnlocked
                ? "Laptop built-in speaker soundbox active. Click to test sound or configure."
                : "Click to enable automatic payment confirmation sound through laptop speakers."
            }
            style={{
              background:
                soundEnabled && audioUnlocked
                  ? "rgba(124, 58, 237, 0.1)"
                  : "rgba(245, 158, 11, 0.12)",
              border:
                soundEnabled && audioUnlocked
                  ? "1px solid rgba(124, 58, 237, 0.3)"
                  : "1px solid rgba(245, 158, 11, 0.3)",
              color: soundEnabled && audioUnlocked ? "#7c3aed" : "#b45309",
            }}
          >
            <Volume2 size={13} />
            <span>
              {soundEnabled && audioUnlocked
                ? "Laptop Soundbox Active"
                : "🔊 Enable Payment Sound"}
            </span>
          </button>
        </div>
      </div>

      {/* 2. TWO-COLUMN BALANCED WORKSPACE */}
      <div className="payment-requests-grid">
        {/* ========================================================= */}
        {/* LEFT COLUMN: Payment Request Form Card                   */}
        {/* ========================================================= */}
        <div className="payment-card payment-card-left">
          {/* Card Header */}
          <div className="payment-card-header">
            <div>
              <h2 className="payment-card-title">
                Create Contactless Payment Request
              </h2>
              <p className="payment-card-sub">
                Configure amount, order details, and target checkout terminal.
              </p>
            </div>
            <span className="payment-biometric-badge">
              <Sparkles size={11} />
              Zero-Click Biometrics
            </span>
          </div>

          {/* Section A: Payment Amount Input & Quick Chips */}
          <div className="payment-field-group">
            <label className="payment-field-label">
              <span>Payment Amount</span>
              <span style={{ fontSize: "0.72rem", color: "var(--muted)", fontWeight: 500 }}>
                INR currency
              </span>
            </label>
            <div className="payment-amount-wrap">
              <span className="payment-amount-symbol">₹</span>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={useCustom ? customAmount : activeAmount}
                onChange={(e) => {
                  setCustomAmount(e.target.value);
                  setUseCustom(true);
                }}
                className="payment-amount-input"
                placeholder="50,000"
              />
            </div>

            {/* Quick Amount Chips: 500, 850, 5000, 50000 */}
            <div className="payment-chips-grid">
              {PRESET_AMOUNTS.map((amt) => {
                const isSelected = !useCustom && activeAmount === amt;
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      setAmountRupees(amt);
                      setCustomAmount(amt.toString());
                      setUseCustom(false);
                    }}
                    className={`payment-chip ${isSelected ? "selected" : ""}`}
                  >
                    {isSelected && <Check size={12} strokeWidth={3} />}
                    <span>₹{amt.toLocaleString("en-IN")}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section B: Order ID with Regenerate Action */}
          <div className="payment-field-group">
            <div className="payment-field-label">
              <span>Order ID</span>
              <button
                type="button"
                onClick={() => setOrderId("DMART-2026-" + Math.floor(10000 + Math.random() * 90000))}
                style={{
                  background: "none",
                  border: "none",
                  color: "#7c3aed",
                  fontSize: "0.74rem",
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "3px",
                  padding: "0 2px",
                }}
              >
                <RefreshCw size={11} /> Regenerate
              </button>
            </div>
            <input
              type="text"
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              className="payment-text-input payment-order-id-input"
            />
          </div>

          {/* Section C: Assigned POS Terminal */}
          <div className="payment-field-group">
            <label className="payment-field-label">
              <span>Assigned POS Terminal</span>
            </label>
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="payment-select"
            >
              <option value="DEV-101">FACEPAY TERMINAL #001 (Counter 1 - Main) • Active</option>
              <option value="DEV-102">FACEPAY TERMINAL #002 (Express Kiosk 2) • Active</option>
            </select>
            <span style={{ fontSize: "0.7rem", color: "var(--muted)", display: "block", marginTop: "1px" }}>
              Hardware device connected to Counter 1 optical scanner &amp; camera.
            </span>
          </div>

          {/* Section D: Item Details / Note */}
          <div className="payment-field-group">
            <label className="payment-field-label">
              <span>Item Details / Note</span>
            </label>
            <input
              type="text"
              placeholder="e.g. D-Mart Retail Purchase"
              value={itemNote}
              onChange={(e) => setItemNote(e.target.value)}
              className="payment-text-input"
            />
          </div>

          {/* Section E: Primary Action Button */}
          <div style={{ paddingTop: "2px" }}>
            <button
              type="button"
              onClick={handleCreate}
              disabled={isButtonDisabled}
              className="payment-primary-btn"
            >
              <Scan size={17} />
              <span>{buttonStateLabel}</span>
            </button>

            {session && session.status !== "SUCCEEDED" && (
              <button
                type="button"
                onClick={handleReset}
                className="payment-cancel-btn"
              >
                <RotateCcw size={13} />
                <span>Cancel / Reset Request</span>
              </button>
            )}
          </div>
        </div>

        {/* ========================================================= */}
        {/* RIGHT COLUMN: Live Payment Status & Receipt               */}
        {/* ========================================================= */}
        <div className="payment-card payment-card-right">
          {/* Status Card Header */}
          <div className="payment-card-header">
            <div>
              <h2 className="payment-card-title">
                Payment Status
              </h2>
              <p className="payment-card-sub">
                Real-time terminal synchronization and checkout feed.
              </p>
            </div>

            {/* Dynamic Status Pill */}
            <span
              style={{
                fontSize: "0.7rem",
                fontWeight: 700,
                padding: "2px 8px",
                borderRadius: "9999px",
                background:
                  session?.status === "SUCCEEDED"
                    ? "rgba(16, 185, 129, 0.15)"
                    : session?.status === "AWAITING_SCAN"
                      ? "rgba(245, 158, 11, 0.15)"
                      : session?.status === "AWAITING_AUTHORIZATION"
                        ? "rgba(59, 130, 246, 0.15)"
                        : session?.status === "FAILED" || session?.status === "EXPIRED"
                          ? "rgba(239, 68, 68, 0.15)"
                          : "var(--hover)",
                color:
                  session?.status === "SUCCEEDED"
                    ? "#059669"
                    : session?.status === "AWAITING_SCAN"
                      ? "#d97706"
                      : session?.status === "AWAITING_AUTHORIZATION"
                        ? "#2563eb"
                        : session?.status === "FAILED" || session?.status === "EXPIRED"
                          ? "#dc2626"
                          : "var(--muted)",
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                whiteSpace: "nowrap",
              }}
            >
              <span
                style={{
                  width: "6px",
                  height: "6px",
                  borderRadius: "50%",
                  background:
                    session?.status === "SUCCEEDED"
                      ? "#10b981"
                      : session?.status === "AWAITING_SCAN"
                        ? "#f59e0b"
                        : session?.status === "AWAITING_AUTHORIZATION"
                          ? "#3b82f6"
                          : session?.status === "FAILED" || session?.status === "EXPIRED"
                            ? "#ef4444"
                            : "#94a3b8",
                  display: "inline-block",
                }}
              />
              <span>
                {session?.status === "SUCCEEDED"
                  ? "SUCCESS"
                  : session?.status === "AWAITING_SCAN"
                    ? "PENDING SCAN"
                    : session?.status === "AWAITING_AUTHORIZATION"
                      ? "PROCESSING"
                      : session?.status === "FAILED"
                        ? "FAILED"
                        : session?.status === "EXPIRED"
                          ? "EXPIRED"
                          : "STANDBY"}
              </span>
            </span>
          </div>

          {/* STATE 1: BEFORE PAYMENT / STANDBY */}
          {(!session || session.status === "FAILED" || session.status === "EXPIRED") && (
            <div style={{ display: "grid", gap: "clamp(8px, 1.1vh, 12px)" }}>
              {session?.status === "FAILED" || session?.status === "EXPIRED" ? (
                <div
                  style={{
                    padding: "1rem",
                    borderRadius: "8px",
                    background: "#fef2f2",
                    border: "1px solid #fecaca",
                    color: "#991b1b",
                    textAlign: "center",
                  }}
                >
                  <XCircle size={32} style={{ color: "#ef4444", margin: "0 auto 4px" }} />
                  <h3 style={{ fontSize: "1rem", fontWeight: 700, margin: "0 0 2px" }}>
                    Payment Authorization Unsuccessful
                  </h3>
                  <p style={{ margin: "0 0 8px", fontSize: "0.78rem", color: "#b91c1c", lineHeight: 1.4 }}>
                    {session.failure_reason || "No registered biometric face match found or session expired."}
                  </p>
                  <Button onClick={handleRetryScan} style={{ height: "36px", background: "#7c3aed", color: "#fff", fontWeight: 600, fontSize: "0.82rem" }}>
                    <RefreshCw size={13} /> Retry Customer Scan
                  </Button>
                </div>
              ) : (
                <div className="scanner-standby-box">
                  {/* Decorative Compact Biometric Oval Reticle with Scanning Laser */}
                  <div className="scanner-oval-reticle">
                    <div className="reticle-corner reticle-tl" />
                    <div className="reticle-corner reticle-tr" />
                    <div className="reticle-corner reticle-bl" />
                    <div className="reticle-corner reticle-br" />
                    <div className="reticle-laser-line" />

                    <div style={{ textAlign: "center", zIndex: 2 }}>
                      <Camera size={26} style={{ color: "#7c3aed", opacity: 0.9, margin: "0 auto 3px" }} />
                      <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text)" }}>
                        Scanner Standby
                      </div>
                    </div>
                  </div>

                  <h3 style={{ fontSize: "0.96rem", fontWeight: 700, margin: "0 0 2px", color: "var(--text)" }}>
                    Waiting for Payment Request
                  </h3>
                  <p style={{ color: "var(--muted)", fontSize: "0.78rem", margin: 0, lineHeight: 1.35, maxWidth: "340px" }}>
                    Enter order amount and click <strong>&quot;Request Contactless Payment&quot;</strong> to start customer face scan.
                  </p>
                </div>
              )}

              {/* Terminal Parameters Overview Table */}
              <div className="payment-details-table">
                <div className="payment-details-row">
                  <span style={{ color: "var(--muted)" }}>Assigned Terminal</span>
                  <span style={{ fontWeight: 600 }}>FACEPAY TERMINAL #001</span>
                </div>
                <div className="payment-details-row">
                  <span style={{ color: "var(--muted)" }}>Requested Amount</span>
                  <span style={{ fontWeight: 800, color: "#7c3aed" }}>₹{activeAmount.toLocaleString("en-IN")}</span>
                </div>
                <div className="payment-details-row">
                  <span style={{ color: "var(--muted)" }}>Order Reference</span>
                  <span style={{ fontFamily: "ui-monospace, monospace", fontWeight: 600 }}>{orderId}</span>
                </div>
                <div className="payment-details-row">
                  <span style={{ color: "var(--muted)" }}>Customer Auth</span>
                  <span style={{ color: "#059669", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: "4px" }}>
                    <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: "#10b981", display: "inline-block" }} />
                    Ready for Biometrics
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* STATE 2: AWAITING LIVE SCAN */}
          {session?.status === "AWAITING_SCAN" && (
            <div style={{ display: "grid", gap: "10px" }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "8px 12px",
                  background: "var(--hover)",
                  borderRadius: "8px",
                  border: "1px solid var(--line)",
                }}
              >
                <div>
                  <span style={{ fontSize: "0.72rem", color: "var(--muted)" }}>Order Reference: {orderId}</span>
                  <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "#059669", letterSpacing: "-0.01em" }}>
                    ₹{session.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </div>
                </div>

                <div
                  style={{
                    padding: "3px 8px",
                    borderRadius: "9999px",
                    background: countdown > 5 ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
                    color: countdown > 5 ? "#059669" : "#dc2626",
                    fontSize: "0.76rem",
                    fontWeight: 700,
                    display: "flex",
                    alignItems: "center",
                    gap: "4px",
                  }}
                >
                  <Timer size={13} />
                  <span>{countdown}s remaining</span>
                </div>
              </div>

              {liveHint && (
                <div
                  style={{
                    padding: "7px 10px",
                    borderRadius: "7px",
                    background: "rgba(124, 58, 237, 0.08)",
                    border: "1px solid rgba(124, 58, 237, 0.25)",
                    fontSize: "0.78rem",
                    color: "#6d28d9",
                    lineHeight: 1.4,
                  }}
                >
                  {liveHint}
                </div>
              )}

              {/* Real getUserMedia Camera Scanner */}
              <div
                style={{
                  background: "#0b1120",
                  borderRadius: "8px",
                  overflow: "hidden",
                  border: "1px solid rgba(255, 255, 255, 0.1)",
                  maxHeight: "260px",
                }}
              >
                <CaptureStation
                  mock={false}
                  deviceId={session.device_id}
                  autoStart={true}
                  autoCapture={true}
                  purpose="payment"
                  onCapture={handleCapture}
                />
              </div>

              <Button
                variant="outline"
                onClick={handleReset}
                style={{ width: "100%", height: "36px", borderColor: "var(--line)", fontSize: "0.82rem" }}
              >
                Cancel Customer Scan
              </Button>
            </div>
          )}

          {/* STATE 3: CUSTOMER IDENTIFIED -> AWAITING EXPLICIT AUTHORIZATION */}
          {session?.status === "AWAITING_AUTHORIZATION" && (
            <div style={{ textAlign: "center", display: "grid", gap: "10px", padding: "8px 0" }}>
              <div
                style={{
                  width: "48px",
                  height: "48px",
                  borderRadius: "50%",
                  background: "rgba(124, 58, 237, 0.12)",
                  color: "#7c3aed",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto",
                }}
              >
                <UserCheck size={28} />
              </div>

              <div>
                <span
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: "9999px",
                    background: "rgba(16, 185, 129, 0.15)",
                    color: "#059669",
                  }}
                >
                  Biometric Face Matched
                </span>
                <h3 style={{ fontSize: "1.3rem", fontWeight: 800, margin: "4px 0 2px", color: "var(--text)" }}>
                  {session.customer_name || "Enrolled Customer"}
                </h3>
                <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#059669" }}>
                  ₹{session.amount_rupees.toFixed(2)}
                </div>
              </div>

              <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--muted)", lineHeight: 1.4 }}>
                Click Authorize &amp; Pay to confirm double-entry wallet debit and complete checkout.
              </p>

              <div style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
                <Button
                  onClick={() => authorizeMutation.mutate(true)}
                  disabled={authorizeMutation.isPending}
                  style={{ flex: 1, height: "40px", background: "#7c3aed", color: "#fff", fontWeight: 700, fontSize: "0.88rem" }}
                >
                  {authorizeMutation.isPending ? "Debiting..." : "Authorize & Pay"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => authorizeMutation.mutate(false)}
                  disabled={authorizeMutation.isPending}
                  style={{ flex: 1, height: "40px", fontSize: "0.88rem" }}
                >
                  Decline
                </Button>
              </div>
            </div>
          )}

          {/* STATE 4: PAYMENT SUCCESSFUL & OFFICIAL RECEIPT */}
          {session?.status === "SUCCEEDED" && (
            <div style={{ display: "grid", gap: "10px" }}>
              {/* Success Header Block */}
              <div
                style={{
                  textAlign: "center",
                  padding: "10px 12px",
                  background: "rgba(16, 185, 129, 0.08)",
                  borderRadius: "8px",
                  border: "1px solid rgba(16, 185, 129, 0.25)",
                }}
              >
                <div
                  style={{
                    width: "42px",
                    height: "42px",
                    borderRadius: "50%",
                    background: "#10b981",
                    color: "#ffffff",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    margin: "0 auto 4px",
                    boxShadow: "0 2px 8px rgba(16, 185, 129, 0.35)",
                  }}
                >
                  <CheckCircle2 size={24} />
                </div>
                <h3 style={{ fontSize: "1.15rem", fontWeight: 800, color: "#065f46", margin: "0 0 2px" }}>
                  Payment Successful
                </h3>
                <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#059669", letterSpacing: "-0.01em" }}>
                  ₹{session.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </div>
                <span style={{ fontSize: "0.72rem", color: "#047857", fontWeight: 600, display: "inline-block", marginTop: "1px" }}>
                  ● Atomic Ledger Settlement Confirmed
                </span>
              </div>

              {/* Professional Receipt Panel */}
              <div
                style={{
                  background: "var(--hover)",
                  border: "1px dashed var(--line)",
                  borderRadius: "8px",
                  padding: "10px 12px",
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                  fontSize: "0.78rem",
                }}
              >
                <div
                  style={{
                    textAlign: "center",
                    fontWeight: 800,
                    fontSize: "0.86rem",
                    marginBottom: "6px",
                    paddingBottom: "4px",
                    borderBottom: "1px dashed var(--line)",
                    color: "var(--text)",
                    letterSpacing: "0.06em",
                  }}
                >
                  FACEPAY OFFICIAL PAYMENT RECEIPT
                </div>

                <div style={{ display: "grid", gap: "4px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "var(--muted)" }}>Receipt:</span>
                    <span style={{ fontWeight: 700 }}>
                      {session.receipt?.receipt_number || "RCP-" + session.id.slice(0, 8).toUpperCase()}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "var(--muted)" }}>Store:</span>
                    <span style={{ fontWeight: 600 }}>{session.receipt?.merchant_name || "D-Mart - Store 001"}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "var(--muted)" }}>Customer:</span>
                    <span style={{ fontWeight: 600 }}>{session.customer_name || "Enrolled Customer"}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "var(--muted)" }}>Order Ref:</span>
                    <span>{orderId}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "var(--muted)" }}>Terminal:</span>
                    <span>{session.device_id || selectedDeviceId}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "var(--muted)" }}>Modality:</span>
                    <span style={{ color: "#059669", fontWeight: 700 }}>ArcFace Biometrics (Live Match)</span>
                  </div>

                  <div
                    style={{
                      borderTop: "1px dashed var(--line)",
                      marginTop: "4px",
                      paddingTop: "6px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: "1.08rem",
                      fontWeight: 800,
                      color: "#059669",
                    }}
                  >
                    <span>TOTAL PAID:</span>
                    <span>₹{session.amount_rupees.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {/* Action Buttons: Print, Download, New Checkout */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                <Button variant="outline" onClick={() => window.print()} style={{ height: "36px", borderColor: "var(--line)", fontSize: "0.82rem" }}>
                  <Printer size={14} />
                  Print Receipt
                </Button>
                <Button variant="outline" onClick={handleDownloadReceipt} style={{ height: "36px", borderColor: "var(--line)", fontSize: "0.82rem" }}>
                  <Download size={14} />
                  Download
                </Button>
              </div>

              <Button
                onClick={handleReset}
                style={{
                  width: "100%",
                  height: "42px",
                  background: "#7c3aed",
                  color: "#fff",
                  fontWeight: 700,
                  fontSize: "0.92rem",
                  borderRadius: "8px",
                  boxShadow: "0 3px 10px rgba(124, 58, 237, 0.3)",
                }}
              >
                <Scan size={15} />
                <span>+ New Checkout</span>
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
