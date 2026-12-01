"use client";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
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
  AlertCircle,
} from "lucide-react";
import { api } from "@/lib/api/client";
import type { PaymentSession, Capture } from "@/types";
import { BiometricCameraScanner } from "@/components/camera/biometric-camera-scanner";
import { Button } from "@/components/ui/button";
import { usePaymentAudio } from "@/context/payment-audio-context";

const PRESET_AMOUNTS = [250, 500, 1500, 5000];
const MAX_ALLOWED_AMOUNT = 5000;

export function PaymentTerminalFeature({ mock = false }: { mock?: boolean }) {
  const queryClient = useQueryClient();
  const { soundEnabled, audioUnlocked, enableSound, setSettingsOpen, handleCustomerRecognizedEvent } = usePaymentAudio();
  const [amountRupees, setAmountRupees] = useState<number>(500);
  const [customAmount, setCustomAmount] = useState<string>("500");
  const [useCustom, setUseCustom] = useState(false);
  const [orderId, setOrderId] = useState<string>("DMART-2026-00128");
  const [itemNote, setItemNote] = useState<string>("D-Mart Retail Purchase");
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("DEV-101");
  const [session, setSession] = useState<PaymentSession | null>(null);
  const [countdown, setCountdown] = useState<number>(120);
  const [liveHint, setLiveHint] = useState<string | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const [livenessBufferedCount, setLivenessBufferedCount] = useState<number>(0);
  const scanBurstRef = useRef<Capture | null>(null);
  const livenessBufferRef = useRef<Capture[]>([]);
  const livenessStartRef = useRef<number>(0);
  const livenessBusyRef = useRef<boolean>(false);

  const activeAmount = useCustom ? Number(customAmount) || 0 : amountRupees;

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
      scanBurstRef.current = null;
      livenessBufferRef.current = [];
      livenessBusyRef.current = false;
      setLivenessBufferedCount(0);
      setSession(data);
      setClientError(null);
      setLiveHint(null);
      // Initialize real countdown from backend session expiration
      if (data.expires_at) {
        const secs = Math.max(
          5,
          Math.floor((new Date(data.expires_at).getTime() - Date.now()) / 1000),
        );
        setCountdown(secs);
      } else {
        setCountdown(120);
      }
    },
    onError: (err: unknown) => {
      const msg =
        (err as { message?: string })?.message ||
        "Failed to create payment session. Please check connection and retry.";
      setClientError(msg);
    },
  });

  const scanMutation = useMutation({
    mutationFn: (payload: { capture: Capture; auxiliary_captures?: Capture[] }) => {
      return api.scanPayment(
        session!.id,
        payload.capture,
        session?.challenge_nonce || undefined,
        payload.auxiliary_captures,
      );
    },
    onSuccess: (data) => {
      scanBurstRef.current = null;
      if (data.status === "AWAITING_AUTHORIZATION" || data.status === "SUCCEEDED") {
        livenessBufferRef.current = [];
        setLivenessBufferedCount(0);
        setSession(data);
        setLiveHint(null);
        if (data.status === "AWAITING_AUTHORIZATION" && data.liveness_status === "LIVE" && data.customer_name) {
          handleCustomerRecognizedEvent({ sessionId: data.id, customerName: data.customer_name });
        }
      } else if (
        data.failure_reason?.includes("SPOOF_DETECTED") ||
        data.failure_reason?.includes("STATIC_OR_REPLAY_REJECTED") ||
        data.liveness_status === "SPOOF_DETECTED" ||
        data.liveness_status === "SPOOF"
      ) {
        setSession(data);
        const attack = data.attack_type && data.attack_type !== "NONE" ? ` [${data.attack_type}]` : "";
        setLiveHint(
          `⚠️ Presentation Attack Detected${attack}: Physical live customer required. Printed photos and electronic screen replays are prohibited.`,
        );
      } else if (data.failure_reason?.includes("REPLAY_ATTACK_DETECTED")) {
        setSession(data);
        setLiveHint("⚠️ Replay Attack Detected: Re-submitting identical video or photo frames is prohibited.");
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
        setLiveHint("Insufficient wallet balance for this purchase.");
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
        setLiveHint("Searching enrolled FacePay profiles… Hold face steady within oval guide");
      } else {
        setLiveHint(data.failure_reason || "Scanning customer face…");
      }
    },
    onError: () => {
      setLiveHint("Temporary server connection delay, continuing to scan…");
    },
  });

  // Real countdown timer based on session status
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
                  status: "EXPIRED",
                  failure_reason: "Payment session timed out before customer scan. Tap Retry to start a new request.",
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

  const verifyLivenessMutation = useMutation({
    mutationFn: (captures: Capture[]) => {
      const nonce = session?.liveness_challenge_nonce || session?.express_challenge_nonce || "";
      return api.verifyPaymentLiveness(session!.id, {
        liveness_challenge_nonce: nonce,
        captures,
      });
    },
    onSettled: () => {
      livenessBusyRef.current = false;
    },
    onSuccess: (data) => {
      livenessBufferRef.current = [];
      setLivenessBufferedCount(0);
      setSession(data);
      if (data.status === "AWAITING_AUTHORIZATION" && data.liveness_status === "LIVE") {
        setLiveHint(null);
        setClientError(null);
        if (data.customer_name) {
          handleCustomerRecognizedEvent({ sessionId: data.id, customerName: data.customer_name });
        }
      } else if (data.status === "FAILED") {
        setLiveHint(data.failure_reason || "Active liveness rejected. Static photos are not allowed.");
      } else if (data.status === "AWAITING_AUTHORIZATION") {
        setLiveHint(
          data.failure_reason?.replace(/^EXPRESS_GESTURE_NOT_DETECTED:\s*/i, "") ||
            data.liveness_challenge_prompt ||
            "Perform the requested head movement clearly in front of the camera.",
        );
      }
    },
    onError: (err: unknown) => {
      livenessBufferRef.current = [];
      setLivenessBufferedCount(0);
      const msg = (err as { message?: string })?.message || "Active liveness check could not complete.";
      setLiveHint(msg);
    },
  });

  // Poll backend for genuine customer mobile authorization once active liveness is LIVE
  useEffect(() => {
    if (session?.status !== "AWAITING_AUTHORIZATION" || session.liveness_status !== "LIVE" || !session.id) {
      return;
    }
    const sessionId = session.id;
    let cancelled = false;
    const poll = async () => {
      try {
        const latest = await api.getPayment(sessionId);
        if (!cancelled && latest.status !== "AWAITING_AUTHORIZATION") {
          setSession(latest);
          if (latest.status === "SUCCEEDED") {
            void queryClient.invalidateQueries({ queryKey: ["merchantAnalytics"] });
            void queryClient.invalidateQueries({ queryKey: ["merchantTransactions"] });
            void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
            void queryClient.invalidateQueries({ queryKey: ["records"] });
          }
        }
      } catch {
        // Keep polling gently until session completes or expires
      }
    };
    const timer = setInterval(() => void poll(), 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [session?.id, session?.status, session?.liveness_status, queryClient]);

  const authorizeMutation = useMutation({
    mutationFn: async (confirmed: boolean) => {
      if (confirmed) {
        throw new Error("Merchant terminal cannot authorize wallet debits; customer must approve on their own authenticated device.");
      }
      return api.cancelPayment(session!.id);
    },
    onSuccess: (data) => {
      setSession(data);
      void queryClient.invalidateQueries({ queryKey: ["merchantAnalytics"] });
      void queryClient.invalidateQueries({ queryKey: ["merchantTransactions"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["records"] });
    },
    onError: (err: unknown) => {
      const msg = (err as { message?: string })?.message || "Failed to update payment session.";
      setClientError(msg);
    },
  });

  function handleCreate() {
    if (activeAmount <= 0) {
      setClientError("Please enter a valid payment amount greater than ₹0.");
      return;
    }
    if (activeAmount > MAX_ALLOWED_AMOUNT) {
      setClientError(`Maximum allowable transaction limit is ₹${MAX_ALLOWED_AMOUNT.toLocaleString("en-IN")}.00.`);
      return;
    }
    setClientError(null);
    createPaymentMutation.mutate(activeAmount);
  }

  function handleReset() {
    scanBurstRef.current = null;
    livenessBufferRef.current = [];
    livenessBusyRef.current = false;
    setLivenessBufferedCount(0);
    setSession(null);
    setCountdown(120);
    setLiveHint(null);
    setClientError(null);
    createPaymentMutation.reset();
    scanMutation.reset();
    verifyLivenessMutation.reset();
    authorizeMutation.reset();
  }

  function handleRetryScan() {
    if (!session) return;
    if (session.status === "EXPIRED" || session.status === "FAILED") {
      const currentAmount = session.amount_rupees;
      handleReset();
      createPaymentMutation.mutate(currentAmount);
      return;
    }
    scanBurstRef.current = null;
    livenessBufferRef.current = [];
    livenessBusyRef.current = false;
    setLivenessBufferedCount(0);
    setLiveHint(null);
    setClientError(null);
    setCountdown(120);
    scanMutation.reset();
    verifyLivenessMutation.reset();
    setSession({
      ...session,
      status: "AWAITING_SCAN",
      failure_reason: undefined,
    });
  }

  const handleCapture = useCallback(
    (cap: Capture) => {
      if (!session) return;
      if (session.status === "AWAITING_SCAN") {
        if (scanMutation.isPending) return;
        if (!scanBurstRef.current) {
          scanBurstRef.current = cap;
          setLiveHint("Capturing second temporal frame for anti-spoof verification…");
          return;
        }
        const primary = scanBurstRef.current;
        scanBurstRef.current = null;
        scanMutation.mutate({ capture: primary, auxiliary_captures: [cap] });
        return;
      }

      if (
        session.status === "AWAITING_AUTHORIZATION" &&
        session.liveness_status !== "LIVE" &&
        (session.liveness_challenge_nonce || session.express_challenge_nonce)
      ) {
        if (verifyLivenessMutation.isPending || livenessBusyRef.current) return;
        const now = Date.now();
        if (livenessBufferRef.current.length === 0) {
          livenessBufferRef.current = [cap];
          livenessStartRef.current = now;
          setLivenessBufferedCount(1);
          setLiveHint(
            session.liveness_challenge_prompt
              ? `${session.liveness_challenge_prompt} (1/2 captured — perform movement now)`
              : "Gesture frame 1/2 captured — move naturally as instructed.",
          );
          return;
        }
        if (now - livenessStartRef.current < 300) {
          return;
        }
        const pair = [livenessBufferRef.current[0], cap];
        livenessBufferRef.current = [];
        livenessBusyRef.current = true;
        setLivenessBufferedCount(2);
        verifyLivenessMutation.mutate(pair);
      }
    },
    [scanMutation, verifyLivenessMutation, session],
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

  // Button state label
  const buttonStateLabel = useMemo(() => {
    if (createPaymentMutation.isPending) return "Creating Contactless Request…";
    if (session?.status === "AWAITING_SCAN") return "Waiting for Customer Scan…";
    if (session?.status === "AWAITING_AUTHORIZATION") return "Awaiting Customer Authorization";
    if (authorizeMutation.isPending) return "Debiting Wallet Funds…";
    if (session?.status === "SUCCEEDED") return "Payment Completed";
    if (session?.status === "FAILED") return `Retry Payment of ₹${activeAmount.toLocaleString("en-IN")}`;
    return `Request Contactless Payment of ₹${activeAmount.toLocaleString("en-IN")}`;
  }, [createPaymentMutation.isPending, session?.status, authorizeMutation.isPending, activeAmount]);

  const isButtonDisabled =
    createPaymentMutation.isPending ||
    authorizeMutation.isPending ||
    activeAmount <= 0 ||
    activeAmount > MAX_ALLOWED_AMOUNT ||
    session?.status === "AWAITING_SCAN" ||
    session?.status === "AWAITING_AUTHORIZATION";

  return (
    <div className="payment-terminal-container">
      {/* 1. COMPACT PAGE HEADING */}
      <div className="payment-page-head">
        <div style={{ minWidth: 0, flex: "1 1 480px" }}>
          <div className="payment-kicker" style={{ color: "#0F766E" }}>
            <CreditCard size={13} style={{ color: "#0D9488" }} />
            <span>Merchant Billing &amp; POS Desk</span>
          </div>
          <h1 className="payment-title" style={{ color: "#111827" }}>
            Payment Requests
          </h1>
          <p className="payment-desc" style={{ color: "#526579" }}>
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
                  ? "rgba(13, 148, 136, 0.12)"
                  : terminalOnline === "connecting"
                    ? "rgba(245, 158, 11, 0.12)"
                    : "rgba(239, 68, 68, 0.12)",
              border:
                terminalOnline === "online"
                  ? "1px solid rgba(13, 148, 136, 0.35)"
                  : terminalOnline === "connecting"
                    ? "1px solid rgba(245, 158, 11, 0.35)"
                    : "1px solid rgba(239, 68, 68, 0.35)",
              color:
                terminalOnline === "online"
                  ? "#0F766E"
                  : terminalOnline === "connecting"
                    ? "#D97706"
                    : "#DC2626",
            }}
          >
            <span
              style={{
                width: "7px",
                height: "7px",
                borderRadius: "50%",
                background:
                  terminalOnline === "online"
                    ? "#0D9488"
                    : terminalOnline === "connecting"
                      ? "#F59E0B"
                      : "#EF4444",
                boxShadow:
                  terminalOnline === "online"
                    ? "0 0 6px #0D9488"
                    : "none",
                display: "inline-block",
              }}
            />
            <span>
              {terminalOnline === "online"
                ? "Terminal #001 Online"
                : terminalOnline === "connecting"
                  ? "Terminal Connecting…"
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
                  ? "rgba(13, 148, 136, 0.12)"
                  : "rgba(245, 158, 11, 0.12)",
              border:
                soundEnabled && audioUnlocked
                  ? "1px solid rgba(13, 148, 136, 0.35)"
                  : "1px solid rgba(245, 158, 11, 0.35)",
              color: soundEnabled && audioUnlocked ? "#0F766E" : "#B45309",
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
        <div className="payment-card payment-card-left" style={{ borderColor: "#B7E4DC" }}>
          {/* Card Header */}
          <div className="payment-card-header">
            <div>
              <h2 className="payment-card-title" style={{ color: "#111827" }}>
                Create Contactless Payment Request
              </h2>
              <p className="payment-card-sub" style={{ color: "#526579" }}>
                Configure amount, order details, and target checkout terminal.
              </p>
            </div>
            <span
              className="payment-biometric-badge"
              style={{
                background: "#E6F7F4",
                border: "1px solid #B7E4DC",
                color: "#0F766E",
              }}
            >
              <Sparkles size={11} style={{ color: "#0D9488" }} />
              Zero-Click Biometrics
            </span>
          </div>

          {/* Section A: Payment Amount Input & Quick Chips */}
          <div className="payment-field-group">
            <label className="payment-field-label">
              <span style={{ color: "#111827" }}>Payment Amount</span>
              <span style={{ fontSize: "0.72rem", color: "#526579", fontWeight: 500 }}>
                INR currency (max ₹5,000)
              </span>
            </label>
            <div className="payment-amount-wrap" style={{ borderColor: activeAmount > MAX_ALLOWED_AMOUNT ? "#EF4444" : "#B7E4DC" }}>
              <span className="payment-amount-symbol" style={{ color: "#0D9488" }}>₹</span>
              <input
                type="number"
                min="1"
                max={MAX_ALLOWED_AMOUNT}
                step="any"
                required
                value={useCustom ? customAmount : activeAmount}
                onChange={(e) => {
                  setCustomAmount(e.target.value);
                  setUseCustom(true);
                  if (Number(e.target.value) > MAX_ALLOWED_AMOUNT) {
                    setClientError(`Amount exceeds maximum per-transaction limit of ₹${MAX_ALLOWED_AMOUNT.toLocaleString("en-IN")}.00.`);
                  } else {
                    setClientError(null);
                  }
                }}
                className="payment-amount-input"
                placeholder="500"
                style={{ color: "#111827" }}
              />
            </div>

            {/* Quick Amount Chips */}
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
                      setClientError(null);
                    }}
                    className={`payment-chip ${isSelected ? "selected" : ""}`}
                    style={
                      isSelected
                        ? {
                            background: "#0D9488",
                            borderColor: "#0D9488",
                            color: "#FFFFFF",
                          }
                        : {
                            background: "#F0FAF8",
                            borderColor: "#B7E4DC",
                            color: "#111827",
                          }
                    }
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
              <span style={{ color: "#111827" }}>Order ID</span>
              <button
                type="button"
                onClick={() => setOrderId("DMART-2026-" + Math.floor(10000 + Math.random() * 90000))}
                style={{
                  background: "none",
                  border: "none",
                  color: "#0D9488",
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
              style={{ borderColor: "#B7E4DC", color: "#111827" }}
            />
          </div>

          {/* Section C: Assigned POS Terminal */}
          <div className="payment-field-group">
            <label className="payment-field-label">
              <span style={{ color: "#111827" }}>Assigned POS Terminal</span>
            </label>
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="payment-select"
              style={{ borderColor: "#B7E4DC", color: "#111827" }}
            >
              <option value="DEV-101">FACEPAY TERMINAL #001 (Counter 1 - Main) • Active</option>
              <option value="DEV-102">FACEPAY TERMINAL #002 (Express Kiosk 2) • Active</option>
            </select>
            <span style={{ fontSize: "0.7rem", color: "#526579", display: "block", marginTop: "1px" }}>
              Hardware device connected to Counter 1 optical scanner &amp; camera.
            </span>
          </div>

          {/* Section D: Item Details / Note */}
          <div className="payment-field-group">
            <label className="payment-field-label">
              <span style={{ color: "#111827" }}>Item Details / Note</span>
            </label>
            <input
              type="text"
              placeholder="e.g. D-Mart Retail Purchase"
              value={itemNote}
              onChange={(e) => setItemNote(e.target.value)}
              className="payment-text-input"
              style={{ borderColor: "#B7E4DC", color: "#111827" }}
            />
          </div>

          {/* Inline Error Notification Banner */}
          {clientError && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 12px",
                borderRadius: "8px",
                background: "#FEF2F2",
                border: "1px solid #FECACA",
                color: "#991B1B",
                fontSize: "0.8rem",
                fontWeight: 600,
                marginBottom: "8px",
              }}
            >
              <AlertCircle size={15} style={{ flexShrink: 0, color: "#DC2626" }} />
              <span>{clientError}</span>
            </div>
          )}

          {/* Section E: Primary Action Button */}
          <div style={{ paddingTop: "2px" }}>
            <button
              type="button"
              onClick={handleCreate}
              disabled={isButtonDisabled}
              className="payment-primary-btn"
              style={{
                background: isButtonDisabled ? "#94A3B8" : "#0D9488",
                borderColor: isButtonDisabled ? "#94A3B8" : "#0F766E",
                color: "#FFFFFF",
                boxShadow: isButtonDisabled ? "none" : "0 2px 8px rgba(13, 148, 136, 0.35)",
              }}
            >
              <Scan size={17} />
              <span>{buttonStateLabel}</span>
            </button>

            {session && session.status !== "SUCCEEDED" && (
              <button
                type="button"
                onClick={handleReset}
                className="payment-cancel-btn"
                style={{ color: "#526579" }}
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
        <div className="payment-card payment-card-right" style={{ borderColor: "#B7E4DC" }}>
          {/* Status Card Header */}
          <div className="payment-card-header">
            <div>
              <h2 className="payment-card-title" style={{ color: "#111827" }}>
                Payment Status
              </h2>
              <p className="payment-card-sub" style={{ color: "#526579" }}>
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
                    ? "rgba(13, 148, 136, 0.15)"
                    : session?.status === "AWAITING_SCAN"
                      ? "rgba(245, 158, 11, 0.15)"
                      : session?.status === "AWAITING_AUTHORIZATION"
                        ? "rgba(13, 148, 136, 0.15)"
                        : session?.status === "FAILED" || session?.status === "EXPIRED"
                          ? "rgba(239, 68, 68, 0.15)"
                          : "#F0FAF8",
                color:
                  session?.status === "SUCCEEDED"
                    ? "#0F766E"
                    : session?.status === "AWAITING_SCAN"
                      ? "#D97706"
                      : session?.status === "AWAITING_AUTHORIZATION"
                        ? "#0F766E"
                        : session?.status === "FAILED" || session?.status === "EXPIRED"
                          ? "#DC2626"
                          : "#526579",
                border:
                  session?.status === "SUCCEEDED" || session?.status === "AWAITING_AUTHORIZATION"
                    ? "1px solid #B7E4DC"
                    : "1px solid transparent",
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
                      ? "#0D9488"
                      : session?.status === "AWAITING_SCAN"
                        ? "#F59E0B"
                        : session?.status === "AWAITING_AUTHORIZATION"
                          ? "#0D9488"
                          : session?.status === "FAILED" || session?.status === "EXPIRED"
                            ? "#EF4444"
                            : "#94A3B8",
                  display: "inline-block",
                }}
              />
              <span>
                {session?.status === "SUCCEEDED"
                  ? "SUCCESS"
                  : session?.status === "AWAITING_SCAN"
                    ? "PENDING SCAN"
                    : session?.status === "AWAITING_AUTHORIZATION"
                      ? "VERIFIED - AWAITING AUTH"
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
                    borderRadius: "10px",
                    background: "#FEF2F2",
                    border: "1px solid #FECACA",
                    color: "#991B1B",
                    textAlign: "center",
                  }}
                >
                  <XCircle size={32} style={{ color: "#EF4444", margin: "0 auto 4px" }} />
                  <h3 style={{ fontSize: "1rem", fontWeight: 700, margin: "0 0 2px" }}>
                    {session.status === "EXPIRED" ? "Payment Request Expired" : "Payment Authorization Unsuccessful"}
                  </h3>
                  <p style={{ margin: "0 0 10px", fontSize: "0.78rem", color: "#B91C1C", lineHeight: 1.4 }}>
                    {session.failure_reason || "No registered biometric face match found or session expired."}
                  </p>
                  <Button
                    onClick={handleRetryScan}
                    style={{
                      height: "36px",
                      background: "#0D9488",
                      color: "#FFFFFF",
                      fontWeight: 700,
                      fontSize: "0.82rem",
                      borderRadius: "8px",
                    }}
                  >
                    <RefreshCw size={13} /> Retry Customer Scan
                  </Button>
                </div>
              ) : (
                <div className="scanner-standby-box" style={{ background: "#F0FAF8", borderColor: "#B7E4DC" }}>
                  {/* Biometric Oval Reticle with Scanning Laser */}
                  <div className="scanner-oval-reticle" style={{ borderColor: "#B7E4DC" }}>
                    <div className="reticle-corner reticle-tl" style={{ borderColor: "#0D9488" }} />
                    <div className="reticle-corner reticle-tr" style={{ borderColor: "#0D9488" }} />
                    <div className="reticle-corner reticle-bl" style={{ borderColor: "#0D9488" }} />
                    <div className="reticle-corner reticle-br" style={{ borderColor: "#0D9488" }} />
                    <div className="reticle-laser-line" style={{ background: "#0D9488", boxShadow: "0 0 8px #0D9488" }} />

                    <div style={{ textAlign: "center", zIndex: 2 }}>
                      <Camera size={26} style={{ color: "#0D9488", opacity: 0.9, margin: "0 auto 3px" }} />
                      <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#111827" }}>
                        Scanner Standby
                      </div>
                    </div>
                  </div>

                  <h3 style={{ fontSize: "0.96rem", fontWeight: 700, margin: "0 0 2px", color: "#111827" }}>
                    Waiting for Payment Request
                  </h3>
                  <p style={{ color: "#526579", fontSize: "0.78rem", margin: 0, lineHeight: 1.35, maxWidth: "340px" }}>
                    Enter order amount and click <strong>&quot;Request Contactless Payment&quot;</strong> to start customer face scan.
                  </p>
                </div>
              )}

              {/* Terminal Parameters Overview Table */}
              <div className="payment-details-table" style={{ background: "#F0FAF8", borderColor: "#B7E4DC" }}>
                <div className="payment-details-row">
                  <span style={{ color: "#526579" }}>Assigned Terminal</span>
                  <span style={{ fontWeight: 600, color: "#111827" }}>FACEPAY TERMINAL #001</span>
                </div>
                <div className="payment-details-row">
                  <span style={{ color: "#526579" }}>Requested Amount</span>
                  <span style={{ fontWeight: 800, color: "#0D9488" }}>₹{activeAmount.toLocaleString("en-IN")}</span>
                </div>
                <div className="payment-details-row">
                  <span style={{ color: "#526579" }}>Order Reference</span>
                  <span style={{ fontFamily: "ui-monospace, monospace", fontWeight: 600, color: "#111827" }}>{orderId}</span>
                </div>
                <div className="payment-details-row">
                  <span style={{ color: "#526579" }}>Customer Auth</span>
                  <span style={{ color: "#0F766E", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: "4px" }}>
                    <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: "#0D9488", display: "inline-block" }} />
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
                  background: "#F0FAF8",
                  borderRadius: "8px",
                  border: "1px solid #B7E4DC",
                }}
              >
                <div>
                  <span style={{ fontSize: "0.72rem", color: "#526579" }}>Order Reference: {orderId}</span>
                  <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "#0F766E", letterSpacing: "-0.01em" }}>
                    ₹{session.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </div>
                </div>

                <div
                  style={{
                    padding: "3px 8px",
                    borderRadius: "9999px",
                    background: countdown > 15 ? "#E6F7F4" : "rgba(239, 68, 68, 0.15)",
                    color: countdown > 15 ? "#0F766E" : "#DC2626",
                    border: countdown > 15 ? "1px solid #B7E4DC" : "1px solid rgba(239, 68, 68, 0.3)",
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
                    background: "#E6F7F4",
                    border: "1px solid #B7E4DC",
                    fontSize: "0.78rem",
                    color: "#0F766E",
                    lineHeight: 1.4,
                  }}
                >
                  {liveHint}
                </div>
              )}
            </div>
          )}

          {/* STATE 3: CUSTOMER MATCHED -> ACTIVE LIVENESS & GENUINE CUSTOMER CONSENT */}
          {session?.status === "AWAITING_AUTHORIZATION" && (
            <div style={{ textAlign: "center", display: "grid", gap: "10px", padding: "8px 0" }}>
              <div
                style={{
                  width: "52px",
                  height: "52px",
                  borderRadius: "50%",
                  background: session.liveness_status === "LIVE" ? "#E6F7F4" : "#FEF3C7",
                  border: session.liveness_status === "LIVE" ? "1px solid #B7E4DC" : "1px solid #FDE68A",
                  color: session.liveness_status === "LIVE" ? "#0D9488" : "#D97706",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto",
                  boxShadow: "0 2px 8px rgba(13, 148, 136, 0.2)",
                }}
              >
                {session.liveness_status === "LIVE" ? <UserCheck size={28} /> : <ShieldCheck size={28} />}
              </div>

              <div>
                <span
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: "9999px",
                    background: session.liveness_status === "LIVE" ? "#E6F7F4" : "#FEF3C7",
                    border: session.liveness_status === "LIVE" ? "1px solid #B7E4DC" : "1px solid #FDE68A",
                    color: session.liveness_status === "LIVE" ? "#0F766E" : "#92400E",
                  }}
                >
                  {session.liveness_status === "LIVE"
                    ? "Biometric Face Matched & Active Liveness Verified ✓"
                    : "Face Matched · Active Liveness Required"}
                </span>
                <h3 style={{ fontSize: "1.3rem", fontWeight: 800, margin: "6px 0 2px", color: "#111827" }}>
                  {session.customer_name || "Matched Account"}
                </h3>
                <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#0D9488" }}>
                  ₹{session.amount_rupees.toFixed(2)}
                </div>
              </div>

              {/* Verified Details Card */}
              <div
                style={{
                  background: "#F0FAF8",
                  border: "1px solid #B7E4DC",
                  borderRadius: "8px",
                  padding: "8px 12px",
                  fontSize: "0.78rem",
                  display: "grid",
                  gap: "4px",
                  textAlign: "left",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#526579" }}>Terminal:</span>
                  <span style={{ fontWeight: 600, color: "#111827" }}>{session.device_id || selectedDeviceId}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#526579" }}>Order ID:</span>
                  <span style={{ fontFamily: "ui-monospace, monospace", fontWeight: 600, color: "#111827" }}>{orderId}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#526579" }}>Security:</span>
                  <span
                    style={{
                      color: session.liveness_status === "LIVE" ? "#0F766E" : "#B45309",
                      fontWeight: 700,
                    }}
                  >
                    {session.liveness_status === "LIVE"
                      ? "Active Liveness Passed (Live Human)"
                      : "Active Liveness Gesture Required"}
                  </span>
                </div>
              </div>

              {session.liveness_status !== "LIVE" ? (
                <div style={{ display: "grid", gap: "8px", textAlign: "left" }}>
                  <div
                    style={{
                      padding: "8px 12px",
                      borderRadius: "8px",
                      background: "#FEFCE8",
                      border: "1px solid #FDE047",
                      color: "#713F12",
                      fontSize: "0.8rem",
                      fontWeight: 600,
                      lineHeight: 1.4,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "2px" }}>
                      <span>RANDOMIZED LIVE CHALLENGE</span>
                      <span>Gesture {livenessBufferedCount}/2</span>
                    </div>
                    <div>
                      {liveHint ||
                        session.liveness_challenge_prompt ||
                        "Perform the requested live head movement clearly to prove physical human presence."}
                    </div>
                  </div>
                </div>
              ) : (
                <p
                  style={{
                    margin: 0,
                    padding: "8px 10px",
                    borderRadius: "8px",
                    background: "#F0FAF8",
                    border: "1px solid #B7E4DC",
                    fontSize: "0.8rem",
                    color: "#0F766E",
                    lineHeight: 1.4,
                  }}
                >
                  Active liveness confirmed. Waiting for <strong>{session.customer_name || "the customer"}</strong> to tap{" "}
                  <strong>Approve &amp; Pay</strong> in their authenticated FacePay app (<code>/user/dashboard</code>).
                </p>
              )}

              <div style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
                <Button
                  variant="outline"
                  onClick={() => authorizeMutation.mutate(false)}
                  disabled={authorizeMutation.isPending}
                  style={{ flex: 1, height: "40px", fontSize: "0.88rem", borderColor: "#B7E4DC", color: "#526579" }}
                >
                  {authorizeMutation.isPending ? "Cancelling…" : "Cancel Request (No Charge)"}
                </Button>
              </div>
            </div>
          )}

          {/* Persistent single camera instance across scan & active liveness to avoid hardware restart/blinking */}
          {session &&
            (session.status === "AWAITING_SCAN" ||
              (session.status === "AWAITING_AUTHORIZATION" && session.liveness_status !== "LIVE")) && (
              <BiometricCameraScanner
                key="live-scanner"
                isActive={true}
                isScanning={
                  session.status === "AWAITING_SCAN"
                    ? scanMutation.isPending
                    : verifyLivenessMutation.isPending
                }
                liveHint={liveHint}
                onCaptureFrame={handleCapture}
                onCancelScan={handleReset}
              />
            )}

          {/* STATE 4: PAYMENT SUCCESSFUL & OFFICIAL RECEIPT */}
          {session?.status === "SUCCEEDED" && (
            <div style={{ display: "grid", gap: "10px" }}>
              {/* Success Header Block */}
              <div
                style={{
                  textAlign: "center",
                  padding: "10px 12px",
                  background: "#E6F7F4",
                  borderRadius: "8px",
                  border: "1px solid #B7E4DC",
                }}
              >
                <div
                  style={{
                    width: "44px",
                    height: "44px",
                    borderRadius: "50%",
                    background: "#0D9488",
                    color: "#FFFFFF",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    margin: "0 auto 4px",
                    boxShadow: "0 2px 8px rgba(13, 148, 136, 0.35)",
                  }}
                >
                  <CheckCircle2 size={24} />
                </div>
                <h3 style={{ fontSize: "1.15rem", fontWeight: 800, color: "#0F766E", margin: "0 0 2px" }}>
                  Payment Successful
                </h3>
                <div style={{ fontSize: "1.65rem", fontWeight: 800, color: "#0D9488", letterSpacing: "-0.01em" }}>
                  ₹{session.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </div>
                <span style={{ fontSize: "0.72rem", color: "#0F766E", fontWeight: 700, display: "inline-block", marginTop: "1px" }}>
                  ● Atomic Ledger Settlement Confirmed
                </span>
              </div>

              {/* Professional Receipt Panel */}
              <div
                style={{
                  background: "#F0FAF8",
                  border: "1px dashed #B7E4DC",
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
                    borderBottom: "1px dashed #B7E4DC",
                    color: "#111827",
                    letterSpacing: "0.06em",
                  }}
                >
                  FACEPAY OFFICIAL PAYMENT RECEIPT
                </div>

                <div style={{ display: "grid", gap: "4px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "#526579" }}>Receipt:</span>
                    <span style={{ fontWeight: 700, color: "#111827" }}>
                      {session.receipt?.receipt_number || "RCP-" + session.id.slice(0, 8).toUpperCase()}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "#526579" }}>Store:</span>
                    <span style={{ fontWeight: 600, color: "#111827" }}>{session.receipt?.merchant_name || "D-Mart - Store 001"}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "#526579" }}>Customer:</span>
                    <span style={{ fontWeight: 600, color: "#111827" }}>{session.customer_name || "Enrolled Customer"}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "#526579" }}>Order Ref:</span>
                    <span style={{ color: "#111827" }}>{orderId}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "#526579" }}>Terminal:</span>
                    <span style={{ color: "#111827" }}>{session.device_id || selectedDeviceId}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "#526579" }}>Modality:</span>
                    <span style={{ color: "#0F766E", fontWeight: 700 }}>ArcFace Biometrics (Live Match)</span>
                  </div>

                  <div
                    style={{
                      borderTop: "1px dashed #B7E4DC",
                      marginTop: "4px",
                      paddingTop: "6px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: "1.08rem",
                      fontWeight: 800,
                      color: "#0D9488",
                    }}
                  >
                    <span>TOTAL PAID:</span>
                    <span>₹{session.amount_rupees.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {/* Action Buttons: Print, Download, New Checkout */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                <Button
                  variant="outline"
                  onClick={() => window.print()}
                  style={{ height: "36px", borderColor: "#B7E4DC", color: "#111827", fontSize: "0.82rem" }}
                >
                  <Printer size={14} />
                  Print Receipt
                </Button>
                <Button
                  variant="outline"
                  onClick={handleDownloadReceipt}
                  style={{ height: "36px", borderColor: "#B7E4DC", color: "#111827", fontSize: "0.82rem" }}
                >
                  <Download size={14} />
                  Download
                </Button>
              </div>

              <Button
                onClick={handleReset}
                style={{
                  width: "100%",
                  height: "42px",
                  background: "#0D9488",
                  color: "#FFFFFF",
                  fontWeight: 700,
                  fontSize: "0.92rem",
                  borderRadius: "8px",
                  boxShadow: "0 3px 10px rgba(13, 148, 136, 0.3)",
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
