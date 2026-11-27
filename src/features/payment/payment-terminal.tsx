"use client";
import { useState, useEffect, useCallback } from "react";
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
} from "lucide-react";
import { api } from "@/lib/api/client";
import type { PaymentSession, Capture } from "@/types";
import { CaptureStation } from "@/components/camera/capture-station";
import { PageTitle, Loading, Badge } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

const PRESET_AMOUNTS = [500, 850, 5000, 50000];

export function PaymentTerminalFeature({ mock = false }: { mock?: boolean }) {
  const queryClient = useQueryClient();
  const [amountRupees, setAmountRupees] = useState<number>(50000);
  const [customAmount, setCustomAmount] = useState<string>("50000");
  const [useCustom, setUseCustom] = useState(false);
  const [orderId, setOrderId] = useState<string>("DMART-2026-00128");
  const [itemNote, setItemNote] = useState<string>("D-Mart Retail Purchase");
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [customerPassword, setCustomerPassword] = useState<string>("");
  const [consentError, setConsentError] = useState<string | null>(null);
  const [session, setSession] = useState<PaymentSession | null>(null);
  const [countdown, setCountdown] = useState<number>(15);
  const [liveHint, setLiveHint] = useState<string | null>(null);

  const scannersQuery = useQuery({
    queryKey: ["scanners"],
    queryFn: () => api.scanners(),
  });

  useEffect(() => {
    const owned = (scannersQuery.data || []).filter((d) => d?.id && d.id !== "DEV-VIRTUAL-01");
    if (!selectedDeviceId && owned.length > 0) {
      setSelectedDeviceId(owned[0].id);
    }
  }, [scannersQuery.data, selectedDeviceId]);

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
      } else if (data.failure_reason?.includes("SPOOF_DETECTED") || data.liveness_status === "SPOOF_DETECTED" || data.liveness_status === "SPOOF") {
        setSession(data);
        const attack = data.attack_type && data.attack_type !== "NONE" ? ` [${data.attack_type}]` : "";
        setLiveHint(`⚠️ Presentation Attack Detected${attack}: Physical live face required. Printed photos and electronic screen displays are strictly prohibited.`);
      } else if (data.failure_reason?.includes("REPLAY_ATTACK_DETECTED")) {
        setSession(data);
        setLiveHint("⚠️ Frame Replay Detected: Re-submitting identical video or photo frames is prohibited.");
      } else if (data.failure_reason?.includes("LIVENESS_INCONCLUSIVE") || data.liveness_status === "LIVENESS_INCONCLUSIVE" || data.liveness_status === "INCONCLUSIVE") {
        setSession((cur) => cur ? { ...cur, challenge_nonce: data.challenge_nonce ?? cur.challenge_nonce } : data);
        setLiveHint("⚠️ Liveness Inconclusive: Optical reflection check failed. Please face the camera squarely in even lighting.");
      } else if (data.failure_reason?.includes("MODEL_UNAVAILABLE") || data.liveness_status === "MODEL_UNAVAILABLE") {
        setSession((cur) => cur ? { ...cur, challenge_nonce: data.challenge_nonce ?? cur.challenge_nonce } : data);
        setLiveHint("⚠️ Anti-Spoofing Model Unavailable: Face verification declined for security.");
      } else if (data.failure_reason?.includes("INSUFFICIENT_FUNDS") || data.failure_reason?.includes("UNVALIDATED_BIOMETRIC")) {
        setSession(data);
        setLiveHint(null);
      } else if (data.failure_reason?.includes("RETRY_REQUIRED") || data.failure_reason?.includes("VALIDATION_FAILED") || data.failure_reason?.includes("POOR_QUALITY") || data.failure_reason?.includes("NO_FACE") || data.failure_reason?.includes("MULTIPLE_FACES")) {
        setSession((cur) => cur ? { ...cur, challenge_nonce: data.challenge_nonce ?? cur.challenge_nonce } : data);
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
        } else if (data.failure_reason.includes("NO_FACE")) {
          msg = "Position your face clearly within the oval guide.";
        } else if (data.failure_reason.includes("LIVENESS_FAILED")) {
          msg = "Live face verification required. Please look naturally at the camera.";
        }
        setLiveHint(msg);
      } else if (data.failure_reason?.includes("UNKNOWN_USER")) {
        setSession((cur) => cur ? { ...cur, challenge_nonce: data.challenge_nonce ?? cur.challenge_nonce } : data);
        setLiveHint("Searching registered FacePay customer profiles... Hold face steady");
      } else {
        setSession((cur) => cur ? { ...cur, challenge_nonce: data.challenge_nonce ?? cur.challenge_nonce } : data);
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
              : cur
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [session?.id, session?.status]);

  // Poll backend settlement status while waiting for customer's own session approval
  useEffect(() => {
    if (!session || session.status !== "AWAITING_AUTHORIZATION") return;
    const sessionId = session.id;
    const poll = setInterval(async () => {
      try {
        const latest = await api.getPayment(sessionId);
        if (latest.status !== "AWAITING_AUTHORIZATION") {
          setSession(latest);
          void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
          void queryClient.invalidateQueries({ queryKey: ["records"] });
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 1500);
    return () => clearInterval(poll);
  }, [session?.id, session?.status, queryClient]);

  const authorizeMutation = useMutation({
    mutationFn: (payload: { confirmed: boolean; password?: string }) => {
      if (!payload.confirmed) {
        return api.cancelPayment(session!.id);
      }
      return api.customerConsent(session!.id, {
        confirmed: true,
        password: payload.password || "",
        expected_amount_paise: session!.amount_paise,
        expected_merchant_id: session!.merchant_user_id,
        idempotency_key: `TERM-K-${session!.id}-${crypto.randomUUID().slice(0, 8)}`,
      });
    },
    onSuccess: (data) => {
      setConsentError(null);
      setCustomerPassword("");
      setSession(data);
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["records"] });
    },
    onError: (err: unknown) => {
      setCustomerPassword("");
      setConsentError(err instanceof Error ? err.message : "Customer verification failed.");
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
    [scanMutation, session]
  );

  const devices = Array.from(
    new Map((scannersQuery.data || []).filter((d) => Boolean(d?.id)).map((d) => [d.id, d])).values()
  );

  return (
    <>
      <div style={{ marginBottom: "1.75rem" }}>
        <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#059669", letterSpacing: "0.08em", textTransform: "uppercase" }}>
          MERCHANT POS BILLING DESK
        </span>
        <h1 style={{ fontSize: "1.85rem", fontWeight: 800, margin: "0.35rem 0 0.4rem", color: "var(--text)" }}>
          Create Contactless Payment Request
        </h1>
        <p style={{ color: "var(--muted)", fontSize: "0.9rem", margin: 0 }}>
          Create an invoice session. The customer terminal will automatically capture and authorize the biometric scan with zero clicks.
        </p>
      </div>

      <div className="split-grid-equal">
        {/* Left Column: Payment Parameters */}
        <div className="card" style={{ padding: "1.75rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
            <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--muted)", letterSpacing: "0.06em", textTransform: "uppercase" }}>
              PAYMENT PARAMETERS
            </span>
            <span style={{ fontSize: "0.7rem", fontWeight: 700, padding: "0.2rem 0.55rem", borderRadius: "0.35rem", background: "rgba(16, 185, 129, 0.15)", color: "#059669" }}>
              CUSTOMER APPROVAL REQUIRED
            </span>
          </div>

          {/* Amount Field */}
          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{ fontSize: "0.85rem", fontWeight: 600, display: "block", marginBottom: "0.4rem" }}>
              Amount to Collect (₹)
            </label>
            <input
              type="number"
              min="1"
              value={useCustom ? customAmount : activeAmount}
              onChange={(e) => {
                setCustomAmount(e.target.value);
                setUseCustom(true);
              }}
              style={{
                width: "100%",
                padding: "0.8rem 1rem",
                fontSize: "1.5rem",
                fontWeight: 700,
                borderRadius: "0.5rem",
                border: "1px solid var(--line, #cbd5e1)",
              }}
            />

            {/* Quick Chips */}
            <div className="grid-4" style={{ gap: "0.5rem", marginTop: "0.6rem" }}>
              {PRESET_AMOUNTS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => {
                    setAmountRupees(amt);
                    setCustomAmount(amt.toString());
                    setUseCustom(false);
                  }}
                  style={{
                    padding: "0.5rem",
                    border: !useCustom && activeAmount === amt ? "2px solid #059669" : "1px solid var(--line, #cbd5e1)",
                    background: !useCustom && activeAmount === amt ? "rgba(16, 185, 129, 0.15)" : "transparent",
                    color: !useCustom && activeAmount === amt ? "#059669" : "inherit",
                    fontWeight: 700,
                    borderRadius: "0.4rem",
                    cursor: "pointer",
                    fontSize: "0.85rem",
                  }}
                >
                  ₹{amt.toLocaleString("en-IN")}
                </button>
              ))}
            </div>
          </div>

          {/* Order ID */}
          <div style={{ marginBottom: "1.25rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.35rem" }}>
              <label style={{ fontSize: "0.85rem", fontWeight: 600 }}>Order ID</label>
              <button
                type="button"
                onClick={() => setOrderId("DMART-2026-" + Math.floor(10000 + Math.random() * 90000))}
                style={{ background: "none", border: "none", color: "#059669", fontSize: "0.75rem", fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: "0.25rem" }}
              >
                <RefreshCw size={12} /> Regenerate
              </button>
            </div>
            <input
              type="text"
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              style={{ width: "100%", padding: "0.65rem 0.75rem", borderRadius: "0.5rem", border: "1px solid var(--line, #cbd5e1)", fontFamily: "monospace", fontSize: "0.9rem" }}
            />
          </div>

          {/* Assigned POS Terminal */}
          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{ fontSize: "0.85rem", fontWeight: 600, display: "block", marginBottom: "0.35rem" }}>
              Assigned POS Terminal
            </label>
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              style={{ width: "100%", padding: "0.65rem 0.75rem", borderRadius: "0.5rem", border: "1px solid var(--line, #cbd5e1)", fontSize: "0.9rem" }}
            >
              {devices.filter((d) => d.id !== "DEV-VIRTUAL-01").length === 0 ? (
                <option value="">No registered merchant terminal</option>
              ) : (
                devices
                  .filter((d) => d.id !== "DEV-VIRTUAL-01")
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.id})
                    </option>
                  ))
              )}
            </select>
          </div>

          {/* Item Details */}
          <div style={{ marginBottom: "1.5rem" }}>
            <label style={{ fontSize: "0.85rem", fontWeight: 600, display: "block", marginBottom: "0.35rem" }}>
              Item Details / Note
            </label>
            <input
              type="text"
              value={itemNote}
              onChange={(e) => setItemNote(e.target.value)}
              style={{ width: "100%", padding: "0.65rem 0.75rem", borderRadius: "0.5rem", border: "1px solid var(--line, #cbd5e1)", fontSize: "0.9rem" }}
            />
          </div>

          <Button
            onClick={handleCreate}
            disabled={createPaymentMutation.isPending || activeAmount <= 0 || !selectedDeviceId}
            style={{ width: "100%", padding: "0.85rem", background: "#059669", color: "#ffffff", fontWeight: 700, fontSize: "1rem" }}
          >
            {createPaymentMutation.isPending ? "Connecting to Terminal..." : `Request Contactless Payment of ₹${activeAmount.toLocaleString("en-IN")}`}
          </Button>
        </div>

        {/* Right Column: Terminal Standby OR Live Terminal Scanning */}
        <div>
          {!session || session.status === "FAILED" || session.status === "EXPIRED" ? (
            <div
              style={{
                background: "linear-gradient(135deg, #090d16 0%, #0f172a 100%)",
                borderRadius: "1rem",
                padding: "2rem",
                color: "#f8fafc",
                minHeight: "440px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.3)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.8rem", color: "#34d399", fontWeight: 600 }}>
                  <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: "#10b981", display: "inline-block" }} />
                  <span>FACEPAY TERMINAL #001</span>
                </div>
                <span style={{ fontSize: "0.7rem", fontWeight: 700, padding: "0.2rem 0.6rem", borderRadius: "0.35rem", background: "rgba(124, 58, 237, 0.2)", color: "#c4b5fd" }}>
                  AUTOMATIC BIOMETRIC TERMINAL
                </span>
              </div>

              <div style={{ textAlign: "center", padding: "2rem 1rem" }}>
                <div
                  style={{
                    width: "4rem",
                    height: "4rem",
                    borderRadius: "0.85rem",
                    background: "rgba(255, 255, 255, 0.05)",
                    border: "1px solid rgba(255, 255, 255, 0.1)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    margin: "0 auto 1.25rem",
                    color: "#94a3b8",
                  }}
                >
                  <Store size={28} />
                </div>
                <h3 style={{ fontSize: "1.25rem", fontWeight: 700, margin: "0 0 0.5rem" }}>Terminal Standby</h3>
                <p style={{ color: "#94a3b8", fontSize: "0.85rem", maxWidth: "300px", margin: "0 auto" }}>
                  Set order amount and click &quot;Request Contactless Payment&quot; to trigger the contactless camera terminal.
                </p>
              </div>

              <div style={{ fontSize: "0.75rem", color: "#64748b", textAlign: "center", paddingTop: "1rem", borderTop: "1px solid rgba(255, 255, 255, 0.08)" }}>
                Real-time WebSocket Synchronization Active (Multi-Tab Kiosk Telemetry)
              </div>
            </div>
          ) : session.status === "AWAITING_SCAN" ? (
            <div
              style={{
                background: "linear-gradient(135deg, #090d16 0%, #0f172a 100%)",
                borderRadius: "1rem",
                padding: "1.75rem",
                color: "#f8fafc",
                border: "1px solid rgba(255, 255, 255, 0.12)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
                <div>
                  <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>Order ID: {orderId}</span>
                  <div style={{ fontSize: "1.6rem", fontWeight: 800, color: "#34d399" }}>
                    ₹{session.amount_rupees.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <span style={{ fontSize: "0.8rem", fontWeight: 700, padding: "0.25rem 0.65rem", borderRadius: "1rem", background: countdown > 5 ? "rgba(16, 185, 129, 0.2)" : "rgba(239, 68, 68, 0.2)", color: countdown > 5 ? "#34d399" : "#f87171" }}>
                    <Timer size={14} style={{ display: "inline", marginRight: "0.25rem" }} />
                    {countdown}s
                  </span>
                  <Badge value="Awaiting Scan" />
                </div>
              </div>

              {/* Live Hint */}
              <div style={{ padding: "0.6rem 0.85rem", borderRadius: "0.4rem", background: "rgba(255, 255, 255, 0.08)", fontSize: "0.8rem", color: "#cbd5e1", marginBottom: "1rem" }}>
                {liveHint || "Position customer face within the biometric oval guide. Scanning is automatic."}
              </div>

              <CaptureStation
                mock={false}
                deviceId={session.device_id}
                autoStart={true}
                autoCapture={true}
                purpose="payment"
                onCapture={handleCapture}
              />

              <div style={{ marginTop: "1rem" }}>
                <Button variant="outline" onClick={handleReset} style={{ width: "100%", color: "#cbd5e1", borderColor: "rgba(255,255,255,0.2)" }}>
                  Cancel Payment Session
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

        {/* Step 3: Customer Identified -> Awaiting Explicit Authorization */}
        {session && session.status === "AWAITING_AUTHORIZATION" && (
          <div className="card" style={{ padding: "2rem", textAlign: "center" }}>
            <div
              style={{
                width: "4.5rem",
                height: "4.5rem",
                borderRadius: "50%",
                background: "rgba(20, 184, 166, 0.15)",
                color: "#0d9488",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 1.25rem",
              }}
            >
              <UserCheck style={{ width: "2.5rem", height: "2.5rem" }} />
            </div>

            <div style={{ display: "flex", gap: "0.5rem", justifyContent: "center", marginBottom: "0.5rem" }}>
              <Badge value="Identity Verified" />
              <Badge
                value={`Liveness: ${session.liveness_status || "LIVE"} (${Math.round((session.liveness_score || 0.95) * 100)}%)`}
              />
            </div>
            <h2 style={{ fontSize: "1.75rem", fontWeight: 700, margin: "0.5rem 0 0.25rem" }}>
              {session.customer_name || "Enrolled Customer"}
            </h2>
            <div style={{ fontSize: "2.5rem", fontWeight: 800, color: "#0f172a", margin: "0.75rem 0" }}>
              ₹{session.amount_rupees.toFixed(2)}
            </div>

            <div style={{ padding: "1rem", background: "#f8fafc", borderRadius: "0.75rem", border: "1px solid #e2e8f0", maxWidth: "480px", margin: "1rem auto 1.25rem", fontSize: "0.875rem", color: "#475569" }}>
              <ShieldCheck style={{ width: "1.25rem", height: "1.25rem", color: "#14b8a6", display: "inline-block", verticalAlign: "middle", marginRight: "0.5rem" }} />
              <strong>Customer Authorization Required:</strong> Biometric scan only identified the customer. Ask the customer to tap <strong>Approve &amp; Pay</strong> on their FacePay account (<code>/user/dashboard</code>), or verify their FacePay demo password below.
            </div>

            {consentError && (
              <p style={{ color: "#dc2626", fontSize: "0.85rem", fontWeight: 600, marginBottom: "0.75rem" }}>
                {consentError}
              </p>
            )}

            <div style={{ maxWidth: "420px", margin: "0 auto", display: "grid", gap: "0.75rem" }}>
              <input
                type="password"
                autoComplete="off"
                placeholder="Customer FacePay demo password (for single-device checkout)"
                value={customerPassword}
                onChange={(e) => setCustomerPassword(e.target.value)}
                style={{ width: "100%", padding: "0.7rem 0.9rem", borderRadius: "0.5rem", border: "1px solid #cbd5e1", fontSize: "0.9rem" }}
              />
              <div style={{ display: "flex", gap: "1rem", justifyContent: "center" }}>
                <Button
                  onClick={() => authorizeMutation.mutate({ confirmed: true, password: customerPassword })}
                  disabled={authorizeMutation.isPending || !customerPassword.trim()}
                  style={{ flex: 1, padding: "0.85rem", fontSize: "1rem" }}
                >
                  {authorizeMutation.isPending ? "Verifying & Settling..." : "Verify Password & Pay"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => authorizeMutation.mutate({ confirmed: false })}
                  disabled={authorizeMutation.isPending}
                  style={{ flex: 1 }}
                >
                  Cancel Checkout
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Step 4: Succeeded & Digital Receipt */}
        {session && session.status === "SUCCEEDED" && (
          <div className="card" style={{ padding: "2.5rem", maxWidth: "550px", margin: "0 auto" }}>
            <div style={{ textAlign: "center", marginBottom: "1.5rem" }}>
              <div
                style={{
                  width: "4rem",
                  height: "4rem",
                  borderRadius: "50%",
                  background: "rgba(22, 163, 74, 0.15)",
                  color: "#16a34a",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 1rem",
                }}
              >
                <CheckCircle2 style={{ width: "2.5rem", height: "2.5rem" }} />
              </div>
              <h2 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#16a34a" }}>Payment Succeeded!</h2>
              <p style={{ color: "#64748b", fontSize: "0.875rem" }}>Atomic double-entry ledger transfer completed.</p>
            </div>

            {/* Digital Receipt Box */}
            <div
              style={{
                background: "#f8fafc",
                border: "1px dashed #cbd5e1",
                borderRadius: "0.75rem",
                padding: "1.5rem",
                marginBottom: "1.5rem",
                fontFamily: "monospace",
                fontSize: "0.9rem",
              }}
            >
              <div style={{ textAlign: "center", fontWeight: 700, fontSize: "1.1rem", marginBottom: "1rem" }}>
                FACEPAY PAYMENT RECEIPT
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem" }}>
                <span style={{ color: "#64748b" }}>Receipt No:</span>
                <span style={{ fontWeight: 600 }}>{session.receipt?.receipt_number || "RCP-20261122-01"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem" }}>
                <span style={{ color: "#64748b" }}>Store / Merchant:</span>
                <span>{session.receipt?.merchant_name || "Central Market"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem" }}>
                <span style={{ color: "#64748b" }}>Customer:</span>
                <span>{session.customer_name || "Prajval Injar"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem" }}>
                <span style={{ color: "#64748b" }}>Timestamp:</span>
                <span>{session.receipt ? new Date(session.receipt.timestamp).toLocaleString("en-IN") : new Date().toLocaleString("en-IN")}</span>
              </div>
              <div style={{ borderTop: "1px dashed #cbd5e1", margin: "1rem 0", paddingTop: "0.75rem", display: "flex", justifyContent: "space-between", fontSize: "1.25rem", fontWeight: 800 }}>
                <span>TOTAL PAID:</span>
                <span style={{ color: "#16a34a" }}>₹{session.amount_rupees.toFixed(2)}</span>
              </div>
              <div style={{ textAlign: "center", fontSize: "0.75rem", color: "#94a3b8", marginTop: "0.5rem" }}>
                Verified by Deep ArcFace Biometrics • FacePay System
              </div>
            </div>

            <div style={{ display: "flex", gap: "0.75rem" }}>
              <Button onClick={() => window.print()} variant="outline" style={{ flex: 1 }}>
                <Printer style={{ width: "1rem", height: "1rem", marginRight: "0.5rem" }} />
                Print Receipt
              </Button>
              <Button onClick={handleReset} style={{ flex: 1 }}>
                <RotateCcw style={{ width: "1rem", height: "1rem", marginRight: "0.5rem" }} />
                New Checkout
              </Button>
            </div>
          </div>
        )}

        {/* Failure / Cancelled / Expired */}
        {session && ["FAILED", "CANCELLED", "EXPIRED"].includes(session.status) && (
          <div className="card" style={{ padding: "2rem", textAlign: "center", maxWidth: "600px", margin: "0 auto" }}>
            {session.failure_reason?.includes("UNKNOWN_USER") ? (
              <>
                <div
                  style={{
                    width: "4rem",
                    height: "4rem",
                    borderRadius: "50%",
                    background: "rgba(245, 158, 11, 0.15)",
                    color: "#d97706",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    margin: "0 auto 1rem",
                  }}
                >
                  <AlertTriangle style={{ width: "2.5rem", height: "2.5rem" }} />
                </div>
                <h3 style={{ fontSize: "1.35rem", fontWeight: 700, color: "#d97706", marginBottom: "0.5rem" }}>
                  Customer Face Not Recognized
                </h3>
                <p style={{ color: "#475569", marginBottom: "1rem", fontSize: "0.95rem" }}>
                  The presented biometric scan did not match any registered FacePay user account above the required confidence threshold.
                </p>
                <div style={{ background: "#fef3c7", border: "1px solid #fde68a", borderRadius: "0.5rem", padding: "0.75rem", fontSize: "0.85rem", color: "#92400e", marginBottom: "1.5rem" }}>
                  <strong>Security Guard:</strong> No funds have been debited. Ask customer to ensure face is centered within the oval guide, or verify they have registered a FacePay account.
                </div>
                <div style={{ display: "flex", gap: "1rem", justifyContent: "center" }}>
                  <Button onClick={handleRetryScan} style={{ flex: 1 }}>
                    <RotateCcw style={{ width: "1rem", height: "1rem", marginRight: "0.5rem" }} />
                    Retry Face Scan (₹{session.amount_rupees.toFixed(2)})
                  </Button>
                  <Button variant="outline" onClick={handleReset} style={{ flex: 1 }}>
                    Cancel Checkout
                  </Button>
                </div>
              </>
            ) : session.failure_reason?.includes("INSUFFICIENT_FUNDS") ? (
              <>
                <div
                  style={{
                    width: "4rem",
                    height: "4rem",
                    borderRadius: "50%",
                    background: "rgba(239, 68, 68, 0.15)",
                    color: "#ef4444",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    margin: "0 auto 1rem",
                  }}
                >
                  <XCircle style={{ width: "2.5rem", height: "2.5rem" }} />
                </div>
                <h3 style={{ fontSize: "1.35rem", fontWeight: 700, color: "#ef4444", marginBottom: "0.5rem" }}>
                  Insufficient Wallet Funds
                </h3>
                <p style={{ color: "#475569", marginBottom: "1rem", fontSize: "0.95rem" }}>
                  {session.customer_name ? `${session.customer_name}'s` : "The customer's"} FacePay wallet has insufficient balance for ₹{session.amount_rupees.toFixed(2)}.
                </p>
                <div style={{ background: "#fee2e2", border: "1px solid #fecaca", borderRadius: "0.5rem", padding: "0.75rem", fontSize: "0.85rem", color: "#991b1b", marginBottom: "1.5rem" }}>
                  <strong>Ledger Check:</strong> Transaction was declined prior to debit. Customer must top-up wallet or choose alternative payment.
                </div>
                <div style={{ display: "flex", gap: "1rem", justifyContent: "center" }}>
                  <Button onClick={handleRetryScan} style={{ flex: 1 }}>
                    <RotateCcw style={{ width: "1rem", height: "1rem", marginRight: "0.5rem" }} />
                    Retry Payment
                  </Button>
                  <Button variant="outline" onClick={handleReset} style={{ flex: 1 }}>
                    Start New Checkout
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div
                  style={{
                    width: "4rem",
                    height: "4rem",
                    borderRadius: "50%",
                    background: "rgba(239, 68, 68, 0.15)",
                    color: "#ef4444",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    margin: "0 auto 1rem",
                  }}
                >
                  <XCircle style={{ width: "2.5rem", height: "2.5rem" }} />
                </div>
                <h3 style={{ fontSize: "1.25rem", fontWeight: 700, color: "#ef4444", marginBottom: "0.5rem" }}>
                  Payment {session.status}
                </h3>
                <p style={{ color: "#64748b", marginBottom: "1.5rem" }}>
                  {session.failure_reason || "The biometric checkout session was terminated."}
                </p>
                <div style={{ display: "flex", gap: "1rem", justifyContent: "center" }}>
                  <Button onClick={handleRetryScan} style={{ flex: 1 }}>
                    <RotateCcw style={{ width: "1rem", height: "1rem", marginRight: "0.5rem" }} />
                    Retry Face Scan
                  </Button>
                  <Button variant="outline" onClick={handleReset} style={{ flex: 1 }}>
                    Start New Checkout
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
    </>
  );
}
