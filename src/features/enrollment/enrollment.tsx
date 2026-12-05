"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ScanFace,
  ShieldCheck,
  AlertCircle,
  Clock,
  Camera,
  RefreshCw,
  XCircle,
  Video,
  VideoOff,
  Sun,
  Maximize2,
  ShieldAlert,
  Sparkles,
  Check,
  Pause,
  Play,
  Layers,
  Sparkle,
} from "lucide-react";
import { api } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { Job, Capture, Person } from "@/types";
import { CaptureStation } from "@/components/camera/capture-station";
import {
  PalmCamera,
  Review,
  requestFrontCameraStream,
  mapDomCameraError,
  type CameraTelemetry,
} from "@/components/camera/palm-camera";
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
  IDLE: "Ready to Enroll",
  REQUESTING_CAMERA: "Requesting Front Camera",
  CAMERA_READY: "Camera Stream Ready",
  STARTING_SESSION: "Creating Session...",
  CAPTURING: "Live Biometric Capture",
  PROCESSING: "Verifying & Encrypting",
  PENDING_REVIEW: "Verification Pending",
  COMPLETED: "Face Identity Active",
  ERROR: "Attention Required",
  CANCELLED: "Session Cancelled",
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
  const jobRef = useRef<Job | null>(null);
  const pendingQueueRef = useRef<Capture[]>([]);
  const inFlightBatchRef = useRef(false);
  const flushTimerRef = useRef<number | null>(null);
  const retryCountRef = useRef(0);
  const [bufferedCount, setBufferedCount] = useState(0);
  const [uploadingBatch, setUploadingBatch] = useState(false);
  const cache = useQueryClient();

  // Real-time camera telemetry received from PalmCamera / CaptureStation
  const [telemetry, setTelemetry] = useState<CameraTelemetry>({
    live: false,
    ready: false,
    palmInFrame: false,
    faceCentered: false,
    liveQuality: null,
    qualityRating: null,
    lightingOk: true,
    isPaused: false,
    statusLabel: "Ready to Enroll",
  });

  const clearPendingPipeline = useCallback(() => {
    pendingQueueRef.current = [];
    inFlightBatchRef.current = false;
    retryCountRef.current = 0;
    setBufferedCount(0);
    setUploadingBatch(false);
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
  }, []);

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
    jobRef.current = job;
  }, [job]);

  useEffect(() => {
    return () => {
      startRunIdRef.current += 1;
      clearPendingPipeline();
      releasePreAcquiredStream();
    };
  }, [clearPendingPipeline, releasePreAcquiredStream]);

  const sessionQuery = useQuery({
    queryKey: ["session-enrollment", me?.id],
    queryFn: () => api.session(),
    initialData: me ?? undefined,
    enabled: !mock,
    staleTime: 30_000,
  });

  const bioStatusQuery = useQuery({
    queryKey: ["biometricStatus", me?.id],
    queryFn: () => api.biometricStatus(),
    enabled: !mock,
    staleTime: 15_000,
  });

  const person = personOverride ?? sessionQuery.data ?? me ?? null;
  const bio = bioStatusQuery.data;

  const needsOnboarding =
    !mock &&
    person !== null &&
    person.role === "user" &&
    ((!person.email_verified && !person.phone_verified) ||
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
        clearPendingPipeline();
        setUiState("PROCESSING");
      } else if (j.status === "completed") {
        clearPendingPipeline();
        releasePreAcquiredStream();
        setUiState(j.template_status === "ReviewRequired" ? "PENDING_REVIEW" : "COMPLETED");
      } else if (j.status === "failed" || j.status === "expired") {
        clearPendingPipeline();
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
      if (
        apiErr &&
        (apiErr.status === 401 ||
          apiErr.status === 403 ||
          apiErr.status === 503 ||
          apiErr.status >= 500)
      ) {
        clearPendingPipeline();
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

  const flushBatchQueue = useCallback(async () => {
    const currentJob = jobRef.current;
    if (
      !currentJob ||
      activeJobIdRef.current !== currentJob.id ||
      currentJob.status !== "capturing" ||
      inFlightBatchRef.current ||
      pendingQueueRef.current.length === 0
    ) {
      return;
    }

    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }

    const batchSize = mock ? Math.min(3, Math.max(1, currentJob.required - currentJob.count)) : 3;
    const batch = pendingQueueRef.current.splice(0, batchSize);
    setBufferedCount(pendingQueueRef.current.length);
    if (batch.length === 0) return;

    inFlightBatchRef.current = true;
    setUploadingBatch(true);

    try {
      const updated = await api.batchEnrollment(
        currentJob.id,
        batch,
        currentJob.challenge_nonce || undefined,
      );
      if (activeJobIdRef.current !== updated.id) return;

      retryCountRef.current = 0;
      jobRef.current = updated;
      setJob(updated);
      setSample(null);

      if (updated.last_rejection && (!updated.accepted_in_batch || updated.accepted_in_batch === 0)) {
        setFeedbackMsg(updated.last_rejection);
      } else if (updated.message) {
        setFeedbackMsg(updated.message);
      }

      if (updated.status === "processing") {
        clearPendingPipeline();
        setUiState("PROCESSING");
      } else if (updated.status === "completed") {
        clearPendingPipeline();
        releasePreAcquiredStream();
        setUiState(updated.template_status === "ReviewRequired" ? "PENDING_REVIEW" : "COMPLETED");
      } else if (updated.status === "failed" || updated.status === "expired") {
        clearPendingPipeline();
        releasePreAcquiredStream();
        setErrorState({
          source: "backend",
          code: updated.status === "expired" ? "SESSION_EXPIRED" : "ENROLLMENT_CAPTURE_FAILED",
          message: updated.message || "Enrollment session could not be completed.",
        });
        setUiState("ERROR");
      }
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : null;
      const isTransient =
        !apiErr ||
        apiErr.status === 0 ||
        apiErr.status === 502 ||
        apiErr.status === 503 ||
        apiErr.status === 504 ||
        apiErr.code === "NETWORK_ERROR" ||
        apiErr.code === "BACKEND_UNREACHABLE";

      if (isTransient && retryCountRef.current < 3 && activeJobIdRef.current === currentJob.id) {
        retryCountRef.current += 1;
        // Re-queue unsent frames if queue is currently empty so transient slow-network retries recover automatically
        if (pendingQueueRef.current.length === 0) {
          pendingQueueRef.current.push(...batch);
          setBufferedCount(pendingQueueRef.current.length);
        }
        setFeedbackMsg(
          `Slow mobile network detected — saved ${currentJob.count}/${currentJob.required} samples, retrying cleanly…`,
        );
      } else {
        const msg = (err as Error).message || "Capture batch failed.";
        clearPendingPipeline();
        releasePreAcquiredStream();
        activeJobIdRef.current = null;
        setJob(null);
        setErrorState({
          source: "backend",
          code: apiErr?.code || "ENROLLMENT_CAPTURE_FAILED",
          message: msg,
          requestId: apiErr?.requestId,
        });
        setUiState("ERROR");
      }
    } finally {
      inFlightBatchRef.current = false;
      setUploadingBatch(false);
      const latest = jobRef.current;
      if (
        latest &&
        latest.status === "capturing" &&
        activeJobIdRef.current === latest.id &&
        pendingQueueRef.current.length > 0
      ) {
        const remaining = Math.max(1, latest.required - latest.count);
        if (pendingQueueRef.current.length >= Math.min(3, remaining)) {
          if (retryCountRef.current > 0) {
            flushTimerRef.current = window.setTimeout(() => {
              void flushBatchQueue();
            }, 650);
          } else {
            void flushBatchQueue();
          }
        } else if (flushTimerRef.current === null) {
          flushTimerRef.current = window.setTimeout(() => {
            void flushBatchQueue();
          }, 500);
        }
      }
    }
  }, [clearPendingPipeline, mock, releasePreAcquiredStream]);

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
    clearPendingPipeline();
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
    clearPendingPipeline();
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
      jobRef.current = data;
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
      const currentJob = jobRef.current;
      if (!currentJob || activeJobIdRef.current !== currentJob.id || currentJob.status !== "capturing") {
        setSample(cap);
        return;
      }
      if (autoMode) {
        if (pendingQueueRef.current.length >= 6) {
          // Drop oldest stale queued frame so mobile upload stays focused on freshest pose frames
          pendingQueueRef.current.shift();
        }
        pendingQueueRef.current.push(cap);
        setBufferedCount(pendingQueueRef.current.length);
        const remaining = Math.max(1, currentJob.required - currentJob.count);
        const targetBatch = Math.min(3, remaining);
        if (!inFlightBatchRef.current && pendingQueueRef.current.length >= targetBatch) {
          void flushBatchQueue();
        } else if (!inFlightBatchRef.current && flushTimerRef.current === null) {
          flushTimerRef.current = window.setTimeout(() => {
            void flushBatchQueue();
          }, 500);
        }
      } else {
        setSample(cap);
      }
    },
    [autoMode, flushBatchQueue],
  );

  const percent = job
    ? Math.min(100, Math.round(((job.count + (uploadingBatch ? Math.min(1, bufferedCount + 1) : 0)) / job.required) * 100))
    : 0;
  const currentCanonical = bio?.canonical_status || person?.biometric_canonical_status || "NOT_ENROLLED";
  const currentLabel = bio?.display_label || person?.biometric_label || "Enroll Your Face";
  const isStarting =
    uiState === "REQUESTING_CAMERA" ||
    uiState === "CAMERA_READY" ||
    uiState === "STARTING_SESSION";

  const isCapturing = uiState === "CAPTURING" && job !== null;
  const isProcessing = uiState === "PROCESSING" || job?.status === "processing";
  const isFinished = uiState === "COMPLETED" || uiState === "PENDING_REVIEW" || ended;

  // Determine top status badge type and label
  let cameraBadgeClass = "status-ready";
  let cameraBadgeText = "Camera Ready";

  if (uiState === "ERROR") {
    cameraBadgeClass = "status-error";
    cameraBadgeText = "Camera Error";
  } else if (isFinished) {
    cameraBadgeClass = "status-active";
    cameraBadgeText = "Enrollment Complete";
  } else if (telemetry.isPaused) {
    cameraBadgeClass = "status-paused";
    cameraBadgeText = "Enrollment Paused";
  } else if (isCapturing && telemetry.palmInFrame) {
    cameraBadgeClass = "status-active";
    cameraBadgeText = "Capturing Samples";
  } else if (telemetry.palmInFrame) {
    cameraBadgeClass = "status-active";
    cameraBadgeText = "Face Detected";
  } else if (telemetry.live) {
    cameraBadgeClass = "status-ready";
    cameraBadgeText = "Camera Ready";
  } else if (isStarting) {
    cameraBadgeClass = "status-connecting";
    cameraBadgeText = "Camera Connecting";
  } else {
    cameraBadgeClass = "status-ready";
    cameraBadgeText = "Ready to Enroll";
  }

  return (
    <>
      <PageTitle
        tag="Biometric Security"
        title="Face Enrollment"
        subtitle="High-fidelity 512-dimensional ArcFace template enrollment with SCRFD detection and MiniFASNet anti-spoofing."
      />

      {/* Security Status Header */}
      <div style={{ marginBottom: "1.25rem" }}>
        {mock ? (
          <div
            style={{
              padding: "0.85rem 1.25rem",
              borderRadius: "12px",
              background: "#FFFBEB",
              border: "1px solid #F59E0B",
              color: "#92400E",
              fontSize: "0.85rem",
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
            }}
          >
            <AlertCircle style={{ width: "1.25rem", height: "1.25rem", color: "#D97706", flexShrink: 0 }} />
            <div>
              <strong>SIMULATED MOCK MODE:</strong> Enrollment is running in test mode with automated template emulation.
            </div>
          </div>
        ) : (
          <div
            style={{
              padding: "0.85rem 1.25rem",
              borderRadius: "14px",
              background: "#FFFFFF",
              border: "1px solid #E2E8F0",
              boxShadow: "0 2px 8px rgba(0,0,0,0.03)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "0.75rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
              <div
                style={{
                  width: "38px",
                  height: "38px",
                  borderRadius: "10px",
                  background: "linear-gradient(135deg, #0DB7A8, #079E91)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#FFFFFF",
                  flexShrink: 0,
                  boxShadow: "0 2px 8px rgba(13, 183, 168, 0.25)",
                }}
              >
                <ShieldCheck size={20} />
              </div>
              <div>
                <div style={{ fontWeight: 750, fontSize: "0.9rem", color: "#11182D" }}>
                  Zero-Knowledge Biometric Vault
                </div>
                <div style={{ fontSize: "0.78rem", color: "#64748B" }}>
                  Encrypted with AES-256-GCM • Raw camera photos never stored on disk
                </div>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <span
                data-testid="enrollment-state-badge"
                className={`status-badge-modern ${
                  currentCanonical === "ACTIVE" ? "status-active" : "status-ready"
                }`}
              >
                <span className="status-badge-dot" />
                <span>{STATE_LABELS[uiState]}</span>
              </span>
            </div>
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
        /* BALANCED TWO-COLUMN LAYOUT: LEFT GUIDANCE & PROGRESS (38%), RIGHT CAMERA TERMINAL (62%) */
        <div className="enrollment-two-col">
          {/* ========================================================= */}
          {/* LEFT COLUMN — GUIDANCE, PROGRESS & QUALITY TELEMETRY     */}
          {/* ========================================================= */}
          <div className="stack" style={{ minWidth: 0, gap: "1.25rem" }}>
            {/* 1. Real-Time Enrollment Progress Card */}
            <div className="enrollment-progress-card">
              <div className="progress-header-row">
                <span className="progress-header-title">Enrollment Progress</span>
                <span className="progress-header-percent">
                  {job ? `${job.count} / ${job.required} (${percent}%)` : "0 / 25 (0%)"}
                  {uploadingBatch ? " · Verifying batch…" : bufferedCount > 0 ? ` (${bufferedCount} queued)` : ""}
                </span>
              </div>

              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: `${percent}%` }} />
              </div>

              {/* 3 Metric Pills */}
              <div className="progress-stats-grid">
                <div className="progress-stat-pill">
                  <span className="stat-pill-label">Captured</span>
                  <span className="stat-pill-val">{job ? job.count : 0}</span>
                </div>
                <div className="progress-stat-pill">
                  <span className="stat-pill-label">Remaining</span>
                  <span className="stat-pill-val">{job ? Math.max(0, job.required - job.count) : 25}</span>
                </div>
                <div className="progress-stat-pill">
                  <span className="stat-pill-label">Progress</span>
                  <span className="stat-pill-val">{percent}%</span>
                </div>
              </div>

              {/* Dynamic Face Quality Score */}
              <div className="quality-meter-box">
                <span style={{ fontWeight: 650, color: "#11182D" }}>Face Quality Score:</span>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontWeight: 800, color: "#0DB7A8", fontFamily: "monospace" }}>
                    {telemetry.liveQuality !== null ? `${telemetry.liveQuality}%` : "Awaiting Face"}
                  </span>
                  {telemetry.qualityRating && (
                    <span
                      className={`quality-rating-badge ${
                        telemetry.qualityRating === "Excellent"
                          ? "excellent"
                          : telemetry.qualityRating === "Good"
                            ? "good"
                            : "poor"
                      }`}
                    >
                      {telemetry.qualityRating}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* 2. Real-Time Biometric Quality Checklist */}
            <div className="quality-checklist-card">
              <div className="checklist-header">
                <ShieldCheck size={18} style={{ color: "#0DB7A8" }} />
                <span>Biometric Quality Checklist</span>
              </div>

              <div className="checklist-items-list">
                {/* 1. Face Visible */}
                <div className={`quality-checklist-item ${telemetry.palmInFrame ? "verified" : "pending"}`}>
                  <span className="checklist-item-title">
                    {telemetry.palmInFrame ? (
                      <CheckCircle2 size={16} style={{ color: "#059669" }} />
                    ) : (
                      <Clock size={16} style={{ color: "#94A3B8" }} />
                    )}
                    <span>Face clearly visible in frame</span>
                  </span>
                  <span style={{ fontSize: "0.75rem", fontWeight: 700 }}>
                    {telemetry.palmInFrame ? "VERIFIED" : "PENDING"}
                  </span>
                </div>

                {/* 2. Face Centered */}
                <div
                  className={`quality-checklist-item ${
                    telemetry.palmInFrame && telemetry.faceCentered ? "verified" : "pending"
                  }`}
                >
                  <span className="checklist-item-title">
                    {telemetry.palmInFrame && telemetry.faceCentered ? (
                      <CheckCircle2 size={16} style={{ color: "#059669" }} />
                    ) : (
                      <Clock size={16} style={{ color: "#94A3B8" }} />
                    )}
                    <span>Face centred inside guide reticle</span>
                  </span>
                  <span style={{ fontSize: "0.75rem", fontWeight: 700 }}>
                    {telemetry.palmInFrame && telemetry.faceCentered ? "ALIGNED" : "ADJUST"}
                  </span>
                </div>

                {/* 3. Ambient Lighting */}
                <div className={`quality-checklist-item ${telemetry.lightingOk ? "verified" : "pending"}`}>
                  <span className="checklist-item-title">
                    {telemetry.lightingOk ? (
                      <CheckCircle2 size={16} style={{ color: "#059669" }} />
                    ) : (
                      <AlertCircle size={16} style={{ color: "#D97706" }} />
                    )}
                    <span>Balanced ambient illumination</span>
                  </span>
                  <span style={{ fontSize: "0.75rem", fontWeight: 700 }}>
                    {telemetry.lightingOk ? "BALANCED" : "CHECK LIGHT"}
                  </span>
                </div>

                {/* 4. Sharpness & Focus */}
                <div
                  className={`quality-checklist-item ${
                    telemetry.liveQuality !== null && telemetry.liveQuality >= 40 ? "verified" : "pending"
                  }`}
                >
                  <span className="checklist-item-title">
                    {telemetry.liveQuality !== null && telemetry.liveQuality >= 40 ? (
                      <CheckCircle2 size={16} style={{ color: "#059669" }} />
                    ) : (
                      <Clock size={16} style={{ color: "#94A3B8" }} />
                    )}
                    <span>Optimal optical sharpness</span>
                  </span>
                  <span style={{ fontSize: "0.75rem", fontWeight: 700 }}>
                    {telemetry.liveQuality !== null && telemetry.liveQuality >= 40 ? "FOCUSED" : "CALIBRATING"}
                  </span>
                </div>

                {/* 5. Camera Active */}
                <div className={`quality-checklist-item ${telemetry.live ? "verified" : "pending"}`}>
                  <span className="checklist-item-title">
                    {telemetry.live ? (
                      <CheckCircle2 size={16} style={{ color: "#059669" }} />
                    ) : (
                      <VideoOff size={16} style={{ color: "#94A3B8" }} />
                    )}
                    <span>Live hardware camera stream</span>
                  </span>
                  <span style={{ fontSize: "0.75rem", fontWeight: 700 }}>
                    {telemetry.live ? (telemetry.isPaused ? "PAUSED" : "ACTIVE 30FPS") : "STANDBY"}
                  </span>
                </div>
              </div>
            </div>

            {/* 3. Step-by-Step Guidance Card */}
            <div className="fintech-card stack" style={{ gap: "0.85rem", background: "#FFFFFF" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
                <ScanFace size={18} style={{ color: "#0DB7A8" }} />
                <h3 style={{ fontSize: "0.98rem", fontWeight: 750, margin: 0, color: "#11182D" }}>
                  Enrollment Instructions
                </h3>
              </div>

              <div style={{ display: "grid", gap: "0.6rem" }}>
                {[
                  "Look directly at the camera at eye level.",
                  "Keep your face inside the positioning guide.",
                  "Maintain even lighting without glare.",
                  "Hold your head steady during capture.",
                  "Complete the required 25-frame sample collection.",
                ].map((instruction, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "0.65rem",
                      fontSize: "0.82rem",
                      color: "#202B48",
                      lineHeight: 1.45,
                    }}
                  >
                    <span
                      style={{
                        width: "20px",
                        height: "20px",
                        borderRadius: "50%",
                        background: "#E7F8F5",
                        color: "#079E91",
                        fontSize: "0.72rem",
                        fontWeight: 800,
                        display: "grid",
                        placeItems: "center",
                        flexShrink: 0,
                      }}
                    >
                      {idx + 1}
                    </span>
                    <span>{instruction}</span>
                  </div>
                ))}
              </div>

              {/* Biometric ID Pill */}
              <div
                style={{
                  padding: "0.75rem 0.9rem",
                  borderRadius: "10px",
                  background: currentCanonical === "ACTIVE" ? "#ECFDF5" : "#F7F9FC",
                  border: currentCanonical === "ACTIVE" ? "1px solid #BBF7D0" : "1px solid #E2E8F0",
                  fontSize: "0.82rem",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginTop: "0.35rem",
                }}
              >
                <div>
                  <span style={{ color: "#64748B", fontSize: "0.72rem", textTransform: "uppercase", fontWeight: 700 }}>
                    Biometric ID
                  </span>
                  <div style={{ fontWeight: 800, fontFamily: "monospace", fontSize: "0.88rem", color: "#11182D" }}>
                    {bio?.masked_id || "FP-BIO-STANDBY"}
                  </div>
                </div>
                <span
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 750,
                    padding: "0.25rem 0.65rem",
                    borderRadius: "9999px",
                    background: currentCanonical === "ACTIVE" ? "#059669" : "#0DB7A8",
                    color: "#FFFFFF",
                  }}
                >
                  {currentLabel}
                </span>
              </div>

              {/* Feedback messages */}
              {feedbackMsg && (
                <div
                  style={{
                    padding: "0.65rem 0.85rem",
                    borderRadius: "8px",
                    background:
                      feedbackMsg.includes("SPOOF") || feedbackMsg.includes("RETRY_REQUIRED") || feedbackMsg.includes("rejected") || feedbackMsg.includes("failed") || feedbackMsg.includes("Near-duplicate") || feedbackMsg.includes("Slow mobile")
                        ? "#FEF2F2"
                        : "#E7F8F5",
                    border:
                      feedbackMsg.includes("SPOOF") || feedbackMsg.includes("RETRY_REQUIRED") || feedbackMsg.includes("rejected") || feedbackMsg.includes("failed") || feedbackMsg.includes("Near-duplicate") || feedbackMsg.includes("Slow mobile")
                        ? "1px solid #FECACA"
                        : "1px solid rgba(13, 183, 168, 0.3)",
                    color:
                      feedbackMsg.includes("SPOOF") || feedbackMsg.includes("RETRY_REQUIRED") || feedbackMsg.includes("rejected") || feedbackMsg.includes("failed") || feedbackMsg.includes("Near-duplicate") || feedbackMsg.includes("Slow mobile")
                        ? "#991B1B"
                        : "#079E91",
                    fontSize: "0.82rem",
                    display: "flex",
                    alignItems: "center",
                    gap: "0.5rem",
                  }}
                >
                  <AlertCircle size={15} style={{ flexShrink: 0 }} />
                  <span>{feedbackMsg}</span>
                </div>
              )}

              {/* Error Panel with Actionable Retry */}
              {uiState === "ERROR" && errorState && (
                <div
                  data-testid="enrollment-error-panel"
                  style={{
                    padding: "0.85rem 1rem",
                    borderRadius: "10px",
                    background: "#FEF2F2",
                    border: "1px solid #FECACA",
                    color: "#991B1B",
                    fontSize: "0.82rem",
                    display: "grid",
                    gap: "0.4rem",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 750 }}>
                    <AlertCircle size={16} />
                    <span>{errorState.source === "camera" ? "Camera Access Required" : "Enrollment Session Error"}</span>
                  </div>
                  <p style={{ margin: 0, fontSize: "0.8rem", color: "#7F1D1D" }}>
                    {errorState.message}
                  </p>
                  <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.35rem" }}>
                    <button
                      type="button"
                      className="btn-capture-teal"
                      style={{ padding: "8px 16px", fontSize: "0.82rem", minWidth: "auto" }}
                      onClick={() => {
                        if (consent) {
                          void handleStartEnrollment();
                        } else {
                          resetToIdle(true);
                        }
                      }}
                    >
                      <RefreshCw size={13} />
                      <span>Retry</span>
                    </button>
                    <button
                      type="button"
                      className="btn-camera-secondary"
                      style={{ padding: "8px 16px", fontSize: "0.82rem" }}
                      onClick={() => resetToIdle(true)}
                    >
                      Reset
                    </button>
                  </div>
                </div>
              )}

              {/* Pre-enrollment controls (Guidance profile, Consent, Start button) */}
              {!job && !isFinished && (
                <div className="stack" style={{ gap: "0.85rem", paddingTop: "0.35rem" }}>
                  <label className="field" style={{ margin: 0 }}>
                    <span style={{ fontSize: "0.78rem", fontWeight: 650, color: "#64748B", display: "block", marginBottom: "0.25rem" }}>
                      Guidance Profile
                    </span>
                    <select
                      value={handDesignation}
                      disabled={isStarting}
                      onChange={(e) => setHandDesignation(e.target.value)}
                      className="lens-select-field"
                      style={{ width: "100%", padding: "0.6rem 0.75rem" }}
                    >
                      <option value="Frontal">Frontal &amp; Multi-Angle Pose (Recommended)</option>
                      <option value="HighSensitivity">High-Sensitivity Verification</option>
                    </select>
                  </label>
                  <label
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "0.6rem",
                      fontSize: "0.82rem",
                      cursor: "pointer",
                      lineHeight: 1.45,
                      color: "#11182D",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={consent}
                      disabled={isStarting}
                      onChange={(e) => setConsent(e.target.checked)}
                      style={{ marginTop: "2px", accentColor: "#0DB7A8" }}
                    />
                    <span>
                      I confirm I am presenting my own live face and consent to AES-256 encrypted biometric template creation.
                    </span>
                  </label>

                  <button
                    type="button"
                    onClick={() => void handleStartEnrollment()}
                    disabled={!consent || isStarting}
                    className="btn-capture-teal"
                    style={{ width: "100%", padding: "12px", borderRadius: "10px" }}
                  >
                    <Camera size={17} />
                    <span>
                      {uiState === "REQUESTING_CAMERA"
                        ? "Requesting Front Camera..."
                        : uiState === "CAMERA_READY"
                          ? "Camera Ready..."
                          : uiState === "STARTING_SESSION"
                            ? "Starting Session..."
                            : currentCanonical === "ACTIVE"
                              ? "Update Face Enrollment"
                              : "Start Live Camera & Enroll"}
                    </span>
                  </button>
                </div>
              )}

              {/* Action buttons during capture */}
              {isCapturing && (
                <div className="stack" style={{ gap: "0.65rem" }}>
                  {!autoMode && sample && (
                    <div style={{ display: "flex", gap: "0.5rem" }}>
                      <button
                        type="button"
                        className="btn-capture-teal"
                        disabled={submit.isPending}
                        onClick={() => submit.mutate(sample)}
                      >
                        {submit.isPending ? "Submitting..." : "Submit Enrollment Frame"}
                      </button>
                      <button
                        type="button"
                        className="btn-camera-secondary"
                        disabled={submit.isPending}
                        onClick={() => {
                          setSample(null);
                          submit.reset();
                        }}
                      >
                        Retake
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    className="btn-camera-secondary"
                    onClick={handleCancel}
                    style={{ width: "100%", borderColor: "#E2E8F0" }}
                  >
                    <XCircle size={15} />
                    <span>Cancel Enrollment</span>
                  </button>
                </div>
              )}

              {/* Finished / Success State Actions */}
              {isFinished && (
                <div className="stack" style={{ gap: "0.75rem", textAlign: "center", padding: "0.5rem 0" }}>
                  <div
                    style={{
                      width: "48px",
                      height: "48px",
                      borderRadius: "50%",
                      background: "#ECFDF5",
                      color: "#059669",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      margin: "0 auto",
                    }}
                  >
                    <CheckCircle2 size={28} />
                  </div>
                  <h3 style={{ fontSize: "1.1rem", fontWeight: 800, margin: 0, color: "#11182D" }}>
                    {uiState === "PENDING_REVIEW" || status?.template_status === "ReviewRequired"
                      ? "Verification Pending"
                      : "Face Identity Active"}
                  </h3>
                  <p style={{ margin: 0, fontSize: "0.84rem", color: "#64748B", lineHeight: 1.5 }}>
                    {status?.template_status === "ReviewRequired" || uiState === "PENDING_REVIEW"
                      ? status?.message ||
                        "Face enrollment submitted successfully. Your biometric identity requires supervised review before it can be activated."
                      : status?.message ||
                        "Your facial biometric template is active and AES-256-GCM encrypted in the FacePay vault."}
                  </p>

                  {/* Retail Payment Eligibility Callout */}
                  <div
                    style={{
                      padding: "0.75rem 1rem",
                      background: status?.payment_eligible ? "#ECFDF5" : "#FEFCE8",
                      borderRadius: "10px",
                      border: status?.payment_eligible ? "1px solid #A7F3D0" : "1px solid #FDE047",
                      color: status?.payment_eligible ? "#065F46" : "#713F12",
                      fontSize: "0.82rem",
                      lineHeight: 1.5,
                      textAlign: "left",
                    }}
                  >
                    <div>
                      <strong>Retail Payment Eligibility:</strong>{" "}
                      {status?.payment_eligible
                        ? "Active — you can pay phone-free at FacePay merchant terminals."
                        : "Protected — Live biometric wallet debits remain disabled until explicitly authorized by an administrator."}
                    </div>
                    {!status?.payment_eligible && (
                      <div style={{ fontSize: "0.78rem", marginTop: "4px" }}>
                        Ordinary wallet features (Add Money, Send Money, and Transaction History) remain available immediately while retail biometric checkout stays protected.
                      </div>
                    )}
                  </div>

                  <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem", flexWrap: "wrap" }}>
                    <Link
                      href="/user/biometric-id"
                      className="btn-capture-teal"
                      style={{ textDecoration: "none", textAlign: "center" }}
                    >
                      View Digital Biometric ID
                    </Link>
                    <button
                      type="button"
                      className="btn-camera-secondary"
                      onClick={reset}
                    >
                      Retry / Re-enroll
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* ========================================================= */}
          {/* RIGHT COLUMN — LIVE FACE ENROLLMENT & CAMERA TERMINAL     */}
          {/* ========================================================= */}
          <div className="face-enrollment-terminal">
            {/* Enrollment Panel Header */}
            <div className="enrollment-panel-header">
              <div className="enrollment-header-left">
                <div className="enrollment-header-icon">
                  <ScanFace size={24} />
                </div>
                <div className="enrollment-header-titles">
                  <h2>Live Face Enrollment</h2>
                  <p>Position your face inside the camera guide to begin biometric enrollment.</p>
                </div>
              </div>

              <div className="enrollment-header-badges">
                {/* Connection Status Badge */}
                <span className={`status-badge-modern ${cameraBadgeClass}`}>
                  <span className="status-badge-dot" />
                  <span>{cameraBadgeText}</span>
                </span>

                {/* Enrollment Progress Badge */}
                <span
                  style={{
                    fontSize: "0.74rem",
                    fontWeight: 700,
                    padding: "0.35rem 0.75rem",
                    borderRadius: "9999px",
                    background: "#F7F9FC",
                    border: "1px solid #E2E8F0",
                    color: "#11182D",
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                  }}
                >
                  {job ? `${job.count} / ${job.required} SAMPLES` : "25 SAMPLES REQUIRED"}
                </span>
              </div>
            </div>

            {/* Central Camera Display Area */}
            {isCapturing ? (
              <CaptureStation
                key={job?.id || "capture-active"}
                mock={mock}
                initialStream={preAcquiredStream}
                autoStart={true}
                autoCapture={autoMode}
                targetFrames={job?.required || 50}
                currentCount={job?.count || 0}
                onCapture={handleCapture}
                onTelemetryChange={setTelemetry}
              />
            ) : isProcessing ? (
              <div
                className="camera-preview-modern"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "2.5rem",
                  textAlign: "center",
                }}
              >
                <div
                  style={{
                    width: "52px",
                    height: "52px",
                    borderRadius: "50%",
                    border: "3.5px solid rgba(13, 183, 168, 0.25)",
                    borderTopColor: "#0DB7A8",
                    animation: "spin 1s linear infinite",
                    marginBottom: "1.25rem",
                  }}
                />
                <h3 style={{ fontSize: "1.2rem", fontWeight: 800, color: "#FFFFFF", margin: "0 0 0.5rem" }}>
                  Generating ArcFace Biometric Embedding
                </h3>
                <p style={{ fontSize: "0.85rem", color: "#94A3B8", maxWidth: "380px", margin: "0 auto" }}>
                  Running MiniFASNet anti-spoofing verification and AES-256 vault encryption...
                </p>
              </div>
            ) : isFinished ? (
              <div
                className="camera-preview-modern"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "2.5rem",
                  textAlign: "center",
                }}
              >
                <div
                  style={{
                    width: "60px",
                    height: "60px",
                    borderRadius: "50%",
                    background: "rgba(5, 150, 105, 0.2)",
                    color: "#34D399",
                    display: "grid",
                    placeItems: "center",
                    marginBottom: "1.25rem",
                  }}
                >
                  <CheckCircle2 size={34} />
                </div>
                <h3 style={{ fontSize: "1.25rem", fontWeight: 800, color: "#FFFFFF", margin: "0 0 0.5rem" }}>
                  Biometric Capture Complete
                </h3>
                <p style={{ fontSize: "0.86rem", color: "#94A3B8", maxWidth: "380px", margin: "0 auto" }}>
                  Camera hardware tracks stopped. Biometric template is safely encrypted in the vault.
                </p>
              </div>
            ) : (
              /* Standby Preview Card with Live-Ready Alignment Reticle */
              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                <div
                  style={{
                    background: "#F8FAFC",
                    border: "1px solid #E2E8F0",
                    borderRadius: "12px",
                    padding: "12px 14px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "8px",
                  }}
                >
                  <span style={{ fontSize: "0.8rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "#64748B" }}>
                    Capture Method
                  </span>
                  <div className="capture-method-segmented">
                    <button type="button" className="capture-method-btn active">
                      <Camera size={14} style={{ color: "#0DB7A8" }} />
                      <span>Webcam RGB Camera</span>
                    </button>
                    <button type="button" className="capture-method-btn">
                      <ScanFace size={14} />
                      <span>Registered Face Scanner</span>
                    </button>
                  </div>
                </div>

                <div className="camera-preview-modern">
                  <div className="reticle-corner-bracket bracket-tl" />
                  <div className="reticle-corner-bracket bracket-tr" />
                  <div className="reticle-corner-bracket bracket-bl" />
                  <div className="reticle-corner-bracket bracket-br" />

                  <div className="face-guide-reticle">
                    <Camera size={44} style={{ color: "#0DB7A8", opacity: 0.8, marginBottom: "8px" }} />
                    <div style={{ fontSize: "0.88rem", fontWeight: 750, color: "#FFFFFF" }}>
                      Face Positioning Guide
                    </div>
                    <div style={{ fontSize: "0.75rem", color: "#94A3B8", marginTop: "2px" }}>
                      Eye-level camera alignment
                    </div>
                  </div>

                  <div className="camera-instruction-pill">
                    <span className="instruction-pulse-dot dot-amber" />
                    <span>Check consent in left panel & click Start Live Camera</span>
                  </div>
                </div>
              </div>
            )}

            {/* Bottom Camera Indicators & Diagnostics Bar */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                gap: "0.75rem",
                paddingTop: "0.85rem",
                borderTop: "1px solid #E2E8F0",
                fontSize: "0.78rem",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", color: "#64748B" }}>
                <Sun size={15} style={{ color: "#D97706" }} />
                <span>Optimal Lighting: 45–195 lux</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", color: "#64748B" }}>
                <ScanFace size={15} style={{ color: "#0DB7A8" }} />
                <span>Full Face Angle: ±15° Yaw/Pitch</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", color: "#64748B" }}>
                <ShieldCheck size={15} style={{ color: "#059669" }} />
                <span>Anti-Spoofing: MiniFASNet V2</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
