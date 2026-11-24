"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ScanFace, ShieldCheck, AlertCircle } from "lucide-react";
import { api } from "@/lib/api/client";
import type { Job, Capture } from "@/types";
import { CaptureStation } from "@/components/camera/capture-station";
import { Review } from "@/components/camera/palm-camera";
import { PageTitle, Failure, Loading } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

export function Enrollment({ mock }: { mock: boolean }) {
  const [consent, setConsent] = useState(false);
  const [handDesignation, setHandDesignation] = useState("Right");
  const [scenario, setScenario] = useState("success");
  const [job, setJob] = useState<Job | null>(null);
  const [sample, setSample] = useState<Capture | null>(null);
  const [autoMode, setAutoMode] = useState(true);
  const [feedbackMsg, setFeedbackMsg] = useState<string>("");
  const activeJobIdRef = useRef<string | null>(null);
  const cache = useQueryClient();

  const start = useMutation({
    mutationFn: () => api.start(consent, mock ? scenario : undefined, handDesignation),
    onSuccess: (data) => {
      activeJobIdRef.current = data.id;
      setJob(data);
      setFeedbackMsg(data.message || "");
    },
  });

  const submit = useMutation({
    mutationFn: (captureData: Capture) => api.capture(job!.id, captureData),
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
  const ended = status?.status === "completed" || status?.status === "failed";

  useEffect(() => {
    if (ended) {
      void cache.invalidateQueries({ queryKey: ["dashboard"] });
      void cache.invalidateQueries({ queryKey: ["records"] });
    }
  }, [ended, cache]);

  function reset() {
    activeJobIdRef.current = null;
    setJob(null);
    setSample(null);
    setConsent(false);
    setFeedbackMsg("");
    start.reset();
    submit.reset();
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

  return (
    <>
      <PageTitle
        tag="User workspace"
        title="Face biometric enrollment"
        subtitle="Automatic multi-frame capture: 20–40 varied samples aggregated into one protected ArcFace reference template."
      />
      <div style={{ maxWidth: "1100px", margin: "0 auto 1.5rem auto" }}>
        {mock ? (
          <div
            style={{
              padding: "0.75rem 1.25rem",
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
              <strong>⚠️ SIMULATED MOCK MODE:</strong> Enrollment is simulated without live ML feature extraction.
            </div>
          </div>
        ) : (
          <div
            style={{
              padding: "0.75rem 1.25rem",
              borderRadius: "0.5rem",
              background: "#f0fdf4",
              border: "1px solid #10b981",
              color: "#166534",
              fontSize: "0.875rem",
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
            }}
          >
            <ShieldCheck style={{ width: "1.25rem", height: "1.25rem", color: "#059669", flexShrink: 0 }} />
            <div>
              <strong>🟢 REAL INFERENCE MODE:</strong> Multi-frame capture feeds into FastAPI backend with ArcFace SFace (<code>sface_arcface_v1</code>) for 128-d canonical reference template creation.
            </div>
          </div>
        )}
      </div>
      <div className="workflow-grid">
        <section className="card form-card stack">
          {!job ? (
            <>
              <ShieldCheck className="large-icon" />
              <h2>Before you enroll</h2>
              <p>
                Center your face steadily inside the camera oval guide.
                The camera will automatically capture 20–40 diverse, quality-checked
                frames across subtle pose variations (straight, slight left, slight right, slight tilt)
                to extract a unified 128-dimensional ArcFace embedding.
              </p>
              <div style={{ padding: "0.75rem 1rem", background: "#f8fafc", borderRadius: "0.5rem", border: "1px solid #e2e8f0", fontSize: "0.85rem", color: "#475569" }}>
                <strong>Architecture Rule:</strong> One user account = Exactly one active face identity = One customer wallet.
              </div>
              <p>
                {mock
                  ? "This simulation records consent and sample counts. The mock service discards images and creates fictional template metadata."
                  : "Your samples are validated for head pose, sharpness, and illumination, then processed through 112×112 facial alignment to generate an AES-256 encrypted template."}
              </p>
              <label className="field" style={{ marginBottom: "0.5rem" }}>
                Enrollment guidance profile
                <select
                  value={handDesignation}
                  onChange={(e) => setHandDesignation(e.target.value)}
                >
                  <option value="Frontal">Frontal & Multi-Angle Pose (Recommended)</option>
                  <option value="HighSensitivity">High-Sensitivity Verification</option>
                </select>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                I consent to this facial biometric enrollment and the processing described
                above.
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
                Start enrollment
              </Button>
              {start.error && <Failure error={start.error} />}
            </>
          ) : ended ? (
            <>
              <CheckCircle2 className="large-icon" />
              <h2>
                {status.status === "completed"
                  ? "Biometric Enrollment Completed"
                  : "Enrollment Failed"}
              </h2>
              <p>
                {status.message ||
                  (status.status === "completed"
                    ? "Your facial biometric template has been securely created, AES-256 encrypted, and linked to your customer wallet."
                    : "The biometric engine could not process the submitted samples.")}
              </p>
              <Button variant="outline" onClick={reset}>
                Start a new enrollment
              </Button>
            </>
          ) : job.status === "processing" ? (
            <>
              <Loading label="Aggregating facial embeddings and creating protected template…" />
              {poll.isError && (
                <Failure error={poll.error} retry={() => poll.refetch()} />
              )}
            </>
          ) : (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
                <span className="kicker" style={{ margin: 0 }}>
                  Sample {job.count} of {job.required} accepted
                </span>
                <label style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.8rem", color: "#64748b", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={autoMode}
                    onChange={(e) => setAutoMode(e.target.checked)}
                  />
                  Auto-submit stream
                </label>
              </div>

              {/* Progress bar */}
              <div style={{ width: "100%", height: "8px", background: "#e2e8f0", borderRadius: "4px", overflow: "hidden", marginBottom: "1rem" }}>
                <div
                  style={{
                    width: `${percent}%`,
                    height: "100%",
                    background: percent >= 100 ? "#16a34a" : "#14b8a6",
                    transition: "width 0.3s ease",
                  }}
                />
              </div>

              {/* Live Guidance Tip */}
              {feedbackMsg && (
                <div
                  style={{
                    padding: "0.6rem 0.9rem",
                    borderRadius: "0.5rem",
                    background: feedbackMsg.includes("Near-duplicate") || feedbackMsg.includes("rejected") ? "#fffbeb" : "#f0fdfa",
                    border: feedbackMsg.includes("Near-duplicate") || feedbackMsg.includes("rejected") ? "1px solid #fde68a" : "1px solid #ccfbf1",
                    color: feedbackMsg.includes("Near-duplicate") || feedbackMsg.includes("rejected") ? "#92400e" : "#0f766e",
                    fontSize: "0.85rem",
                    display: "flex",
                    alignItems: "center",
                    gap: "0.5rem",
                    marginBottom: "1rem",
                  }}
                >
                  <AlertCircle size={16} />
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
              "Instructions & consent",
              "Multi-frame capture",
              "Template aggregation",
              "Enrollment result",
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
    </>
  );
}
