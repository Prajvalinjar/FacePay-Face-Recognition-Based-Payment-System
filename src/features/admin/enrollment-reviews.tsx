"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  AlertTriangle,
} from "lucide-react";
import { api } from "@/lib/api/client";
import type { AdminReviewDecisionAction, AdminReviewItem } from "@/types";
import { PageTitle, Loading, Failure } from "@/components/ui/common";
import { Button } from "@/components/ui/button";

function statusBadgeStyle(status?: string) {
  const s = (status || "").toUpperCase();
  if (s === "ACTIVE") {
    return { bg: "rgba(16, 185, 129, 0.14)", color: "#047857", border: "rgba(16, 185, 129, 0.35)" };
  }
  if (s === "REJECTED" || s === "REVOKED") {
    return { bg: "rgba(239, 68, 68, 0.12)", color: "#b91c1c", border: "rgba(239, 68, 68, 0.35)" };
  }
  return { bg: "rgba(245, 158, 11, 0.14)", color: "#b45309", border: "rgba(245, 158, 11, 0.35)" };
}

export function EnrollmentReviewQueue() {
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<"pending" | "all">("pending");
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const reviewsQuery = useQuery({
    queryKey: ["adminReviews", statusFilter],
    queryFn: () => api.adminReviews(statusFilter),
    refetchInterval: 10000,
    staleTime: 0,
  });

  const decideMutation = useMutation({
    mutationFn: ({
      id,
      decision,
      notes,
    }: {
      id: string;
      decision: AdminReviewDecisionAction;
      notes?: string;
    }) => api.decideReview(id, decision, notes),
    onSuccess: (res) => {
      setActionMsg(
        `Decision recorded: template ${res.template_id.slice(0, 8)} is now ${res.canonical_status || res.status}.`,
      );
      void qc.invalidateQueries({ queryKey: ["adminReviews"] });
      void qc.invalidateQueries({ queryKey: ["biometricStatus"] });
    },
  });

  const reviews: AdminReviewItem[] = reviewsQuery.data || [];

  return (
    <div className="card" style={{ padding: "1.35rem" }} data-testid="admin-enrollment-review-queue">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.75rem",
          marginBottom: "1rem",
        }}
      >
        <div>
          <h2
            style={{
              fontSize: "1.12rem",
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              margin: 0,
            }}
          >
            <Clock size={18} style={{ color: "#d97706" }} />
            Enrollment Review &amp; Biometric Authorization Queue
          </h2>
          <p style={{ fontSize: "0.84rem", color: "var(--muted)", marginTop: "0.25rem" }}>
            Inspect remote mobile enrollments, MiniFASNet liveness telemetry, duplicate checks, and record an auditable admin decision. Raw biometric embeddings are never exposed.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <div
            style={{
              display: "inline-flex",
              gap: "0.25rem",
              background: "var(--hover)",
              padding: "0.25rem",
              borderRadius: "0.5rem",
            }}
          >
            <button
              type="button"
              data-testid="review-filter-pending"
              onClick={() => setStatusFilter("pending")}
              style={{
                padding: "0.38rem 0.75rem",
                borderRadius: "0.35rem",
                border: "none",
                cursor: "pointer",
                fontSize: "0.8rem",
                fontWeight: 700,
                background: statusFilter === "pending" ? "#7c3aed" : "transparent",
                color: statusFilter === "pending" ? "#ffffff" : "var(--muted)",
              }}
            >
              Pending Review
            </button>
            <button
              type="button"
              data-testid="review-filter-all"
              onClick={() => setStatusFilter("all")}
              style={{
                padding: "0.38rem 0.75rem",
                borderRadius: "0.35rem",
                border: "none",
                cursor: "pointer",
                fontSize: "0.8rem",
                fontWeight: 700,
                background: statusFilter === "all" ? "#7c3aed" : "transparent",
                color: statusFilter === "all" ? "#ffffff" : "var(--muted)",
              }}
            >
              All Enrollments
            </button>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void reviewsQuery.refetch()}
            disabled={reviewsQuery.isFetching}
          >
            <RefreshCw size={14} />
            Refresh
          </Button>
        </div>
      </div>

      {actionMsg && (
        <div className="notice success" style={{ marginBottom: "1rem" }} data-testid="admin-review-feedback">
          <CheckCircle2 size={16} />
          <span>{actionMsg}</span>
        </div>
      )}
      {reviewsQuery.isError && <Failure error={reviewsQuery.error} retry={() => reviewsQuery.refetch()} />}
      {decideMutation.error && <Failure error={decideMutation.error} />}

      {reviewsQuery.isLoading ? (
        <Loading label="Loading enrollment review records…" />
      ) : reviews.length === 0 ? (
        <div
          data-testid="admin-reviews-empty"
          style={{
            padding: "1.75rem",
            textAlign: "center",
            color: "var(--muted)",
            background: "var(--hover)",
            borderRadius: "0.65rem",
            fontSize: "0.88rem",
          }}
        >
          No biometric templates match the current filter.
        </div>
      ) : (
        <div style={{ display: "grid", gap: "0.95rem" }}>
          {reviews.map((r) => {
            const st = r.review_status || r.raw_status || r.status || "PENDING_REVIEW";
            const badge = statusBadgeStyle(st);
            const noteVal = notesById[r.template_id] ?? "";
            const submitDecision = (decision: AdminReviewDecisionAction) => {
              decideMutation.mutate({
                id: r.template_id,
                decision,
                notes:
                  noteVal.trim() ||
                  (decision === "approve"
                    ? "Verified customer identity proofing and liveness score."
                    : decision === "request_reenrollment"
                      ? "Please capture fresh front-camera frames in bright even lighting."
                      : decision === "revoke"
                        ? "Biometric checkout permission revoked by admin."
                        : "Rejected during admin biometric review."),
              });
            };

            return (
              <div
                key={r.template_id}
                data-testid={`review-card-${r.template_id}`}
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: "0.85rem",
                  padding: "1.1rem",
                  background: "var(--panel)",
                  display: "grid",
                  gap: "0.85rem",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    flexWrap: "wrap",
                    gap: "0.6rem",
                  }}
                >
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                      <strong style={{ fontSize: "1rem" }}>{r.user_name}</strong>
                      <span className="mono" style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                        {r.masked_id || r.template_id.slice(0, 12)}
                      </span>
                    </div>
                    <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginTop: "0.15rem" }}>
                      {r.user_email} · Account: <span className="mono">{r.user_id || "—"}</span>
                      {r.identity_document_ref ? ` · ID Ref: ${r.identity_document_ref}` : ""}
                    </div>
                  </div>
                  <span
                    data-testid={`review-status-pill-${r.template_id}`}
                    style={{
                      padding: "0.28rem 0.65rem",
                      borderRadius: "9999px",
                      fontSize: "0.74rem",
                      fontWeight: 700,
                      background: badge.bg,
                      color: badge.color,
                      border: `1px solid ${badge.border}`,
                    }}
                  >
                    {st}
                  </span>
                </div>

                <div
                  className="grid-4"
                  style={{
                    gap: "0.65rem",
                    padding: "0.75rem",
                    borderRadius: "0.65rem",
                    background: "var(--hover)",
                    fontSize: "0.8rem",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "0.7rem", color: "var(--muted)", textTransform: "uppercase" }}>
                      Enrollment Date
                    </div>
                    <strong>
                      {r.created_at ? new Date(r.created_at).toLocaleString("en-IN") : "—"}
                    </strong>
                  </div>
                  <div>
                    <div style={{ fontSize: "0.7rem", color: "var(--muted)", textTransform: "uppercase" }}>
                      Device &amp; Capture
                    </div>
                    <strong>
                      {r.capture_channel} ({r.hand_designation || "Frontal"})
                    </strong>
                    {r.accepted_samples != null && (
                      <div style={{ fontSize: "0.72rem", color: "var(--muted)" }}>
                        {r.accepted_samples}/{r.required_samples ?? 12} frames · {r.enrollment_validation_status || "VALIDATED"}
                      </div>
                    )}
                  </div>
                  <div>
                    <div style={{ fontSize: "0.7rem", color: "var(--muted)", textTransform: "uppercase" }}>
                      MiniFASNet Liveness
                    </div>
                    <strong>
                      {r.liveness_status || "LIVE"}{" "}
                      {r.liveness_score != null ? `(${Math.round(r.liveness_score * 100)}%)` : ""}
                    </strong>
                    {r.min_liveness_score != null && (
                      <div style={{ fontSize: "0.72rem", color: "var(--muted)" }}>
                        Min score: {Math.round(r.min_liveness_score * 100)}%
                      </div>
                    )}
                  </div>
                  <div>
                    <div style={{ fontSize: "0.7rem", color: "var(--muted)", textTransform: "uppercase" }}>
                      Duplicate Check
                    </div>
                    <strong style={{ color: (r.duplicate_detection_result || "").includes("Similarity") ? "#b45309" : "#047857" }}>
                      {r.duplicate_detection_result || "Clear"}
                    </strong>
                  </div>
                </div>

                {(r.security_flags?.length || r.review_reason) && (
                  <div style={{ display: "grid", gap: "0.45rem" }}>
                    {r.security_flags && r.security_flags.length > 0 && (
                      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                        {r.security_flags.map((flag) => (
                          <span
                            key={flag}
                            style={{
                              fontSize: "0.7rem",
                              fontWeight: 700,
                              padding: "0.18rem 0.5rem",
                              borderRadius: "0.35rem",
                              background: flag.includes("DUPLICATE") ? "#fef3c7" : "#f1f5f9",
                              color: flag.includes("DUPLICATE") ? "#92400e" : "#334155",
                              border: "1px solid #cbd5e1",
                            }}
                          >
                            {flag}
                          </span>
                        ))}
                      </div>
                    )}
                    {r.review_reason && (
                      <div style={{ fontSize: "0.82rem", color: "var(--muted)", display: "flex", alignItems: "center", gap: "0.35rem" }}>
                        <AlertTriangle size={14} style={{ color: "#d97706", flexShrink: 0 }} />
                        <span>{r.review_reason}</span>
                      </div>
                    )}
                  </div>
                )}

                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
                  <input
                    type="text"
                    placeholder="Optional auditable decision note…"
                    value={noteVal}
                    onChange={(e) =>
                      setNotesById((prev) => ({ ...prev, [r.template_id]: e.target.value }))
                    }
                    style={{
                      flex: "1 1 220px",
                      minHeight: "38px",
                      padding: "0.45rem 0.75rem",
                      borderRadius: "0.45rem",
                      border: "1px solid var(--line)",
                      background: "var(--panel)",
                      fontSize: "0.83rem",
                    }}
                  />
                  <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                    <Button
                      size="sm"
                      data-testid={`approve-review-${r.template_id}`}
                      disabled={decideMutation.isPending}
                      onClick={() => submitDecision("approve")}
                    >
                      <ShieldCheck size={14} /> Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      data-testid={`reenroll-review-${r.template_id}`}
                      disabled={decideMutation.isPending}
                      onClick={() => submitDecision("request_reenrollment")}
                    >
                      <RefreshCw size={14} /> Request Re-enrollment
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      data-testid={`reject-review-${r.template_id}`}
                      disabled={decideMutation.isPending}
                      onClick={() => submitDecision("reject")}
                    >
                      <XCircle size={14} /> Reject
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function EnrollmentReviewFeature() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      <PageTitle
        tag="Super Admin Governance"
        title="Enrollment Review"
        subtitle="Audit mobile biometric submissions, inspect liveness and duplicate-check flags, and authorize customer retail FacePay eligibility."
      />
      <EnrollmentReviewQueue />
    </div>
  );
}
