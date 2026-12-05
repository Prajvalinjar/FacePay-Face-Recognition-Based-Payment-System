"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Cpu,
  ShieldCheck,
  Activity,
  Lock,
  ArrowRight,
  RefreshCw,
} from "lucide-react";
import { api } from "@/lib/api/client";
import { Badge, Failure, PageTitle } from "@/components/ui/common";
import { OverviewSkeleton } from "@/components/ui/skeletons";

export function BiometricTrainingFeature() {
  const diagQuery = useQuery({
    queryKey: ["adminBiometricDiagnostics"],
    queryFn: () => api.adminBiometricDiagnostics(),
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });

  if (diagQuery.isLoading) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
        <PageTitle
          tag="Security & System"
          title="Biometric Models & Audit"
          subtitle="Neural engine checkpoints, PAD anti-spoofing status, recognition diagnostics, and read-only threshold parameters."
        />
        <OverviewSkeleton cards={3} />
      </div>
    );
  }

  if (diagQuery.isError || !diagQuery.data) {
    return (
      <Failure
        error={diagQuery.error ?? "Could not load biometric diagnostics."}
        retry={() => void diagQuery.refetch()}
      />
    );
  }

  const d = diagQuery.data;
  const stats = d.recognition_diagnostics;
  const info = d.model_info;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      <PageTitle
        tag="Security & System"
        title="Biometric Models & Audit"
        subtitle="Neural engine checkpoints, PAD anti-spoofing status, recognition diagnostics, and read-only threshold parameters."
      >
        <button
          type="button"
          className="btn ghost"
          onClick={() => void diagQuery.refetch()}
          disabled={diagQuery.isFetching}
        >
          <RefreshCw size={14} /> Refresh Diagnostics
        </button>
      </PageTitle>

      {/* Queue Pointer (No duplicated review UI) */}
      <div
        className="card"
        style={{
          padding: "1rem 1.25rem",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "1rem",
          flexWrap: "wrap",
          borderLeft: "4px solid var(--accent)",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
          <strong style={{ fontSize: "0.95rem" }}>
            Supervised Biometric Enrollment Reviews
          </strong>
          <span className="muted" style={{ fontSize: "0.84rem" }}>
            {d.pending_reviews_count > 0
              ? `${d.pending_reviews_count} remote biometric enrollment(s) awaiting review in Enrollment Reviews.`
              : "All submitted remote enrollments are up to date."}
          </span>
        </div>
        <Link href="/admin/enrollment-reviews" className="btn secondary">
          Open Enrollment Reviews <ArrowRight size={14} />
        </Link>
      </div>

      {/* Section A: Biometric Engine Status */}
      <section className="card stack-md" style={{ padding: "1.35rem" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.75rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Cpu size={18} style={{ color: "var(--accent)" }} />
            <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
              Biometric Engine Status
            </h2>
          </div>
          <Badge value={d.pad_ensemble_ready ? "Active" : "Partial"} />
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
            gap: "0.85rem",
          }}
        >
          {d.engine_status.map((comp) => (
            <div
              key={comp.key}
              style={{
                padding: "0.9rem 1rem",
                borderRadius: "0.75rem",
                border: "1px solid var(--line)",
                background: "var(--surface-muted)",
                display: "flex",
                flexDirection: "column",
                gap: "0.35rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <strong style={{ fontSize: "0.9rem" }}>{comp.name}</strong>
                <Badge value={comp.available ? "Active" : "Failed"} />
              </div>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Stage: {comp.stage} · {comp.protection}
              </div>
              <div style={{ fontSize: "0.76rem", fontFamily: "monospace", color: "var(--muted)" }}>
                {comp.checkpoint}
              </div>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                {comp.detail}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section B & C: Recognition Diagnostics & Read-Only Thresholds */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))",
          gap: "1.25rem",
        }}
      >
        <section className="card stack-md" style={{ padding: "1.35rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Activity size={18} style={{ color: "var(--accent)" }} />
            <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
              Recognition Diagnostics
            </h2>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: "0.75rem",
            }}
          >
            {[
              { label: "Total Scan Attempts", value: stats.total_attempts },
              {
                label: "Match Rate",
                value:
                  stats.match_rate_pct !== null
                    ? `${stats.match_rate_pct}%`
                    : "No scans recorded",
              },
              { label: "Matched Identities", value: stats.matched },
              { label: "Unknown / Unmatched", value: stats.unknown_user },
              { label: "Liveness Rejections", value: stats.liveness_rejections },
              { label: "Quality Rejections", value: stats.quality_rejections },
              { label: "Other Rejections", value: stats.rejected },
              { label: "Model Errors", value: stats.model_failures },
            ].map((item) => (
              <div
                key={item.label}
                style={{
                  padding: "0.75rem 0.9rem",
                  borderRadius: "0.65rem",
                  background: "var(--surface-muted)",
                  border: "1px solid var(--line)",
                }}
              >
                <div className="muted" style={{ fontSize: "0.76rem" }}>
                  {item.label}
                </div>
                <div style={{ fontWeight: 800, fontSize: "1.1rem", marginTop: "0.15rem" }}>
                  {item.value}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card stack-md" style={{ padding: "1.35rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <Lock size={18} style={{ color: "var(--accent)" }} />
              <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
                Model & Security Thresholds
              </h2>
            </div>
            <Badge value="Read-Only" />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem", fontSize: "0.86rem" }}>
            {[
              { label: "Model Version", value: info.model_version },
              { label: "Preprocessing Version", value: info.preprocessing_version },
              { label: "Embedding Vector Dimension", value: `${info.embedding_dim}-D L2-Normalized` },
              { label: "Match Similarity Threshold", value: info.similarity_threshold.toFixed(2) },
              { label: "Candidate Separation Margin", value: info.candidate_separation_margin.toFixed(2) },
              { label: "Duplicate Enrollment Threshold", value: info.duplicate_threshold.toFixed(2) },
              { label: "PAD Liveness Threshold", value: info.pad_threshold.toFixed(2) },
            ].map((row) => (
              <div
                key={row.label}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  padding: "0.5rem 0.75rem",
                  borderRadius: "0.55rem",
                  background: "var(--surface-muted)",
                  border: "1px solid var(--line)",
                }}
              >
                <span className="muted">{row.label}</span>
                <strong style={{ fontFamily: "monospace" }}>{row.value}</strong>
              </div>
            ))}
          </div>

          <p className="muted" style={{ margin: 0, fontSize: "0.78rem" }}>
            Threshold parameters are locked and enforced server-side. Biometric templates remain encrypted and are never exposed in admin diagnostics.
          </p>
        </section>
      </div>

      {/* Section D: Enrollment Lifecycle Summary & Anonymized Outcomes */}
      <section className="card stack-md" style={{ padding: "1.35rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <ShieldCheck size={18} style={{ color: "var(--accent)" }} />
          <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
            Template Lifecycle & Anonymized Verification Outcomes
          </h2>
        </div>

        <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap" }}>
          {Object.entries(d.enrollment_status_counts).length === 0 ? (
            <span className="muted" style={{ fontSize: "0.85rem" }}>
              No biometric templates enrolled yet.
            </span>
          ) : (
            Object.entries(d.enrollment_status_counts).map(([status, count]) => (
              <div
                key={status}
                style={{
                  padding: "0.45rem 0.85rem",
                  borderRadius: "999px",
                  background: "var(--surface-muted)",
                  border: "1px solid var(--line)",
                  fontSize: "0.82rem",
                  fontWeight: 600,
                }}
              >
                {status}: <strong>{count}</strong>
              </div>
            ))
          )}
        </div>

        {d.recent_outcomes.length === 0 ? (
          <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
            No identification attempts recorded yet.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Attempt ID</th>
                  <th>Outcome</th>
                  <th>Score</th>
                  <th>Store / Device</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {d.recent_outcomes.map((o) => (
                  <tr key={o.id}>
                    <td style={{ fontFamily: "monospace", fontSize: "0.8rem" }}>{o.id}</td>
                    <td>
                      <Badge value={o.status} />
                    </td>
                    <td style={{ fontFamily: "monospace" }}>
                      {(o.match_score * 100).toFixed(1)}%
                    </td>
                    <td className="muted">
                      {o.store_id} · {o.device_id}
                    </td>
                    <td className="muted" style={{ fontSize: "0.8rem" }}>
                      {o.created_at
                        ? new Date(o.created_at).toLocaleString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {d.recent_security_events.length > 0 && (
          <div className="stack-xs" style={{ marginTop: "0.5rem" }}>
            <strong style={{ fontSize: "0.88rem" }}>Recent Biometric Security Events</strong>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              {d.recent_security_events.map((evt) => (
                <div
                  key={evt.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    padding: "0.5rem 0.75rem",
                    borderRadius: "0.55rem",
                    background: "var(--surface-muted)",
                    fontSize: "0.82rem",
                    flexWrap: "wrap",
                  }}
                >
                  <span>
                    <strong style={{ fontFamily: "monospace" }}>{evt.action}</strong> — {evt.summary}
                  </span>
                  <span className="muted">
                    {evt.created_at
                      ? new Date(evt.created_at).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "—"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
