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
  const [orderId, setOrderId] = useState<string>("FP-2026-00128");
  const [itemNote, setItemNote] = useState<string>("FacePay Retail Purchase");
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(mock ? "DEV-101" : "");
  const [showRegisterTerminal, setShowRegisterTerminal] = useState<boolean>(false);
  const [newTerminalName, setNewTerminalName] = useState<string>("");
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [session, setSession] = useState<PaymentSession | null>(null);
  const [countdown, setCountdown] = useState<number>(120);
  const [liveHint, setLiveHint] = useState<string | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const scanGenTokenRef = useRef(0);

  const activeAmount = useCustom ? Number(customAmount) || 0 : amountRupees;

  const merchantDevicesQuery = useQuery({
    queryKey: ["merchantDevices"],
    queryFn: () => api.merchantDevices(),
    enabled: !mock,
    staleTime: 20_000,
  });

  const availableDevices = useMemo(() => {
    if (mock) {
      return [
        {
          id: "DEV-101",
          store_id: "STR-101",
          store_name: "Demo Store",
          name: "Demo Terminal #001",
          device_type: "browser-rgb",
          status: "Active",
          ready: true,
          message: "Mock terminal ready",
        },
      ];
    }
    return merchantDevicesQuery.data?.devices ?? [];
  }, [mock, merchantDevicesQuery.data?.devices]);

  const activeDevices = useMemo(
    () => availableDevices.filter((d) => (d.status || "").toLowerCase() === "active"),
    [availableDevices],
  );

  useEffect(() => {
    if (mock) return;
    if (!activeDevices.length) {
      setSelectedDeviceId("");
      return;
    }
    if (!activeDevices.some((d) => d.id === selectedDeviceId)) {
      setSelectedDeviceId(activeDevices[0].id);
    }
  }, [mock, activeDevices, selectedDeviceId]);

  const selectedDevice = useMemo(
    () => availableDevices.find((d) => d.id === selectedDeviceId) ?? null,
    [availableDevices, selectedDeviceId],
  );

  const terminalOnline = useMemo(() => {
    if (mock) return "online";
    if (merchantDevicesQuery.isLoading) return "connecting";
    if (merchantDevicesQuery.isError) return "offline";
    return activeDevices.length > 0 ? "online" : "offline";
  }, [mock, merchantDevicesQuery.isLoading, merchantDevicesQuery.isError, activeDevices.length]);

  const registerDeviceMutation = useMutation({
    mutationFn: (name: string) =>
      api.registerMerchantDevice({
        name: name.trim(),
        store_id: merchantDevicesQuery.data?.stores?.[0]?.id,
        device_type: "browser-rgb",
      }),
    onSuccess: async (created) => {
      setRegisterError(null);
      setNewTerminalName("");
      setShowRegisterTerminal(false);
      setSelectedDeviceId(created.id);
      setClientError(null);
      await queryClient.invalidateQueries({ queryKey: ["merchantDevices"] });
      await queryClient.invalidateQueries({ queryKey: ["records"] });
    },
    onError: (err: unknown) => {
      setRegisterError(
        (err as { message?: string })?.message || "Failed to register POS terminal.",
      );
    },
  });

  const createPaymentMutation = useMutation({
    mutationFn: (amount: number) => {
      const paise = Math.round(amount * 100);
      return api.createPayment(paise, selectedDeviceId);
    },
    onSuccess: (data) => {
      scanGenTokenRef.current += 1;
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
    mutationFn: ({ capture, frames }: { capture: Capture; frames?: string[] }) => {
      return api.scanPayment(
        session!.id,
        capture,
        session?.challenge_nonce || undefined,
        frames,
      );
    },
    onSuccess: (data) => {
      if (data.status === "AWAITING_AUTHORIZATION" || data.status === "SUCCEEDED") {
        scanGenTokenRef.current += 1;
        setSession(data);
        setLiveHint(null);
        if (data.status === "AWAITING_AUTHORIZATION" && data.customer_name) {
          handleCustomerRecognizedEvent({ sessionId: data.id, customerName: data.customer_name });
        }
        return;
      }

      if (data.challenge_nonce) {
        setSession((prev) =>
          prev
            ? {
                ...prev,
                challenge_nonce: data.challenge_nonce,
                challenge_action: data.challenge_action ?? prev.challenge_action,
                challenge_instruction: data.challenge_instruction ?? prev.challenge_instruction,
                challenge_expires_at: data.challenge_expires_at ?? prev.challenge_expires_at,
                liveness_status: data.liveness_status,
                attack_type: data.attack_type,
              }
            : prev,
        );
      }

      if (
        data.failure_reason?.includes("SPOOF_DETECTED") ||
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
        data.failure_reason?.includes("CHALLENGE_FAILED") ||
        data.failure_reason?.includes("CHALLENGE_EXPIRED")
      ) {
        const nextPrompt = data.challenge_instruction
          ? ` Next prompt: ${data.challenge_instruction}`
          : "";
        setLiveHint(`⚠️ Liveness action not verified — please follow the prompt naturally.${nextPrompt}`);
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
    onError: (err: unknown) => {
      const msg = (err as { message?: string })?.message || "Failed to authorize payment.";
      setClientError(msg);
    },
  });

  function handleCreate() {
    if (!selectedDeviceId) {
      setClientError("Select or register an active POS terminal before creating a payment request.");
      return;
    }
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
    scanGenTokenRef.current += 1;
    setSession(null);
    setCountdown(120);
    setLiveHint(null);
    setClientError(null);
    createPaymentMutation.reset();
    scanMutation.reset();
    authorizeMutation.reset();
  }

  async function handleRetryScan() {
    if (!session) return;
    if (session.status === "EXPIRED") {
      const currentAmount = session.amount_rupees;
      handleReset();
      createPaymentMutation.mutate(currentAmount);
      return;
    }
    setLiveHint(null);
    setClientError(null);
    setCountdown(120);
    scanMutation.reset();
    try {
      const refreshed = await api.refreshPaymentChallenge(session.id);
      setSession(refreshed);
    } catch (err: unknown) {
      const msg = (err as { message?: string })?.message || "Could not refresh liveness challenge. Please retry.";
      setClientError(msg);
      setSession({
        ...session,
        status: "AWAITING_SCAN",
        failure_reason: undefined,
      });
    }
  }

  const handleCapture = useCallback(
    (cap: Capture, frames?: string[]) => {
      if (scanMutation.isPending || !session || session.status !== "AWAITING_SCAN") {
        return;
      }
      scanMutation.mutate({ capture: cap, frames });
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
Store:          ${rc?.merchant_name || selectedDevice?.store_name || "FacePay Merchant"}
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
    (!mock && merchantDevicesQuery.isLoading) ||
    !selectedDeviceId ||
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
                ? `${selectedDevice?.name || "POS Terminal"} Online`
                : terminalOnline === "connecting"
                  ? "Loading Terminals…"
                  : "No Active Terminal"}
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
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
              <label className="payment-field-label" htmlFor="pos-terminal-select" style={{ marginBottom: 0 }}>
                <span style={{ color: "#111827" }}>Assigned POS Terminal</span>
              </label>
              {!mock && (
                <button
                  type="button"
                  onClick={() => {
                    setRegisterError(null);
                    setShowRegisterTerminal((v) => !v);
                  }}
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    color: "#0F766E",
                    background: "none",
                    border: "none",
                    padding: 0,
                    cursor: "pointer",
                  }}
                >
                  {showRegisterTerminal ? "Close" : "+ Register terminal"}
                </button>
              )}
            </div>

            {!mock && merchantDevicesQuery.isLoading ? (
              <div style={{ fontSize: "0.8rem", color: "#526579", padding: "8px 0" }}>
                Loading store POS terminals…
              </div>
            ) : !mock && merchantDevicesQuery.isError ? (
              <div
                style={{
                  fontSize: "0.78rem",
                  color: "#991B1B",
                  background: "#FEF2F2",
                  border: "1px solid #FECACA",
                  borderRadius: "8px",
                  padding: "8px 10px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <span>
                  {(merchantDevicesQuery.error as { message?: string })?.message ||
                    "Could not load POS terminals."}
                </span>
                <button
                  type="button"
                  onClick={() => void merchantDevicesQuery.refetch()}
                  className="btn outline small"
                >
                  Retry
                </button>
              </div>
            ) : activeDevices.length === 0 ? (
              <div
                style={{
                  fontSize: "0.78rem",
                  color: "#92400E",
                  background: "#FFFBEB",
                  border: "1px solid #FDE68A",
                  borderRadius: "8px",
                  padding: "8px 10px",
                }}
              >
                No active POS terminals registered for your store yet. Register a terminal to create payment requests.
              </div>
            ) : (
              <select
                id="pos-terminal-select"
                aria-label="Assigned POS Terminal"
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                className="payment-select"
                style={{ borderColor: "#B7E4DC", color: "#111827" }}
              >
                {activeDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.id}) • {d.store_name || "Store"} • {d.status}
                  </option>
                ))}
              </select>
            )}

            {!mock && showRegisterTerminal && (
              <div
                style={{
                  marginTop: "6px",
                  padding: "10px",
                  borderRadius: "8px",
                  border: "1px solid #B7E4DC",
                  background: "#F0FDFA",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                }}
              >
                <div style={{ display: "flex", gap: "8px" }}>
                  <input
                    type="text"
                    placeholder="e.g. Counter 1 Optical POS"
                    value={newTerminalName}
                    onChange={(e) => setNewTerminalName(e.target.value)}
                    aria-label="New terminal name"
                    className="payment-text-input"
                    style={{ borderColor: "#99F6E4", color: "#111827", flex: 1 }}
                  />
                  <button
                    type="button"
                    disabled={registerDeviceMutation.isPending || newTerminalName.trim().length < 2}
                    onClick={() => registerDeviceMutation.mutate(newTerminalName)}
                    className="btn primary small"
                  >
                    {registerDeviceMutation.isPending ? "Saving…" : "Save"}
                  </button>
                </div>
                {registerError && (
                  <span style={{ fontSize: "0.75rem", color: "#991B1B" }}>{registerError}</span>
                )}
              </div>
            )}

            <span style={{ fontSize: "0.7rem", color: "#526579", display: "block", marginTop: "1px" }}>
              {selectedDevice
                ? `Linked to ${selectedDevice.store_name} (${selectedDevice.device_type}).`
                : "Select or register a terminal belonging to your approved store."}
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

              {session.challenge_instruction && (
                <div
                  data-testid="payment-challenge-banner"
                  style={{
                    padding: "8px 12px",
                    borderRadius: "8px",
                    background: "#F0FDF4",
                    border: "1px solid #86EFAC",
                    fontSize: "0.82rem",
                    fontWeight: 700,
                    color: "#14532D",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                  }}
                >
                  <span>Liveness Check: {session.challenge_instruction}</span>
                  <span style={{ fontSize: "0.7rem", fontWeight: 600, color: "#15803D", whiteSpace: "nowrap" }}>
                    Server Challenge
                  </span>
                </div>
              )}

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

              {/* Real Responsive Biometric Camera Scanner */}
              <BiometricCameraScanner
                isActive={session.status === "AWAITING_SCAN"}
                isScanning={scanMutation.isPending}
                liveHint={liveHint}
                challengeAction={session.challenge_action}
                challengeInstruction={session.challenge_instruction}
                challengeNonce={session.challenge_nonce}
                onCaptureFrame={handleCapture}
                onCancelScan={handleReset}
              />
            </div>
          )}

          {/* STATE 3: CUSTOMER IDENTIFIED -> AWAITING EXPLICIT AUTHORIZATION */}
          {session?.status === "AWAITING_AUTHORIZATION" && (
            <div style={{ textAlign: "center", display: "grid", gap: "10px", padding: "8px 0" }}>
              <div
                style={{
                  width: "52px",
                  height: "52px",
                  borderRadius: "50%",
                  background: "#E6F7F4",
                  border: "1px solid #B7E4DC",
                  color: "#0D9488",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto",
                  boxShadow: "0 2px 8px rgba(13, 148, 136, 0.2)",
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
                    background: session.liveness_status === "LIVE" ? "#E6F7F4" : "#FEF2F2",
                    border: session.liveness_status === "LIVE" ? "1px solid #B7E4DC" : "1px solid #FECACA",
                    color: session.liveness_status === "LIVE" ? "#0F766E" : "#991B1B",
                  }}
                >
                  {session.liveness_status === "LIVE"
                    ? "Biometric Face Matched & Liveness Verified ✓"
                    : "Liveness Verification Required"}
                </span>
                <h3 style={{ fontSize: "1.3rem", fontWeight: 800, margin: "6px 0 2px", color: "#111827" }}>
                  {session.customer_name || "Enrolled Customer"}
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
                      color: session.liveness_status === "LIVE" ? "#0F766E" : "#991B1B",
                      fontWeight: 700,
                    }}
                  >
                    {session.liveness_status === "LIVE"
                      ? "Optical Liveness Passed (Live Human)"
                      : "Optical Liveness Unverified"}
                  </span>
                </div>
              </div>

              <p style={{ margin: 0, fontSize: "0.8rem", color: "#526579", lineHeight: 1.4 }}>
                Customer verified. Confirm to execute atomic double-entry wallet debit and complete checkout.
              </p>

              <div style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
                <Button
                  onClick={() => authorizeMutation.mutate(true)}
                  disabled={authorizeMutation.isPending || session.liveness_status !== "LIVE"}
                  style={{
                    flex: 1,
                    height: "40px",
                    background: "#0D9488",
                    color: "#FFFFFF",
                    fontWeight: 700,
                    fontSize: "0.88rem",
                    borderRadius: "8px",
                    boxShadow: "0 2px 8px rgba(13, 148, 136, 0.3)",
                  }}
                >
                  {authorizeMutation.isPending ? "Debiting Funds…" : "Authorize & Pay"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => authorizeMutation.mutate(false)}
                  disabled={authorizeMutation.isPending}
                  style={{ flex: 1, height: "40px", fontSize: "0.88rem", borderColor: "#B7E4DC", color: "#526579" }}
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
