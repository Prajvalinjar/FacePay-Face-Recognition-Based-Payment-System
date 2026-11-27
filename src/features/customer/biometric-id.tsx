"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ScanFace, ShieldCheck, Lock, RefreshCw, Trash2, CheckCircle2, Clock, AlertTriangle } from "lucide-react";
import { api } from "@/lib/api/client";
import { PageTitle, Failure, Loading } from "@/components/ui/common";
import { Button } from "@/components/ui/button";
import type { Person } from "@/types";

export function BiometricIdFeature({ me }: { me: Person | null }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletedBanner, setDeletedBanner] = useState(false);
  const [expressCapPaise, setExpressCapPaise] = useState<number>(200000);
  const [expressFeedback, setExpressFeedback] = useState<string>("");

  const statusQuery = useQuery({
    queryKey: ["biometricStatus", me?.id],
    queryFn: () => api.biometricStatus(),
    refetchInterval: 5000,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  const expressMutation = useMutation({
    mutationFn: (input: { enabled: boolean; max_amount_paise?: number }) =>
      api.updateExpressPreferences(input),
    onSuccess: (res) => {
      setExpressFeedback(res.message);
      void qc.invalidateQueries({ queryKey: ["biometricStatus"] });
      void qc.invalidateQueries({ queryKey: ["auth-session"] });
      router.refresh();
    },
    onError: (err: unknown) => {
      setExpressFeedback(err instanceof Error ? err.message : "Could not update FacePay Express settings.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.deleteBiometricData(),
    onSuccess: () => {
      setConfirmDelete(false);
      setDeletedBanner(true);
      void qc.invalidateQueries({ queryKey: ["biometricStatus"] });
      void qc.invalidateQueries({ queryKey: ["session-enrollment"] });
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
        tag="Customer security"
        title="Digital Biometric ID"
        subtitle="Manage your encrypted FacePay identity credentials, retention policy, and payment eligibility."
      />

      <div style={{ maxWidth: "720px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "1.25rem" }}>
        {deletedBanner && (
          <div className="notice success" role="status">
            <CheckCircle2 size={18} />
            <span>Your biometric templates and sample embeddings have been permanently deleted.</span>
          </div>
        )}

        {statusQuery.isError && (
          <Failure error={statusQuery.error} retry={() => statusQuery.refetch()} />
        )}

        {/* Main Digital ID Card */}
        <div
          style={{
            background: "linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #4c1d95 100%)",
            borderRadius: "1.25rem",
            padding: "1.5rem",
            color: "#f8fafc",
            boxShadow: "0 10px 25px -5px rgba(76, 29, 149, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.15)",
            position: "relative",
            overflow: "hidden",
          }}
        >
          <div style={{ position: "absolute", right: "-15px", bottom: "-20px", opacity: 0.08, pointerEvents: "none" }}>
            <ScanFace size={180} />
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1.25rem" }}>
            <div>
              <span style={{ fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.08em", color: "#c4b5fd" }}>
                FacePay Digital Identity Card
              </span>
              <h2 style={{ fontSize: "1.4rem", fontWeight: 800, margin: "0.25rem 0 0" }}>
                {me?.name || "Customer Account"}
              </h2>
              <span style={{ fontSize: "0.8rem", color: "#a78bfa", wordBreak: "break-all" }}>{me?.email}</span>
            </div>
            <div
              data-testid="biometric-id-status-pill"
              style={{
                padding: "0.4rem 0.85rem",
                background: isActive
                  ? "rgba(16, 185, 129, 0.2)"
                  : isErrorState
                    ? "rgba(239, 68, 68, 0.2)"
                    : "rgba(245, 158, 11, 0.2)",
                borderRadius: "9999px",
                color: isActive ? "#34d399" : isErrorState ? "#fca5a5" : "#fcd34d",
                fontSize: "0.75rem",
                fontWeight: 700,
                display: "flex",
                alignItems: "center",
                gap: "0.35rem",
                border: isActive
                  ? "1px solid rgba(16, 185, 129, 0.4)"
                  : isErrorState
                    ? "1px solid rgba(239, 68, 68, 0.4)"
                    : "1px solid rgba(245, 158, 11, 0.4)",
              }}
            >
              {isActive ? <ShieldCheck size={14} /> : isErrorState ? <AlertTriangle size={14} /> : <Clock size={14} />}
              <span>{statusQuery.isLoading ? "CHECKING..." : displayLabel}</span>
            </div>
          </div>

          <div style={{ marginBottom: "1.25rem" }}>
            <span style={{ fontSize: "0.75rem", color: "#c4b5fd" }}>MASKED BIOMETRIC IDENTITY</span>
            <div style={{ fontSize: "clamp(1.1rem, 4vw, 1.55rem)", fontWeight: 700, fontFamily: "monospace", letterSpacing: "0.08em", marginTop: "0.25rem", color: "#f8fafc" }}>
              {statusQuery.isLoading ? "LOADING..." : maskedId}
            </div>
          </div>

          <div className="grid-3" style={{ gap: "0.85rem", paddingTop: "1rem", borderTop: "1px solid rgba(255, 255, 255, 0.15)", fontSize: "0.8rem" }}>
            <div>
              <div style={{ color: "#c4b5fd", fontSize: "0.7rem" }}>Modality &amp; Version</div>
              <div style={{ fontWeight: 600 }}>
                {bio?.has_template ? `ArcFace 512-d · v${bio.version}` : "No active template"}
              </div>
            </div>
            <div>
              <div style={{ color: "#c4b5fd", fontSize: "0.7rem" }}>Vault Encryption</div>
              <div style={{ fontWeight: 600 }}>AES-256-GCM</div>
            </div>
            <div>
              <div style={{ color: "#c4b5fd", fontSize: "0.7rem" }}>Retail Payments</div>
              <div style={{ fontWeight: 600, color: paymentEligible ? "#34d399" : "#fcd34d" }}>
                {paymentEligible
                  ? "Eligible"
                  : canonicalStatus === "PENDING_REVIEW"
                    ? "Pending Review"
                    : "Not Eligible"}
              </div>
            </div>
          </div>
        </div>

        {bio?.review_reason &&
          (canonicalStatus === "PENDING_REVIEW" ||
            canonicalStatus === "REJECTED" ||
            canonicalStatus === "REVOKED" ||
            canonicalStatus === "RE_ENROLLMENT_REQUIRED") && (
          <div
            style={{
              padding: "0.9rem 1rem",
              borderRadius: "0.75rem",
              background: isErrorState ? "#fef2f2" : "#fffbeb",
              border: isErrorState ? "1px solid #fecaca" : "1px solid #fde68a",
              color: isErrorState ? "#991b1b" : "#92400e",
              fontSize: "0.85rem",
            }}
          >
            <strong>
              {canonicalStatus === "REJECTED"
                ? "Enrollment Rejected:"
                : canonicalStatus === "REVOKED"
                  ? "Biometric Revoked:"
                  : canonicalStatus === "RE_ENROLLMENT_REQUIRED"
                    ? "Re-enrollment Required:"
                    : "Verification Pending:"}
            </strong>{" "}
            {bio.review_reason}
          </div>
        )}

        {/* FacePay Express Default Contactless Preferences */}
        <div className="card form-card stack" data-testid="express-preferences-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem", flexWrap: "wrap" }}>
            <div>
              <h3 style={{ fontSize: "1.05rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <ScanFace size={18} style={{ color: "#7c3aed" }} />
                <span>FacePay Express — Contactless Checkout</span>
              </h3>
              <p style={{ fontSize: "0.82rem", color: "var(--muted)", marginTop: "0.3rem", lineHeight: 1.5 }}>
                Enabled automatically in educational demo mode once your face template is active and payment-eligible — no toggle needed before paying hands-free with a live on-screen head gesture.
              </p>
            </div>
            <span
              className="badge"
              style={{
                background: (bio?.express_checkout_enabled ?? true) ? "#ecfdf5" : "#f1f5f9",
                color: (bio?.express_checkout_enabled ?? true) ? "#047857" : "#475569",
                border: `1px solid ${(bio?.express_checkout_enabled ?? true) ? "#a7f3d0" : "#cbd5e1"}`,
              }}
            >
              {(bio?.express_checkout_enabled ?? true)
                ? `Active by Default (up to ₹${((bio?.express_max_amount_paise ?? expressCapPaise) / 100).toFixed(0)})`
                : "Mobile Approval Only"}
            </span>
          </div>

          {expressFeedback && (
            <div className="notice success" role="status">
              <CheckCircle2 size={16} />
              <span>{expressFeedback}</span>
            </div>
          )}

          {!paymentEligible && (
            <div className="notice" style={{ fontSize: "0.82rem", color: "#92400e", background: "#fffbeb", borderColor: "#fde68a" }}>
              <AlertTriangle size={16} />
              <span>Activate face enrollment and retail payment eligibility before opting into FacePay Express.</span>
            </div>
          )}

          {bio?.express_system_enabled === false && (
            <div className="notice" style={{ fontSize: "0.82rem", color: "#991b1b", background: "#fef2f2", borderColor: "#fecaca" }}>
              <AlertTriangle size={16} />
              <span>FacePay Express is disabled in the current backend security policy; standard mobile session approval remains active.</span>
            </div>
          )}

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.85rem",
              paddingTop: "0.75rem",
              borderTop: "1px solid var(--line)",
            }}
          >
            <label className="field" style={{ minWidth: "210px", marginBottom: 0 }}>
              <span style={{ fontSize: "0.78rem", color: "var(--muted)" }}>Per-transaction Express limit</span>
              <select
                value={String(
                  Math.min(
                    expressCapPaise,
                    bio?.express_system_cap_paise ?? 200000,
                  ),
                )}
                disabled={!paymentEligible || expressMutation.isPending || bio?.express_system_enabled === false}
                onChange={(e) => setExpressCapPaise(Number(e.target.value))}
              >
                <option value="50000">₹500.00 max</option>
                <option value="100000">₹1,000.00 max</option>
                <option value="200000">₹2,000.00 max</option>
              </select>
            </label>

            <div className="actions">
              {bio?.express_checkout_enabled &&
                expressCapPaise !== (bio?.express_max_amount_paise ?? 200000) && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!paymentEligible || expressMutation.isPending || bio?.express_system_enabled === false}
                    onClick={() =>
                      expressMutation.mutate({
                        enabled: true,
                        max_amount_paise: expressCapPaise,
                      })
                    }
                  >
                    Save Limit
                  </Button>
                )}
              <Button
                type="button"
                variant={(bio?.express_checkout_enabled ?? true) ? "outline" : "default"}
                disabled={!paymentEligible || expressMutation.isPending || bio?.express_system_enabled === false}
                onClick={() =>
                  expressMutation.mutate({
                    enabled: !(bio?.express_checkout_enabled ?? true),
                    max_amount_paise: expressCapPaise,
                  })
                }
              >
                <ShieldCheck size={15} />
                {expressMutation.isPending
                  ? "Updating…"
                  : (bio?.express_checkout_enabled ?? true)
                    ? "Switch to Mobile-Only Approval"
                    : "Re-enable FacePay Express"}
              </Button>
            </div>
          </div>

          <p style={{ fontSize: "0.75rem", color: "var(--muted)", margin: 0 }}>
            Educational wallet simulation safeguard: bills above your Express cap or opted-out accounts fall back to optional mobile approval.
          </p>
        </div>

        {/* Security, Retention & Deletion Controls */}
        <div className="card form-card stack">
          <h3 style={{ fontSize: "1.05rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Lock size={18} style={{ color: "#7c3aed" }} />
            <span>Biometric Privacy, Retention &amp; Deletion</span>
          </h3>
          {statusQuery.isLoading ? (
            <Loading label="Loading biometric status…" />
          ) : (
            <p style={{ fontSize: "0.86rem", color: "var(--muted)", lineHeight: 1.6 }}>
              Your facial template is encrypted with AES-256-GCM and retained for{" "}
              <strong>{bio?.retention_days ?? 365} days</strong>
              {bio?.retention_expires_at
                ? ` (scheduled expiry: ${new Date(bio.retention_expires_at).toLocaleDateString("en-IN")})`
                : ""}. Raw camera photos are never saved on disk. You may re-enroll or permanently erase your biometric data at any time.
            </p>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", paddingTop: "1rem", borderTop: "1px solid var(--line)" }}>
            <div style={{ fontSize: "0.85rem" }}>
              <strong>Update or reset facial biometrics</strong>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                Use your device front camera to enroll, update, or permanently delete stored templates.
              </div>
            </div>
            <div className="actions">
              <Button asChild>
                <Link href="/user/enroll">
                  <RefreshCw size={14} />
                  {isActive ? "Manage / Update Face" : "Enroll Your Face"}
                </Link>
              </Button>
              {bio?.has_template && !confirmDelete && (
                <Button variant="outline" onClick={() => setConfirmDelete(true)}>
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
              <div style={{ fontSize: "0.86rem" }}>
                <strong>Confirm Permanent Biometric Deletion:</strong> This immediately revokes retail FacePay eligibility and deletes your encrypted template and consent record.
              </div>
              <div className="actions">
                <Button
                  onClick={() => deleteMutation.mutate()}
                  disabled={deleteMutation.isPending}
                  style={{ background: "#dc2626", color: "#fff" }}
                >
                  {deleteMutation.isPending ? "Deleting…" : "Confirm Permanent Delete"}
                </Button>
                <Button variant="outline" onClick={() => setConfirmDelete(false)}>
                  Keep Template
                </Button>
              </div>
              {deleteMutation.error && <Failure error={deleteMutation.error} />}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
