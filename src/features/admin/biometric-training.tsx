"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck, CheckCircle2, XCircle, Clock } from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Loading, Failure } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

export function BiometricTrainingFeature() {
  const qc = useQueryClient();
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const reviewsQuery = useQuery({
    queryKey: ["adminReviews"],
    queryFn: () => api.adminReviews(),
  });

  const decideMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "approve" | "reject" }) =>
      api.decideReview(id, decision, decision === "approve" ? "Verified by admin review" : "Rejected by admin review"),
    onSuccess: (res) => {
      setActionMsg(`Template ${res.template_id.slice(0, 8)} marked ${res.status}.`);
      void qc.invalidateQueries({ queryKey: ["adminReviews"] });
    },
  });

  const reviews = reviewsQuery.data || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      <PageTitle
        tag="Platform Governance"
        title="Biometric Models & Supervised Review"
        subtitle="Active neural checkpoints, MiniFASNet PAD configuration, and supervised review queue for remote enrollments."
      />

      {/* Supervised Review Queue */}
      <div className="card" style={{ padding: "1.5rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1rem" }}>
          <div>
            <h2 style={{ fontSize: "1.1rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <Clock size={18} style={{ color: "#d97706" }} />
              Remote Enrollment &amp; Duplicate Review Queue
            </h2>
            <p style={{ fontSize: "0.84rem", color: "var(--muted)", marginTop: "0.2rem" }}>
              Remote mobile enrollments and flagged duplicates require manual approval before retail checkout eligibility activates.
            </p>
          </div>
          <span className="pill">{reviews.length} Pending</span>
        </div>

        {actionMsg && (
          <div className="notice success" style={{ marginBottom: "1rem" }}>
            <CheckCircle2 size={16} />
            <span>{actionMsg}</span>
          </div>
        )}
        {decideMutation.error && <Failure error={decideMutation.error} />}

        {reviewsQuery.isLoading ? (
          <Loading label="Loading review queue…" />
        ) : reviews.length === 0 ? (
          <div style={{ padding: "1.5rem", textAlign: "center", color: "var(--muted)", background: "var(--hover)", borderRadius: "0.5rem", fontSize: "0.86rem" }}>
            No remote enrollments or duplicate templates currently awaiting supervised review.
          </div>
        ) : (
          <div className="table-scroll">
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--line)", textAlign: "left", color: "var(--muted)" }}>
                  <th style={{ padding: "0.65rem" }}>User</th>
                  <th style={{ padding: "0.65rem" }}>Channel / ID Level</th>
                  <th style={{ padding: "0.65rem" }}>Liveness</th>
                  <th style={{ padding: "0.65rem" }}>Reason</th>
                  <th style={{ padding: "0.65rem", textAlign: "right" }}>Decision</th>
                </tr>
              </thead>
              <tbody>
                {reviews.map((r: any) => (
                  <tr key={r.template_id} style={{ borderBottom: "1px solid var(--line)" }}>
                    <td style={{ padding: "0.75rem 0.65rem" }}>
                      <strong>{r.user_name}</strong>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>{r.user_email}</div>
                    </td>
                    <td style={{ padding: "0.75rem 0.65rem" }}>
                      <div>{r.capture_channel}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>{r.identity_verification_level}</div>
                    </td>
                    <td style={{ padding: "0.75rem 0.65rem", fontFamily: "monospace" }}>
                      {r.liveness_score != null ? `${Math.round(r.liveness_score * 100)}%` : "N/A"}
                    </td>
                    <td style={{ padding: "0.75rem 0.65rem", maxWidth: "280px" }}>{r.review_reason || "Remote self-enrollment"}</td>
                    <td style={{ padding: "0.75rem 0.65rem", textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: "0.4rem", flexWrap: "wrap", justifyContent: "flex-end" }}>
                        <Button
                          size="sm"
                          disabled={decideMutation.isPending}
                          onClick={() => decideMutation.mutate({ id: r.template_id, decision: "approve" })}
                        >
                          <ShieldCheck size={14} /> Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={decideMutation.isPending}
                          onClick={() => decideMutation.mutate({ id: r.template_id, decision: "reject" })}
                        >
                          <XCircle size={14} /> Reject
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Model Pipelines Status Card */}
      <div className="grid-3">
        <div className="card" style={{ padding: "1.35rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.75rem" }}>
            <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#3b82f6", textTransform: "uppercase" }}>Stage 1: Detection</span>
            <span style={{ padding: "0.2rem 0.5rem", borderRadius: "9999px", background: "rgba(16, 185, 129, 0.15)", color: "#10b981", fontSize: "0.72rem", fontWeight: 700 }}>
              ONLINE
            </span>
          </div>
          <h3 style={{ fontSize: "1.05rem", fontWeight: 700, margin: "0 0 0.25rem" }}>SCRFD Face Detector</h3>
          <p style={{ fontSize: "0.8rem", color: "var(--muted)", margin: "0 0 0.85rem" }}>
            InsightFace buffalo_s single-stage detector enforcing exactly one face and 5-point alignment landmarks.
          </p>
          <div style={{ fontSize: "0.75rem", fontFamily: "monospace", color: "var(--muted)", background: "var(--hover)", padding: "0.55rem", borderRadius: "0.35rem" }}>
            Checkpoint: det_500m.onnx<br />
            Input: 640x640 RGB<br />
            Runtime: ONNX CPU
          </div>
        </div>

        <div className="card" style={{ padding: "1.35rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.75rem" }}>
            <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#10b981", textTransform: "uppercase" }}>Stage 2: Anti-Spoofing</span>
            <span style={{ padding: "0.2rem 0.5rem", borderRadius: "9999px", background: "rgba(16, 185, 129, 0.15)", color: "#10b981", fontSize: "0.72rem", fontWeight: 700 }}>
              ACTIVE
            </span>
          </div>
          <h3 style={{ fontSize: "1.05rem", fontWeight: 700, margin: "0 0 0.25rem" }}>MiniFASNet V2 &amp; V1SE Ensemble</h3>
          <p style={{ fontSize: "0.8rem", color: "var(--muted)", margin: "0 0 0.85rem" }}>
            Pretrained multi-scale (2.7x &amp; 4.0x) Silent-Face PAD rejecting prints, phone screens, and video replays.
          </p>
          <div style={{ fontSize: "0.75rem", fontFamily: "monospace", color: "var(--muted)", background: "var(--hover)", padding: "0.55rem", borderRadius: "0.35rem" }}>
            Checkpoints: 2.7_80x80_V2 + 4_0_0_V1SE<br />
            Min Live Score: 0.65<br />
            Fail-Closed Zero Debit: ENABLED
          </div>
        </div>

        <div className="card" style={{ padding: "1.35rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.75rem" }}>
            <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#8b5cf6", textTransform: "uppercase" }}>Stage 3: Recognition</span>
            <span style={{ padding: "0.2rem 0.5rem", borderRadius: "9999px", background: "rgba(16, 185, 129, 0.15)", color: "#10b981", fontSize: "0.72rem", fontWeight: 700 }}>
              ONLINE
            </span>
          </div>
          <h3 style={{ fontSize: "1.05rem", fontWeight: 700, margin: "0 0 0.25rem" }}>MobileFaceNet ArcFace</h3>
          <p style={{ fontSize: "0.8rem", color: "var(--muted)", margin: "0 0 0.85rem" }}>
            Extracts 512-dimensional L2-normalized embeddings encrypted with AES-256-GCM.
          </p>
          <div style={{ fontSize: "0.75rem", fontFamily: "monospace", color: "var(--muted)", background: "var(--hover)", padding: "0.55rem", borderRadius: "0.35rem" }}>
            Checkpoint: w600k_mbf.onnx<br />
            Embedding Dim: 512-d<br />
            Cosine Threshold: 0.380
          </div>
        </div>
      </div>

      {/* Model Weights & Enclave Table */}
      <div className="card" style={{ padding: "1.5rem" }}>
        <h2 style={{ fontSize: "1.1rem", fontWeight: 700, margin: "0 0 1rem" }}>Loaded Pretrained Checkpoints &amp; Protection</h2>
        <div className="table-scroll">
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--line)", textAlign: "left", color: "var(--muted)" }}>
                <th style={{ padding: "0.5rem" }}>COMPONENT</th>
                <th style={{ padding: "0.5rem" }}>FILE</th>
                <th style={{ padding: "0.5rem" }}>LICENSE</th>
                <th style={{ padding: "0.5rem" }}>PROTECTION</th>
                <th style={{ padding: "0.5rem" }}>STATUS</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ borderBottom: "1px solid var(--line)" }}>
                <td style={{ padding: "0.75rem 0.5rem", fontWeight: 600 }}>Buffalo_S SCRFD 500M</td>
                <td style={{ padding: "0.75rem 0.5rem", fontFamily: "monospace" }}>det_500m.onnx</td>
                <td style={{ padding: "0.75rem 0.5rem" }}>Non-commercial (InsightFace)</td>
                <td style={{ padding: "0.75rem 0.5rem" }}>Single-Face Gate</td>
                <td style={{ padding: "0.75rem 0.5rem", color: "#10b981", fontWeight: 700 }}>LOADED</td>
              </tr>
              <tr style={{ borderBottom: "1px solid var(--line)" }}>
                <td style={{ padding: "0.75rem 0.5rem", fontWeight: 600 }}>ArcFace MobileFaceNet</td>
                <td style={{ padding: "0.75rem 0.5rem", fontFamily: "monospace" }}>w600k_mbf.onnx</td>
                <td style={{ padding: "0.75rem 0.5rem" }}>Non-commercial (InsightFace)</td>
                <td style={{ padding: "0.75rem 0.5rem" }}>AES-256-GCM Vault</td>
                <td style={{ padding: "0.75rem 0.5rem", color: "#10b981", fontWeight: 700 }}>LOADED</td>
              </tr>
              <tr style={{ borderBottom: "1px solid var(--line)" }}>
                <td style={{ padding: "0.75rem 0.5rem", fontWeight: 600 }}>MiniFASNet V2 (2.7x)</td>
                <td style={{ padding: "0.75rem 0.5rem", fontFamily: "monospace" }}>2.7_80x80_MiniFASNetV2.pth</td>
                <td style={{ padding: "0.75rem 0.5rem" }}>Apache-2.0</td>
                <td style={{ padding: "0.75rem 0.5rem" }}>Fail-Closed PAD Gate</td>
                <td style={{ padding: "0.75rem 0.5rem", color: "#10b981", fontWeight: 700 }}>LOADED</td>
              </tr>
              <tr>
                <td style={{ padding: "0.75rem 0.5rem", fontWeight: 600 }}>MiniFASNet V1SE (4.0x)</td>
                <td style={{ padding: "0.75rem 0.5rem", fontFamily: "monospace" }}>4_0_0_80x80_MiniFASNetV1SE.pth</td>
                <td style={{ padding: "0.75rem 0.5rem" }}>Apache-2.0</td>
                <td style={{ padding: "0.75rem 0.5rem" }}>Fail-Closed PAD Gate</td>
                <td style={{ padding: "0.75rem 0.5rem", color: "#10b981", fontWeight: 700 }}>LOADED</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
