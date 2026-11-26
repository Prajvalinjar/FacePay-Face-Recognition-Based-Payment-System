"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ScanFace, ShieldCheck, AlertCircle, Clock, Camera, RefreshCw, XCircle } from "lucide-react";
import { api } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { Job, Capture, Person } from "@/types";
import { CaptureStation } from "@/components/camera/capture-station";
import { Review, requestFrontCameraStream, mapDomCameraError } from "@/components/camera/palm-camera";
import { OnboardingGate } from "@/features/enrollment/onboarding-gate";
import { PageTitle, Failure, Loading } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

export type EnrollmentState =
  | "IDLE"
  | "REQUESTING_CAMERA"
  | "CAMERA_READY"
  | "STARTING_SESSION"
  | "CAPTURING"
  | "PROCESSING"
  | "PENDING_REVIEW"
  | "COMPLETED"
  | "ERROR"
  | "CANCELLED";

interface EnrollmentErrorState {
  source: "camera" | "backend";
  code: string;
  message: string;
  requestId?: string;
}

const STATE_LABELS: Record<EnrollmentState, string> = {
  IDLE: "Ready",
  REQUESTING_CAMERA: "Requesting Front Camera",
  CAMERA_READY: "Camera Ready",
  STARTING_SESSION: "Creating Enrollment Session",
  CAPTURING: "Live Capture",
  PROCESSING: "Verifying & Encrypting",
  PENDING_REVIEW: "Pending Supervised Review",
  COMPLETED: "Completed",
  ERROR: "Attention Required",
  CANCELLED: "Cancelled",
};

export function Enrollment({ mock, me }: { mock: boolean; me?: Person | null }) {
  const router = useRouter();
  const [consent, setConsent] = useState(false);
  const [handDesignation, setHandDesignation] = useState("Frontal");
  const [scenario, setScenario] = useState("success");
  const [job, setJob] = useState<Job | null>(null);
  const [sample, setSample] = useState<Capture | null>(null);
  const [autoMode, setAutoMode] = useState(true);
  const [feedbackMsg, setFeedbackMsg] = useState<string>("");
  const [personOverride, setPersonOverride] = useState<Person | null>(null);
  const [uiState, setUiState] = useState<EnrollmentState>("IDLE");
  const [errorState, setErrorState] = useState<EnrollmentErrorState | null>(null);
  const [preAcquiredStream, setPreAcquiredStream] = useState<MediaStream | null>(null);
  const preAcquiredStreamRef = useRef<MediaStream | null>(null);
  const startRunIdRef = useRef(0);
  const activeJobIdRef = useRef<string | null>(null);
  const cache = useQueryClient();

  const releasePreAcquiredStream = useCallback(() => {
    const existing = preAcquiredStreamRef.current;
    if (existing) {
      existing.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      preAcquiredStreamRef.current = null;
    }
    setPreAcquiredStream(null);
  }, []);

  useEffect(() => {
    return () => {
      startRunIdRef.current += 1;
      releasePreAcquiredStream();
    };
  }, [releasePreAcquiredStream]);

  const sessionQuery = useQuery({
    queryKey: ["session-enrollment", me?.id],
    queryFn: () => api.session(),
    enabled: !mock,
    staleTime: 0,
  });

  const bioStatusQuery = useQuery({
    queryKey: ["biometricStatus", me?.id],
    queryFn: () => api.biometricStatus(),
    enabled: !mock,
    staleTime: 0,
  });

  const person = personOverride ?? sessionQuery.data ?? me ?? null;
  const bio = bioStatusQuery.data;

  const needsOnboarding =
    !mock &&
    person !== null &&
    person.role === "user" &&
    (!person.email_verified && !person.phone_verified ||
      !person.privacy_notice_accepted ||
      !person.identity_verified);

  const captureChannel =
    typeof window !== "undefined" && window.innerWidth <= 768
      ? "mobile_browser"
      : "desktop_browser";

  const start = useMutation({
    mutationFn: () =>
      api.start(
        consent,
        mock ? scenario : undefined,
        handDesignation,
        captureChannel,
      ),
  });

  const submit = useMutation({
    mutationFn: (captureData: Capture) =>
      api.capture(job!.id, captureData, job?.challenge_nonce || undefined),
    onSuccess: (j) => {
      if (activeJobIdRef.current !== j.id) return;
      setJob(j);
      setSample(null);
      if (j.message) {
        setFeedbackMsg(j.message);
      }
      if (j.status === "processing") {
        setUiState("PROCESSING");
      } else if (j.status === "completed") {
        releasePreAcquiredStream();
        setUiState(j.template_status === "ReviewRequired" ? "PENDING_REVIEW" : "COMPLETED");
      } else if (j.status === "failed" || j.status === "expired") {
        releasePreAcquiredStream();
        setErrorState({
          source: "backend",
          code: j.status === "expired" ? "SESSION_EXPIRED" : "ENROLLMENT_CAPTURE_FAILED",
          message: j.message || "Enrollment session could not be completed.",
        });
        setUiState("ERROR");
      }
    },
    onError: (err) => {
      const apiErr = err instanceof ApiError ? err : null;
      const msg = (err as Error).message || "Capture submission failed.";
      setFeedbackMsg(msg);
      if (apiErr && (apiErr.status === 401 || apiErr.status === 403 || apiErr.status === 503 || apiErr.status >= 500)) {
        releasePreAcquiredStream();
        activeJobIdRef.current = null;
        setJob(null);
        setErrorState({
          source: "backend",
          code: apiErr.code || "ENROLLMENT_CAPTURE_FAILED",
          message: msg,
          requestId: apiErr.requestId,
        });
        setUiState("ERROR");
      }
    },
  });

  const poll = useQuery({
    queryKey: ["enrollment-status", job?.id],
    queryFn: async () => {
      const latest = await api.status(job!.id);
      if (activeJobIdRef.current === latest.id) {
        if (latest.status === "completed") {
          releasePreAcquiredStream();
          setUiState(latest.template_status === "ReviewRequired" ? "PENDING_REVIEW" : "COMPLETED");
        } else if (latest.status === "failed" || latest.status === "expired") {
          releasePreAcquiredStream();
          setErrorState({
            source: "backend",
            code: latest.status === "expired" ? "SESSION_EXPIRED" : "ENROLLMENT_CAPTURE_FAILED",
            message: latest.message || "Biometric enrollment failed.",
          });
          setUiState("ERROR");
        }
      }
      return latest;
    },
    enabled: job?.status === "processing",
    refetchInterval: (q) =>
      q.state.status !== "error" &&
      (!q.state.data || q.state.data.status === "processing")
        ? 800
        : false,
    staleTime: 0,
  });

  const status = poll.data ?? job;
  const ended =
    status?.status === "completed" ||
    status?.status === "failed" ||
    status?.status === "expired";

  useEffect(() => {
    if (ended) {
      void cache.invalidateQueries({ queryKey: ["dashboard"] });
      void cache.invalidateQueries({ queryKey: ["records"] });
      void cache.invalidateQueries({ queryKey: ["biometricStatus"] });
      void cache.invalidateQueries({ queryKey: ["session-enrollment"] });
      router.refresh();
    }
  }, [ended, cache, router]);

  function resetToIdle(preserveConsent = false) {
    startRunIdRef.current += 1;
    releasePreAcquiredStream();
    activeJobIdRef.current = null;
    setJob(null);
    setSample(null);
    if (!preserveConsent) setConsent(false);
    setFeedbackMsg("");
    setErrorState(null);
    setUiState("IDLE");
    start.reset();
    submit.reset();
    void cache.invalidateQueries({ queryKey: ["biometricStatus"] });
  }

  function reset() {
    resetToIdle(false);
  }

  function handleCancel() {
    startRunIdRef.current += 1;
    releasePreAcquiredStream();
    const cancellingJobId = job?.id;
    activeJobIdRef.current = null;
    setJob(null);
    setSample(null);
    setFeedbackMsg("");
    setErrorState(null);
    setUiState("CANCELLED");
    start.reset();
    submit.reset();
    if (cancellingJobId) {
      void api.cancelEnrollment(cancellingJobId).catch(() => {});
    }
    void cache.invalidateQueries({ queryKey: ["biometricStatus"] });
  }

  async function handleStartEnrollment() {
    if (!consent) return;
    const runId = ++startRunIdRef.current;
    setErrorState(null);
    setFeedbackMsg("");
    setSample(null);
    start.reset();
    submit.reset();

    let acquiredStream: MediaStream | null = null;
    if (!mock) {
      setUiState("REQUESTING_CAMERA");
      try {
        acquiredStream = await requestFrontCameraStream({ facingMode: "user" });
        if (runId !== startRunIdRef.current) {
          acquiredStream.getTracks().forEach((t) => t.stop());
          return;
        }
        releasePreAcquiredStream();
        preAcquiredStreamRef.current = acquiredStream;
        setPreAcquiredStream(acquiredStream);
        setUiState("CAMERA_READY");
      } catch (err) {
        if (runId !== startRunIdRef.current) return;
        releasePreAcquiredStream();
        const camErr = mapDomCameraError(err);
        console.error(`[FACEPAY-ENROLLMENT] Camera error code=${camErr.code}:`, camErr.message);
        setErrorState({
          source: "camera",
          code: camErr.code,
          message: camErr.message,
        });
        setUiState("ERROR");
        return;
      }
    }

    setUiState("STARTING_SESSION");
    try {
      const data = await start.mutateAsync();
      if (runId !== startRunIdRef.current) {
        releasePreAcquiredStream();
        void api.cancelEnrollment(data.id).catch(() => {});
        return;
      }
      activeJobIdRef.current = data.id;
      setJob(data);
      setFeedbackMsg(data.message || "");
      setUiState("CAPTURING");
      void cache.invalidateQueries({ queryKey: ["biometricStatus"] });
    } catch (err) {
      if (runId !== startRunIdRef.current) return;
      releasePreAcquiredStream();
      const apiErr = err instanceof ApiError ? err : null;
      const errCode = apiErr?.code || "ENROLLMENT_SESSION_FAILED";
      const errMsg = (err as Error).message || "Could not start the enrollment session.";
      console.error(
        `[FACEPAY-ENROLLMENT] Backend start failed code=${errCode} requestId=${apiErr?.requestId ?? "none"}:`,
        errMsg,
      );
      setErrorState({
        source: "backend",
        code: errCode,
        message: errMsg,
        requestId: apiErr?.requestId,
      });
      setUiState("ERROR");
    }
  }

  const handleCapture = useCallback(
    (cap: Capture) => {
      if (!job || activeJobIdRef.current !== job.id || job.status !== "capturing") {
        return;
      }
      if (autoMode) {
        if (!submit.isPending) {
          submit.mutate(cap);
        }
      } else {
        setSample(cap);
      }
    },
    [autoMode, submit, job],
  );

  const percent = job ? Math.min(100, Math.round((job.count / job.required) * 100)) : 0;
  const currentCanonical = bio?.canonical_status || person?.biometric_canonical_status || "NOT_ENROLLED";
  const currentLabel = bio?.display_label || person?.biometric_label || "Enroll Your Face";
  const isStarting =
    uiState === "REQUESTING_CAMERA" ||
    uiState === "CAMERA_READY" ||
    uiState === "STARTING_SESSION";

  const progressIndex =
    uiState === "COMPLETED" || uiState === "PENDING_REVIEW" || ended
      ? 3
      : uiState === "PROCESSING" || job?.status === "processing"
        ? 2
        : uiState === "CAPTURING" || job
          ? 1
          : 0;

  return (
    <>
      <PageTitle
        tag="User workspace"
        title="Enroll Face"
        subtitle="Live front-camera capture: quality-checked frames verified by MiniFASNet anti-spoofing and InsightFace ArcFace."
      />

      <div style={{ maxWidth: "1100px", margin: "0 auto 1.25rem auto", display: "grid", gap: "0.75rem" }}>
        {mock ? (
          <div
            style={{
              padding: "0.75rem 1rem",
              borderRadius: "0.5rem",
              background: "#fffbeb",
              border: "1px solid #f59e0b",
              color: "#92400e",
              fontSize: "0.875rem",
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
            }}
          >
            <AlertCircle style={{ width: "1.25rem", height: "1.25rem", color: "#d97706", flexShrink: 0 }} />
            <div>
              <strong>SIMULATED MOCK MODE:</strong> Enrollment is simulated without live ML feature extraction.
            </div>
          </div>
        ) : (
          <div
            style={{
              padding: "0.75rem 1rem",
              borderRadius: "0.5rem",
              background: "#f0fdf4",
              border: "1px solid #10b981",
              color: "#166534",
              fontSize: "0.85rem",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "0.75rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              <ShieldCheck style={{ width: "1.25rem", height: "1.25rem", color: "#059669", flexShrink: 0 }} />
              <div>
                <strong>LIVE INFERENCE MODE:</strong> Protected by SCRFD detection, MiniFASNet V2+V1SE anti-spoofing, and InsightFace ArcFace 512-d AES-256-GCM encryption.
              </div>
            </div>
            <span
              style={{
                fontSize: "0.76rem",
                fontWeight: 700,
                padding: "0.25rem 0.65rem",
                borderRadius: "9999px",
                background: currentCanonical === "ACTIVE" ? "rgba(16,185,129,0.18)" : "rgba(124,58,237,0.12)",
                color: currentCanonical === "ACTIVE" ? "#065f46" : "#5b21b6",
              }}
            >
              Status: {currentLabel}
            </span>
          </div>
        )}
      </div>

      {needsOnboarding && person ? (
        <OnboardingGate
          person={person}
          onUpdated={(updated) => {
            setPersonOverride(updated);
            void cache.invalidateQueries({ queryKey: ["session-enrollment"] });
            void cache.invalidateQueries({ queryKey: ["biometricStatus"] });
            router.refresh();
          }}
        />
      ) : (
        <div className="workflow-grid">
          <section className="card form-card stack" data-enrollment-state={uiState}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <span
                data-testid="enrollment-state-badge"
                className="pill"
                style={{ fontSize: "0.75rem" }}
              >
                {STATE_LABELS[uiState]}
              </span>
            </div>

            {uiState === "ERROR" && errorState ? (
              <div
                data-testid="enrollment-error-panel"
                data-error-source={errorState.source}
                data-error-code={errorState.code}
                className="stack"
                style={{
                  padding: "1rem",
                  borderRadius: "0.75rem",
                  background: "#fef2f2",
                  border: "1px solid #fecaca",
                  color: "#7f1d1d",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", fontWeight: 700, fontSize: "1rem" }}>
                  {errorState.source === "camera" ? <Camera size={20} /> : <AlertCircle size={20} />}
                  <span>
                    {errorState.source === "camera" ? "Front Camera Access Error" : "Enrollment Session Error"}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: "0.92rem", color: "#991b1b" }}>
                  {errorState.message}
                </p>
                <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", fontSize: "0.78rem", color: "#991b1b", opacity: 0.9 }}>
                  <span>
                    Code: <code className="mono">{errorState.code}</code>
                  </span>
                  {errorState.requestId && (
                    <span>
                      Ref: <code className="mono">{errorState.requestId}</code>
                    </span>
                  )}
                </div>
                <div className="actions">
                  <Button
                    onClick={() => {
                      if (consent) {
                        void handleStartEnrollment();
                      } else {
                        resetToIdle(true);
                      }
                    }}
                  >
                    <RefreshCw size={15} />
                    Try Again
                  </Button>
                  <Button variant="outline" onClick={() => resetToIdle(true)}>
                    Back to Setup
                  </Button>
                </div>
              </div>
            ) : uiState === "CANCELLED" ? (
              <div className="stack" style={{ padding: "0.5rem 0" }}>
                <XCircle className="large-icon" style={{ color: "var(--muted)" }} />
                <h2>Enrollment Cancelled</h2>
                <p>
                  Front camera preview was stopped and your unfinished capture session has been cancelled cleanly.
                </p>
                <div className="actions">
                  <Button onClick={() => resetToIdle(true)}>Start New Enrollment</Button>
                </div>
              </div>
            ) : !job ? (
              <>
                <ShieldCheck className="large-icon" />
                <h2>
                  {currentCanonical === "ACTIVE"
                    ? "Manage or update your FacePay template"
                    : currentCanonical === "PENDING_REVIEW"
                      ? "Your previous enrollment is awaiting review"
                      : "Before you enroll"}
                </h2>
                <p>
                  Hold your phone or face the camera evenly at eye level inside the oval guide.
                  Automatic capture collects diverse live frames across subtle head poses to build one encrypted 512-dimensional ArcFace template.
                </p>
                {bio?.masked_id && (
                  <div style={{ padding: "0.75rem 1rem", background: "var(--soft)", borderRadius: "0.5rem", border: "1px solid var(--line)", fontSize: "0.85rem" }}>
                    <strong>Current Biometric ID:</strong> <span className="mono">{bio.masked_id}</span> ({currentLabel})
                    {currentCanonical === "ACTIVE" && " — Re-enrolling replaces your active template cleanly."}
                  </div>
                )}
                <div style={{ padding: "0.75rem 1rem", background: "var(--hover)", borderRadius: "0.5rem", border: "1px solid var(--line)", fontSize: "0.85rem" }}>
                  <strong>Security Rule:</strong> One user account = One active face template. Remote mobile self-enrollments remain blocked from retail payments until supervised verification completes.
                </div>
                <label className="field" style={{ marginBottom: "0.5rem" }}>
                  Enrollment guidance profile
                  <select
                    value={handDesignation}
                    disabled={isStarting}
                    onChange={(e) => setHandDesignation(e.target.value)}
                  >
                    <option value="Frontal">Frontal &amp; Multi-Angle Pose (Recommended)</option>
                    <option value="HighSensitivity">High-Sensitivity Verification</option>
                  </select>
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={consent}
                    disabled={isStarting}
                    onChange={(e) => setConsent(e.target.checked)}
                  />
                  I confirm I am presenting my own live face and consent to AES-256 encrypted biometric template creation.
                </label>
                {mock && (
                  <label className="field">
                    Simulated processing outcome
                    <select
                      value={scenario}
                      disabled={isStarting}
                      onChange={(e) => setScenario(e.target.value)}
                    >
                      <option value="success">Enrollment completed</option>
                      <option value="failure">Processing failed</option>
                    </select>
                  </label>
                )}
                <div className="actions">
                  <Button
                    disabled={!consent || isStarting}
                    onClick={() => void handleStartEnrollment()}
                  >
                    {uiState === "REQUESTING_CAMERA"
                      ? "Requesting front camera…"
                      : uiState === "CAMERA_READY"
                        ? "Camera ready…"
                        : uiState === "STARTING_SESSION"
                          ? "Starting enrollment session…"
                          : currentCanonical === "ACTIVE"
                            ? "Update face enrollment"
                            : "Start enrollment"}
                  </Button>
                  {isStarting && (
                    <Button variant="outline" onClick={handleCancel}>
                      Cancel
                    </Button>
                  )}
                </div>
              </>
            ) : ended || uiState === "COMPLETED" || uiState === "PENDING_REVIEW" ? (
              <>
                {status?.template_status === "ReviewRequired" || uiState === "PENDING_REVIEW" ? (
                  <Clock className="large-icon" style={{ color: "#d97706" }} />
                ) : (
                  <CheckCircle2 className="large-icon" />
                )}
                <h2>
                  {status?.status === "completed" || uiState === "COMPLETED" || uiState === "PENDING_REVIEW"
                    ? status?.template_status === "ReviewRequired" || uiState === "PENDING_REVIEW"
                      ? "Enrollment successful — Verification pending"
                      : "Face identity active"
                    : status?.status === "expired"
                      ? "Enrollment Session Expired"
                      : "Enrollment Failed"}
                </h2>
                <p>
                  {status?.template_status === "ReviewRequired" || uiState === "PENDING_REVIEW"
                    ? status?.message ||
                      "Face enrollment submitted successfully. Your biometric identity is awaiting verification before it can be used for merchant payments."
                    : status?.message ||
                      (status?.status === "completed"
                        ? "Your facial biometric template has been securely created and AES-256 encrypted."
                        : "The biometric engine could not validate the submitted frames.")}
                </p>
                {(status?.status === "completed" || uiState === "COMPLETED" || uiState === "PENDING_REVIEW") && (
                  <div
                    style={{
                      padding: "0.85rem 1rem",
                      borderRadius: "0.55rem",
                      background: status?.payment_eligible ? "rgba(16, 185, 129, 0.1)" : "#fffbeb",
                      border: status?.payment_eligible ? "1px solid #10b981" : "1px solid #fde68a",
                      color: status?.payment_eligible ? "#065f46" : "#92400e",
                      fontSize: "0.85rem",
                      display: "grid",
                      gap: "0.35rem",
                    }}
                  >
                    <div>
                      <strong>Retail Payment Eligibility:</strong>{" "}
                      {status?.payment_eligible
                        ? "Active — you can pay phone-free at FacePay merchant terminals."
                        : "Disabled Until Admin Approval — remote mobile/browser enrollments undergo supervised verification (identity proofing + liveness + duplicate check) before retail payments activate."}
                    </div>
                    {!status?.payment_eligible && (
                      <div style={{ fontSize: "0.8rem" }}>
                        Ordinary wallet features (Add Money, Send Money, and Transaction History) remain available immediately while your biometric verification is reviewed.
                      </div>
                    )}
                  </div>
                )}
                <div className="actions">
                  <Button variant="outline" onClick={reset}>
                    Retry / Re-enroll
                  </Button>
                  <Button asChild>
                    <Link href="/user/biometric-id">View Digital Biometric ID</Link>
                  </Button>
                </div>
              </>
            ) : job.status === "processing" || uiState === "PROCESSING" ? (
              <>
                <Loading label="Running MiniFASNet verification and encrypting ArcFace template…" />
                {poll.isError && (
                  <Failure error={poll.error} retry={() => poll.refetch()} />
                )}
              </>
            ) : (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.5rem" }}>
                  <span className="kicker" style={{ margin: 0 }}>
                    Sample {job.count} of {job.required} accepted
                  </span>
                  <label style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.82rem", color: "var(--muted)", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={autoMode}
                      onChange={(e) => setAutoMode(e.target.checked)}
                    />
                    Auto-submit stream
                  </label>
                </div>

                {/* Progress bar */}
                <div style={{ width: "100%", height: "8px", background: "var(--line)", borderRadius: "4px", overflow: "hidden", marginBottom: "0.9rem" }}>
                  <div
                    style={{
                      width: `${percent}%`,
                      height: "100%",
                      background: percent >= 100 ? "#16a34a" : "#14b8a6",
                      transition: "width 0.3s ease",
                    }}
                  />
                </div>

                {feedbackMsg && (
                  <div
                    style={{
                      padding: "0.65rem 0.9rem",
                      borderRadius: "0.5rem",
                      background: feedbackMsg.includes("SPOOF") || feedbackMsg.includes("rejected") || feedbackMsg.includes("Near-duplicate")
                        ? "#fffbeb"
                        : "var(--soft)",
                      border: feedbackMsg.includes("SPOOF") || feedbackMsg.includes("rejected") || feedbackMsg.includes("Near-duplicate")
                        ? "1px solid #fde68a"
                        : "1px solid #99f6e4",
                      color: feedbackMsg.includes("SPOOF") || feedbackMsg.includes("rejected") || feedbackMsg.includes("Near-duplicate")
                        ? "#92400e"
                        : "#0f766e",
                      fontSize: "0.85rem",
                      display: "flex",
                      alignItems: "center",
                      gap: "0.5rem",
                      marginBottom: "0.9rem",
                    }}
                  >
                    <AlertCircle size={16} style={{ flexShrink: 0 }} />
                    <span>{feedbackMsg}</span>
                  </div>
                )}

                {!autoMode && sample ? (
                  <>
                    <h2>Review your capture</h2>
                    <Review sample={sample} />
                    <div className="actions">
                      <Button
                        disabled={submit.isPending}
                        onClick={() => submit.mutate(sample)}
                      >
                        {submit.isPending ? "Submitting..." : "Submit sample"}
                      </Button>
                      <Button
                        variant="outline"
                        disabled={submit.isPending}
                        onClick={() => {
                          setSample(null);
                          submit.reset();
                        }}
                      >
                        Retake
                      </Button>
                    </div>
                    {submit.error && <Failure error={submit.error} />}
                  </>
                ) : (
                  <>
                    <CaptureStation
                      key={job.id}
                      mock={mock}
                      initialStream={preAcquiredStream}
                      autoStart={true}
                      autoCapture={autoMode}
                      targetFrames={job.required}
                      currentCount={job.count}
                      onCapture={handleCapture}
                    />
                    <div style={{ marginTop: "1rem" }}>
                      <Button variant="outline" onClick={handleCancel} style={{ width: "100%" }}>
                        Cancel Enrollment
                      </Button>
                    </div>
                  </>
                )}
              </>
            )}
          </section>

          <aside className="card form-card workflow-aside">
            <ScanFace />
            <h2>Enrollment progress</h2>
            <ol>
              {[
                "Account & consent",
                "Live front-camera capture",
                "Liveness & duplicate check",
                "Enrollment status",
              ].map((s, i) => (
                <li
                  key={s}
                  className={i === progressIndex ? "current" : ""}
                >
                  {s}
                </li>
              ))}
            </ol>
            {job && (
              <p>
                {job.count} of {job.required} samples collected ({percent}%)
              </p>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
