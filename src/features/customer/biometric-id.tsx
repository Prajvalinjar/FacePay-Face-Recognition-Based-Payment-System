"use client";
import Link from "next/link";
import { ScanFace, ShieldCheck, Lock, Key, RefreshCw, CheckCircle2 } from "lucide-react";
import { PageTitle, Badge } from "@/components/ui/common";
import { Button } from "@/components/ui/button";
import type { Person } from "@/types";

export function BiometricIdFeature({ me }: { me: Person | null }) {
  const maskedId = "PP-BIO-2736-EC5F";

  return (
    <>
      <PageTitle
        tag="Customer security"
        title="Digital Biometric ID"
        subtitle="Manage your encrypted biometric identity credentials, vault status, and merchant payment authorization eligibility."
      />

      <div style={{ maxWidth: "680px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "1.5rem" }}>
        {/* Main Digital ID Card */}
        <div
          style={{
            background: "linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #4c1d95 100%)",
            borderRadius: "1.25rem",
            padding: "2rem",
            color: "#f8fafc",
            boxShadow: "0 10px 25px -5px rgba(76, 29, 149, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.15)",
            position: "relative",
            overflow: "hidden",
          }}
        >
          {/* Subtle watermark badge */}
          <div style={{ position: "absolute", right: "-15px", bottom: "-20px", opacity: 0.08 }}>
            <ScanFace size={180} />
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "1.5rem" }}>
            <div>
              <span style={{ fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.08em", color: "#c4b5fd" }}>
                PalmPay / FacePay ID Card
              </span>
              <h2 style={{ fontSize: "1.5rem", fontWeight: 800, margin: "0.25rem 0 0" }}>{me?.name || "Verified Citizen"}</h2>
              <span style={{ fontSize: "0.8rem", color: "#a78bfa" }}>{me?.email}</span>
            </div>
            <div style={{ padding: "0.4rem 0.85rem", background: "rgba(16, 185, 129, 0.2)", borderRadius: "9999px", color: "#34d399", fontSize: "0.75rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.35rem", border: "1px solid rgba(16, 185, 129, 0.4)" }}>
              <ShieldCheck size={14} />
              <span>ACTIVE</span>
            </div>
          </div>

          <div style={{ marginBottom: "1.5rem" }}>
            <span style={{ fontSize: "0.75rem", color: "#c4b5fd" }}>MASKED BIOMETRIC IDENTITY</span>
            <div style={{ fontSize: "1.6rem", fontWeight: 700, fontFamily: "monospace", letterSpacing: "0.1em", marginTop: "0.25rem", color: "#f8fafc" }}>
              {maskedId}
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "1rem", paddingTop: "1.25rem", borderTop: "1px solid rgba(255, 255, 255, 0.15)", fontSize: "0.8rem" }}>
            <div>
              <div style={{ color: "#c4b5fd", fontSize: "0.7rem" }}>Modality</div>
              <div style={{ fontWeight: 600 }}>ArcFace 512-d</div>
            </div>
            <div>
              <div style={{ color: "#c4b5fd", fontSize: "0.7rem" }}>Vault Encryption</div>
              <div style={{ fontWeight: 600 }}>AES-256-GCM</div>
            </div>
            <div>
              <div style={{ color: "#c4b5fd", fontSize: "0.7rem" }}>Verification</div>
              <div style={{ fontWeight: 600, color: "#34d399" }}>Eligible</div>
            </div>
          </div>
        </div>

        {/* Security & Vault Details Card */}
        <div className="card" style={{ padding: "1.5rem", borderRadius: "1rem" }}>
          <h3 style={{ fontSize: "1.05rem", fontWeight: 700, marginBottom: "0.75rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Lock size={18} style={{ color: "#7c3aed" }} />
            <span>Biometric Data Protection Principles</span>
          </h3>
          <p style={{ fontSize: "0.85rem", color: "var(--muted)", lineHeight: 1.6, margin: "0 0 1rem" }}>
            Your biometric identity is stored in an encrypted vault. Under no circumstances are raw images or unencrypted embeddings transmitted or exposed over APIs. Biometric authentication decisions are verified server-side with calibrated similarity thresholds and presentation-attack detection.
          </p>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "1rem", borderTop: "1px solid var(--line)" }}>
            <div style={{ fontSize: "0.85rem" }}>
              <strong>Need to update your facial registration?</strong>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Capture a fresh biometric sample to re-calibrate your identity.</div>
            </div>
            <Link
              href="/user/enroll"
              className="btn sm"
              style={{
                padding: "0.5rem 1rem",
                background: "#7c3aed",
                color: "#fff",
                borderRadius: "0.5rem",
                fontWeight: 600,
                fontSize: "0.85rem",
                display: "inline-flex",
                alignItems: "center",
                gap: "0.4rem",
              }}
            >
              <RefreshCw size={14} />
              <span>Re-enroll Face</span>
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}
