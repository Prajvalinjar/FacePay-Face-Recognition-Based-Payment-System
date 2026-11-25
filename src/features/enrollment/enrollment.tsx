"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ScanFace, ShieldCheck, AlertCircle, Clock } from "lucide-react";
import { api } from "@/lib/api/client";
import type { Job, Capture, Person } from "@/types";
import { CaptureStation } from "@/components/camera/capture-station";
import { Review } from "@/components/camera/palm-camera";
import { OnboardingGate } from "@/features/enrollment/onboarding-gate";
import { PageTitle, Failure, Loading } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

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
  const activeJobIdRef = useRef<string | null>(null);
  const cache = useQueryClient();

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
    onSuccess: (data) => {
      activeJobIdRef.current = data.id;
      setJob(data);
      setFeedbackMsg(data.message || "");
      void cache.invalidateQueries({ queryKey: ["biometricStatus"] });
    },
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
    },
    onError: (err) => {
      setFeedbackMsg((err as Error).message);
    },
  });

  const poll = useQuery({
    queryKey: ["enrollment-status", job?.id],
    queryFn: () => api.status(job!.id),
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

  function reset() {
    activeJobIdRef.current = null;
    setJob(null);
    setSample(null);
    setConsent(false);
    setFeedbackMsg("");
    start.reset();
    submit.reset();
    void cache.invalidateQueries({ queryKey: ["biometricStatus"] });
  }

  function handleCancel() {
    if (job?.id) {
      void api.cancelEnrollment(job.id);
    }
    reset();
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
          <section className="card form-card stack">
            {!job ? (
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
                    onChange={(e) => setConsent(e.target.checked)}
                  />
                  I confirm I am presenting my own live face and consent to AES-256 encrypted biometric template creation.
                </label>
                {mock && (
                  <label className="field">
                    Simulated processing outcome
                    <select
                      value={scenario}
                      onChange={(e) => setScenario(e.target.value)}
                    >
                      <option value="success">Enrollment completed</option>
                      <option value="failure">Processing failed</option>
                    </select>
                  </label>
                )}
                <Button
                  disabled={!consent || start.isPending}
                  onClick={() => start.mutate()}
                >
                  {currentCanonical === "ACTIVE" ? "Update face enrollment" : "Start enrollment"}
                </Button>
                {start.error && <Failure error={start.error} />}
              </>
            ) : ended ? (
              <>
                {status.template_status === "ReviewRequired" ? (
                  <Clock className="large-icon" style={{ color: "#d97706" }} />
                ) : (
                  <CheckCircle2 className="large-icon" />
                )}
                <h2>
                  {status.status === "completed"
                    ? status.template_status === "ReviewRequired"
                      ? "Submitted for Supervised Review"
                      : "Biometric Enrollment Completed"
                    : status.status === "expired"
                      ? "Enrollment Session Expired"
                      : "Enrollment Failed"}
                </h2>
                <p>
                  {status.message ||
                    (status.status === "completed"
                      ? "Your facial biometric template has been securely created and AES-256 encrypted."
                      : "The biometric engine could not validate the submitted frames.")}
                </p>
                {status.status === "completed" && (
                  <div
                    style={{
                      padding: "0.75rem 1rem",
                      borderRadius: "0.5rem",
                      background: status.payment_eligible ? "rgba(16, 185, 129, 0.1)" : "#fffbeb",
                      border: status.payment_eligible ? "1px solid #10b981" : "1px solid #fde68a",
                      color: status.payment_eligible ? "#065f46" : "#92400e",
                      fontSize: "0.85rem",
                    }}
                  >
                    <strong>Retail Payment Eligibility:</strong>{" "}
                    {status.payment_eligible
                      ? "Active — you can pay phone-free at FacePay merchant terminals."
                      : "Pending Supervised Approval — remote browser enrollments require admin/agent review before retail checkout activation."}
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
            ) : job.status === "processing" ? (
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
                  className={
                    i ===
                    (ended ? 3 : job?.status === "processing" ? 2 : job ? 1 : 0)
                      ? "current"
                      : ""
                  }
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
