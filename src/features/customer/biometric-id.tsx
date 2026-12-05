"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ScanFace,
  ShieldCheck,
  Lock,
  RefreshCw,
  Trash2,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Fingerprint,
  KeyRound,
  Shield,
} from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Failure, Loading } from "@/components/ui/common";
import { Button } from "@/components/ui/button";
import type { Person } from "@/types";

export function BiometricIdFeature({ me }: { me: Person | null }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletedBanner, setDeletedBanner] = useState(false);

  const statusQuery = useQuery({
    queryKey: ["biometricStatus", me?.id],
    queryFn: () => api.biometricStatus(),
    refetchInterval: 5000,
    refetchOnWindowFocus: true,
    staleTime: 15000,
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.deleteBiometricData(),
    onSuccess: () => {
      setConfirmDelete(false);
      setDeletedBanner(true);
      void qc.invalidateQueries({ queryKey: ["biometricStatus"] });
      void qc.invalidateQueries({ queryKey: ["session-enrollment"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      router.refresh();
    },
  });

  const bio = statusQuery.data;
  const canonicalStatus: string =
    bio?.canonical_status || me?.biometric_canonical_status || "NOT_ENROLLED";
  const displayLabel: string =
    canonicalStatus === "ACTIVE"
      ? "Face Enrollment Successful"
      : bio?.display_label ||
        (canonicalStatus === "PENDING_REVIEW"
          ? "Enrollment successful — Verification pending"
          : canonicalStatus === "REJECTED"
            ? "Enrollment rejected"
            : canonicalStatus === "REVOKED"
              ? "Enrollment revoked"
              : canonicalStatus === "SUSPENDED"
                ? "Biometric Access Suspended"
                : canonicalStatus === "RE_ENROLLMENT_REQUIRED"
                  ? "Re-enrollment required"
                  : canonicalStatus === "ENROLLMENT_IN_PROGRESS"
                    ? "Enrollment in Progress"
                    : "Enroll Your Face");

  const isActive = canonicalStatus === "ACTIVE";
  const isErrorState =
    canonicalStatus === "REJECTED" ||
    canonicalStatus === "REVOKED" ||
    canonicalStatus === "SUSPENDED";
  const maskedId = bio?.masked_id || "NOT-ENROLLED";
  const paymentEligible = Boolean((bio?.payment_eligible ?? me?.payment_eligible) && isActive);

  return (
    <>
      <PageTitle
        tag="Biometric Security"
        title="Digital Biometric ID"
        subtitle="Manage your encrypted FacePay identity credential, encryption standards, retention policy, and payment eligibility."
      />

      <div style={{ maxWidth: "760px", margin: "0 auto", display: "grid", gap: "1.5rem" }}>
        {deletedBanner && (
          <div
            style={{
              padding: "0.85rem 1rem",
              background: "rgba(16, 185, 129, 0.1)",
              border: "1px solid #10b981",
              borderRadius: "0.5rem",
              color: "#059669",
              fontSize: "0.875rem",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
            }}
            role="status"
          >
            <CheckCircle2 size={18} />
            <span>Your biometric templates and sample embeddings have been permanently deleted from the vault.</span>
          </div>
        )}

        {statusQuery.isError && (
          <Failure error={statusQuery.error} retry={() => statusQuery.refetch()} />
        )}

        {/* Premium Digital ID Card */}
        <div
          style={{
            background: "linear-gradient(135deg, #0b1120 0%, #1e1b4b 45%, #4c1d95 100%)",
            borderRadius: "1.25rem",
            padding: "2rem",
            color: "#f8fafc",
            boxShadow: "0 12px 30px -5px rgba(76, 29, 149, 0.35)",
            border: "1px solid rgba(255, 255, 255, 0.12)",
            position: "relative",
            overflow: "hidden",
          }}
        >
          {/* Subtle watermark */}
          <div
            style={{
              position: "absolute",
              right: "-20px",
              bottom: "-25px",
              opacity: 0.06,
              pointerEvents: "none",
            }}
          >
            <ScanFace size={220} />
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              flexWrap: "wrap",
              gap: "1rem",
              marginBottom: "1.75rem",
            }}
          >
            <div>
              <span
                style={{
                  fontSize: "0.72rem",
                  textTransform: "uppercase",
                  letterSpacing: "0.1em",
                  color: "#c4b5fd",
                  fontWeight: 700,
                }}
              >
                FacePay Biometric Identity Credential
              </span>
              <h2 style={{ fontSize: "1.6rem", fontWeight: 800, margin: "0.35rem 0 0.15rem", letterSpacing: "-0.01em" }}>
                {me?.name || "Customer Account"}
              </h2>
              <span style={{ fontSize: "0.85rem", color: "#a78bfa" }}>{me?.email}</span>
            </div>

            <div
              data-testid="biometric-id-status-pill"
              style={{
                padding: "0.45rem 0.95rem",
                background: isActive
                  ? "rgba(16, 185, 129, 0.2)"
                  : isErrorState
                    ? "rgba(239, 68, 68, 0.2)"
                    : "rgba(245, 158, 11, 0.2)",
                borderRadius: "9999px",
                color: isActive ? "#34d399" : isErrorState ? "#fca5a5" : "#fcd34d",
                fontSize: "0.78rem",
                fontWeight: 700,
                display: "flex",
                alignItems: "center",
                gap: "0.4rem",
                border: isActive
                  ? "1px solid rgba(16, 185, 129, 0.4)"
                  : isErrorState
                    ? "1px solid rgba(239, 68, 68, 0.4)"
                    : "1px solid rgba(245, 158, 11, 0.4)",
              }}
            >
              {isActive ? <ShieldCheck size={15} /> : isErrorState ? <AlertTriangle size={15} /> : <Clock size={15} />}
              <span>{statusQuery.isLoading ? "VERIFYING..." : displayLabel}</span>
            </div>
          </div>

          {/* Masked ID Display */}
          <div style={{ marginBottom: "1.75rem" }}>
            <span style={{ fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.08em", color: "#c4b5fd" }}>
              MASKED BIOMETRIC IDENTIFIER
            </span>
            <div
              style={{
                fontSize: "clamp(1.2rem, 4vw, 1.7rem)",
                fontWeight: 800,
                fontFamily: "monospace",
                letterSpacing: "0.08em",
                marginTop: "0.35rem",
                color: "#f8fafc",
              }}
            >
              {statusQuery.isLoading ? "LOADING..." : maskedId}
            </div>
          </div>

          {/* Biometric Metadata Grid */}
          <div
            className="grid-3"
            style={{
              gap: "1rem",
              paddingTop: "1.25rem",
              borderTop: "1px solid rgba(255, 255, 255, 0.12)",
              fontSize: "0.82rem",
            }}
          >
            <div>
              <div style={{ color: "#c4b5fd", fontSize: "0.72rem" }}>Neural Architecture</div>
              <div style={{ fontWeight: 700, marginTop: "0.2rem" }}>
                {bio?.has_template ? `ArcFace 512-d · v${bio.version}` : "No template"}
              </div>
            </div>
            <div>
              <div style={{ color: "#c4b5fd", fontSize: "0.72rem" }}>Keystore Encryption</div>
              <div style={{ fontWeight: 700, marginTop: "0.2rem" }}>AES-256-GCM Vault</div>
            </div>
            <div>
              <div style={{ color: "#c4b5fd", fontSize: "0.72rem" }}>Merchant Payments</div>
              <div style={{ fontWeight: 700, color: paymentEligible ? "#34d399" : "#fcd34d", marginTop: "0.2rem" }}>
                {paymentEligible
                  ? "Eligible (Active)"
                  : canonicalStatus === "PENDING_REVIEW"
                    ? "Pending Review"
                    : "Not Enrolled"}
              </div>
            </div>
          </div>
        </div>

        {/* Security & Data Retention Policy */}
        <div className="fintech-card stack" style={{ gap: "1rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Lock size={18} style={{ color: "#7c3aed" }} />
            <h3 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0, color: "var(--text)" }}>
              Biometric Privacy, Retention &amp; Security
            </h3>
          </div>

          {statusQuery.isLoading ? (
            <Loading label="Loading biometric status…" />
          ) : (
            <p style={{ fontSize: "0.85rem", color: "var(--muted)", lineHeight: 1.6, margin: 0 }}>
              Your facial template is transformed into an encrypted 512-dimensional vector using AES-256-GCM and retained for{" "}
              <strong style={{ color: "var(--text)" }}>{bio?.retention_days ?? 365} days</strong>
              {bio?.retention_expires_at
                ? ` (scheduled expiry: ${new Date(bio.retention_expires_at).toLocaleDateString("en-IN")})`
                : ""}. Raw photos are never stored. You retain full control to update or permanently delete your biometric identity at any time.
            </p>
          )}

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "1rem",
              paddingTop: "1rem",
              borderTop: "1px solid var(--line)",
            }}
          >
            <div>
              <strong style={{ fontSize: "0.85rem", display: "block", color: "var(--text)" }}>
                Manage or Re-Enroll Face
              </strong>
              <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                Use your device camera to update or retake your biometric template.
              </span>
            </div>

            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <Button asChild style={{ background: "#7c3aed", color: "#fff" }}>
                <Link href="/user/enroll">
                  <RefreshCw size={14} />
                  {isActive ? "Manage / Update Face" : "Enroll Your Face"}
                </Link>
              </Button>
              {bio?.has_template && !confirmDelete && (
                <Button
                  variant="outline"
                  onClick={() => setConfirmDelete(true)}
                  style={{ color: "#dc2626", borderColor: "#fca5a5" }}
                >
                  <Trash2 size={14} />
                  Delete Biometric Data
                </Button>
              )}
            </div>
          </div>

          {confirmDelete && (
            <div
              style={{
                padding: "1rem",
                borderRadius: "0.75rem",
                background: "#fef2f2",
                border: "1px solid #fecaca",
                color: "#991b1b",
                display: "grid",
                gap: "0.75rem",
              }}
            >
              <div style={{ fontWeight: 700, fontSize: "0.9rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <AlertTriangle size={16} />
                <span>Confirm Permanent Biometric Deletion</span>
              </div>
              <p style={{ margin: 0, fontSize: "0.82rem" }}>
                This action is irreversible. All encrypted facial templates, vectors, and payment eligibility will be permanently removed from the FacePay vault.
              </p>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                <Button
                  size="sm"
                  disabled={deleteMutation.isPending}
                  onClick={() => deleteMutation.mutate()}
                  style={{ background: "#dc2626", color: "#fff" }}
                >
                  {deleteMutation.isPending ? "Deleting..." : "Yes, Permanently Delete"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
