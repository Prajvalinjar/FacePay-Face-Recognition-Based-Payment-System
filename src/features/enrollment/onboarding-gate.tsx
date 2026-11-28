"use client";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  MailCheck,
  ShieldCheck,
  FileCheck2,
  CheckCircle2,
  Lock,
  Smartphone,
  AlertCircle,
} from "lucide-react";
import { api } from "@/lib/api/client";
import type { Person } from "@/types";
import { Button } from "@/components/ui/button";
import { Failure } from "@/components/ui/common";

export function OnboardingGate({
  person,
  onUpdated,
}: {
  person: Person;
  onUpdated: (updated: Person) => void;
}) {
  const contactVerified = Boolean(person.email_verified || person.phone_verified);
  const consentAccepted = Boolean(person.privacy_notice_accepted);
  const identityVerified = Boolean(person.identity_verified);

  // Contact verification state
  const [channel, setChannel] = useState<"email" | "phone">(person.phone ? "email" : "email");
  const [otpSentInfo, setOtpSentInfo] = useState<{ destination: string; preview?: string | null } | null>(null);
  const [otpCode, setOtpCode] = useState("");

  // Privacy & consent state
  const [privacyChecked, setPrivacyChecked] = useState(false);

  // Identity proofing state
  const [docType, setDocType] = useState<"aadhaar_ref" | "pan_ref" | "passport_ref" | "driving_license">("aadhaar_ref");
  const [docLast4, setDocLast4] = useState("");
  const [legalName, setLegalName] = useState(person.name || "");
  const [attestationChecked, setAttestationChecked] = useState(false);

  const sendOtp = useMutation({
    mutationFn: () => api.sendVerification(channel),
    onSuccess: (res) => {
      if (res.sent) {
        setOtpSentInfo({ destination: res.destination_masked, preview: res.dev_otp_preview });
      } else {
        // Delivery failed — backend returned sent=false with an error_message.
        // Preserve any previously sent code info so the user can still enter an
        // existing valid code, while surfacing the delivery error banner.
        setOtpSentInfo((prev) => prev ?? null);
      }
    },
  });

  const verifyOtp = useMutation({
    mutationFn: () => api.verifyContact(channel, otpCode.trim()),
    onSuccess: (updated) => {
      setOtpSentInfo(null);
      setOtpCode("");
      onUpdated(updated);
    },
  });

  const acceptConsent = useMutation({
    mutationFn: () => {
      const isMobile = typeof window !== "undefined" && window.innerWidth <= 768;
      return api.acceptConsent({
        consent_given: privacyChecked,
        privacy_notice_version: "facepay_privacy_v1.0",
        consent_version: "facepay_biometric_v1.0",
        purpose: "mobile_self_enrollment",
        client_channel: isMobile ? "mobile_browser" : "desktop_browser",
      });
    },
    onSuccess: (updated) => onUpdated(updated),
  });

  const submitProofing = useMutation({
    mutationFn: () =>
      api.submitIdentityProofing({
        document_type: docType,
        document_last4: docLast4.trim(),
        full_name_confirmed: legalName.trim(),
        attestation_accepted: attestationChecked,
      }),
    onSuccess: (updated) => onUpdated(updated),
  });

  const currentStep = !contactVerified ? 1 : !consentAccepted ? 2 : !identityVerified ? 3 : 4;

  return (
    <div className="card form-card stack" style={{ maxWidth: "720px", margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
        <span className="pill">Mobile Self-Registration</span>
        <span style={{ fontSize: "0.78rem", color: "#d97706", fontWeight: 600 }}>
          Payment eligibility disabled until enrollment &amp; verification complete
        </span>
      </div>

      {/* Step Indicator */}
      <div className="grid-3" style={{ gap: "0.5rem" }}>
        {[
          { num: 1, title: "Verify Contact", done: contactVerified },
          { num: 2, title: "Privacy & Consent", done: consentAccepted },
          { num: 3, title: "Identity Proofing", done: identityVerified },
        ].map((s) => (
          <div
            key={s.num}
            style={{
              padding: "0.65rem 0.75rem",
              borderRadius: "0.6rem",
              border: currentStep === s.num ? "2px solid #7c3aed" : "1px solid var(--line)",
              background: s.done ? "rgba(16, 185, 129, 0.08)" : currentStep === s.num ? "rgba(124, 58, 237, 0.06)" : "var(--panel)",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              fontSize: "0.82rem",
              fontWeight: 600,
            }}
          >
            {s.done ? (
              <CheckCircle2 size={16} style={{ color: "#10b981", flexShrink: 0 }} />
            ) : (
              <span
                style={{
                  width: "20px",
                  height: "20px",
                  borderRadius: "50%",
                  background: currentStep === s.num ? "#7c3aed" : "var(--line)",
                  color: currentStep === s.num ? "#fff" : "var(--muted)",
                  display: "grid",
                  placeItems: "center",
                  fontSize: "0.72rem",
                  flexShrink: 0,
                }}
              >
                {s.num}
              </span>
            )}
            <span>{s.title}</span>
          </div>
        ))}
      </div>

      {/* STEP 1: Verify Email or Phone */}
      {currentStep === 1 && (
        <div className="stack">
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
            <MailCheck size={22} style={{ color: "#7c3aed" }} />
            <h2>Step 1: Verify your email or phone</h2>
          </div>
          <p>
            Before capturing facial biometrics, confirm you control the contact registered on this FacePay account.
          </p>

          <label className="field">
            Verification channel
            <select
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value === "phone" ? "phone" : "email");
                setOtpSentInfo(null);
              }}
            >
              <option value="email">Email ({person.email})</option>
              {person.phone && (
                <option value="phone" disabled>
                  Phone SMS ({person.phone}) — unavailable
                </option>
              )}
            </select>
            {channel === "phone" && (
              <span style={{ fontSize: "0.78rem", color: "#b45309", marginTop: "0.3rem", display: "block" }}>
                SMS delivery is not yet available. Please use the Email channel.
              </span>
            )}
          </label>

          {/* Delivery failure banner (sent=false from backend) */}
          {sendOtp.data && !sendOtp.data.sent && (
            <div
              style={{
                padding: "0.75rem 1rem",
                borderRadius: "0.5rem",
                background: "#fef2f2",
                border: "1px solid #fca5a5",
                color: "#b91c1c",
                fontSize: "0.84rem",
              }}
            >
              <strong>Could not send verification code.</strong>{" "}
              {sendOtp.data.error_message || "Email delivery failed. Please try again."}
            </div>
          )}

          {!otpSentInfo ? (
            <Button onClick={() => sendOtp.mutate()} disabled={sendOtp.isPending || channel === "phone"}>
              <Smartphone size={16} />
              {sendOtp.isPending ? "Sending code…" : "Send 6-digit verification code"}
            </Button>
          ) : (
            <div className="stack">
              <div
                style={{
                  padding: "0.75rem 1rem",
                  borderRadius: "0.5rem",
                  background: "rgba(124, 58, 237, 0.08)",
                  border: "1px solid rgba(124, 58, 237, 0.25)",
                  fontSize: "0.85rem",
                }}
              >
                Code sent to <strong>{otpSentInfo.destination}</strong> (expires in 10 minutes).
                {otpSentInfo.preview && (
                  <div style={{ marginTop: "0.35rem", fontFamily: "monospace", color: "#5b21b6" }}>
                    Prototype Dev OTP: <strong>{otpSentInfo.preview}</strong>
                  </div>
                )}
              </div>

              <label className="field">
                Enter 6-digit verification code
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                />
              </label>

              <div className="actions">
                <Button
                  onClick={() => verifyOtp.mutate()}
                  disabled={otpCode.length !== 6 || verifyOtp.isPending}
                >
                  {verifyOtp.isPending ? "Verifying…" : "Verify & Continue"}
                </Button>
                <Button variant="outline" onClick={() => sendOtp.mutate()} disabled={sendOtp.isPending}>
                  Resend code
                </Button>
              </div>
            </div>
          )}

          {sendOtp.error && <Failure error={sendOtp.error} />}
          {verifyOtp.error && <Failure error={verifyOtp.error} />}
        </div>
      )}

      {/* STEP 2: Privacy Notice & Explicit Biometric Consent */}
      {currentStep === 2 && (
        <div className="stack">
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
            <Lock size={22} style={{ color: "#7c3aed" }} />
            <h2>Step 2: Biometric Privacy Notice &amp; Explicit Consent</h2>
          </div>

          <div
            style={{
              padding: "1rem",
              borderRadius: "0.75rem",
              background: "var(--hover)",
              border: "1px solid var(--line)",
              fontSize: "0.86rem",
              lineHeight: 1.55,
              maxHeight: "260px",
              overflowY: "auto",
            }}
          >
            <p style={{ color: "var(--text)", fontWeight: 600, marginBottom: "0.5rem" }}>
              FacePay Biometric Processing Notice (v1.0)
            </p>
            <ul style={{ margin: 0, paddingLeft: "1.15rem", display: "grid", gap: "0.4rem" }}>
              <li>
                <strong>Purpose:</strong> Facial features are converted into a 512-dimensional ArcFace mathematical representation strictly for biometric checkout authentication and duplicate prevention.
              </li>
              <li>
                <strong>No Raw Image Storage:</strong> Live camera frames are evaluated in memory for quality and MiniFASNet anti-spoofing, then immediately discarded. Only AES-256-GCM encrypted embeddings are persisted.
              </li>
              <li>
                <strong>Supervised Verification:</strong> Remote mobile self-enrollments undergo automated liveness checks and supervised review before live merchant payment eligibility is granted.
              </li>
              <li>
                <strong>Retention &amp; Deletion:</strong> Biometric templates are retained for up to 365 days and can be permanently deleted at any time from <em>Digital Biometric ID</em>.
              </li>
            </ul>
          </div>

          <label className="check">
            <input
              type="checkbox"
              checked={privacyChecked}
              onChange={(e) => setPrivacyChecked(e.target.checked)}
            />
            I have read the FacePay Biometric Privacy Notice (v1.0) and explicitly consent to facial template extraction and encrypted storage.
          </label>

          <Button
            disabled={!privacyChecked || acceptConsent.isPending}
            onClick={() => acceptConsent.mutate()}
          >
            {acceptConsent.isPending ? "Recording consent…" : "Accept Privacy Notice & Continue"}
          </Button>
          {acceptConsent.error && <Failure error={acceptConsent.error} />}
        </div>
      )}

      {/* STEP 3: Identity Proofing */}
      {currentStep === 3 && (
        <div className="stack">
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
            <FileCheck2 size={22} style={{ color: "#7c3aed" }} />
            <h2>Step 3: Identity Proofing</h2>
          </div>
          <p>
            Confirm your legal name and provide only the last 4 characters of a government-issued ID reference for enrollment accountability. We never store full document numbers.
          </p>

          <label className="field">
            Full legal name
            <input
              type="text"
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              placeholder="As printed on your ID"
            />
          </label>

          <div className="grid-2">
            <label className="field">
              Identity document type
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as typeof docType)}
              >
                <option value="aadhaar_ref">Aadhaar Reference (Last 4)</option>
                <option value="pan_ref">PAN Reference (Last 4)</option>
                <option value="driving_license">Driving License (Last 4)</option>
                <option value="passport_ref">Passport (Last 4)</option>
              </select>
            </label>

            <label className="field">
              Last 4 characters only
              <input
                type="text"
                maxLength={4}
                placeholder="e.g. 4821"
                value={docLast4}
                onChange={(e) => setDocLast4(e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase())}
              />
            </label>
          </div>

          <div
            style={{
              padding: "0.75rem 1rem",
              borderRadius: "0.5rem",
              background: "#fffbeb",
              border: "1px solid #fde68a",
              color: "#92400e",
              fontSize: "0.82rem",
              display: "flex",
              alignItems: "flex-start",
              gap: "0.5rem",
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: "2px" }} />
            <span>
              Remote browser enrollments enter supervised review automatically after face capture before merchant checkout eligibility is activated.
            </span>
          </div>

          <label className="check">
            <input
              type="checkbox"
              checked={attestationChecked}
              onChange={(e) => setAttestationChecked(e.target.checked)}
            />
            I confirm this account belongs to me and I will present only my live face (no photographs or screens).
          </label>

          <Button
            disabled={!attestationChecked || docLast4.trim().length !== 4 || legalName.trim().length < 2 || submitProofing.isPending}
            onClick={() => submitProofing.mutate()}
          >
            <ShieldCheck size={16} />
            {submitProofing.isPending ? "Saving verification…" : "Complete Identity Proofing & Start Camera"}
          </Button>
          {submitProofing.error && <Failure error={submitProofing.error} />}
        </div>
      )}
    </div>
  );
}
