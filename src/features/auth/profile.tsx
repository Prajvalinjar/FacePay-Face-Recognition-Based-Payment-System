"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Volume2, Play, CheckCircle2, AlertCircle, Laptop, Mic } from "lucide-react";
import type { Person } from "@/types";
import { api } from "@/lib/api/client";
import { profileSchema } from "@/lib/validation";
import { Field } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { PageTitle, Failure } from "@/components/ui/common";
import { usePaymentAudio } from "@/context/payment-audio-context";

export function Profile({ me }: { me: Person }) {
  const router = useRouter();
  const form = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: me.name, phone: me.phone },
  });
  const save = useMutation({
    mutationFn: api.profile,
    onSuccess: () => router.refresh(),
  });

  const {
    soundEnabled,
    voiceEnabled,
    volume,
    audioUnlocked,
    enableSound,
    disableSound,
    setVolume,
    setVoiceEnabled,
    playTestSound,
  } = usePaymentAudio();

  const isStore = me.role === "store";

  return (
    <>
      <PageTitle
        tag={isStore ? "Store Owner Settings" : "Account"}
        title={isStore ? "Store Settings & Soundbox" : "My profile"}
        subtitle={
          isStore
            ? "Manage merchant profile details and laptop payment soundbox confirmation preferences."
            : "Keep your contact information up to date."
        }
      />
      <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
        {/* Merchant Profile Form */}
        <form
          className="card form-card stack fintech-card"
          noValidate
          onSubmit={form.handleSubmit((v) => save.mutate(v))}
        >
          <h3 style={{ fontSize: "16px", fontWeight: 700, margin: "0 0 12px 0", color: "#0f172a" }}>
            Account Credentials
          </h3>
          <Field label="User ID" readOnly value={me.id} />
          <Field label="Email address" readOnly value={me.email} />
          <Field
            label="Full name"
            {...form.register("name")}
            error={form.formState.errors.name?.message}
          />
          <Field
            label="Phone number"
            type="tel"
            {...form.register("phone")}
            error={form.formState.errors.phone?.message}
          />
          {save.error && <Failure error={save.error} />}
          <Button disabled={save.isPending}>Save profile</Button>
          {save.isSuccess && <p role="status">Profile updated.</p>}
        </form>

        {/* Store Owner Payment Soundbox Settings Card */}
        {isStore && (
          <div className="card form-card fintech-card" style={{ padding: "24px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "16px" }}>
              <div
                style={{
                  width: "42px",
                  height: "42px",
                  borderRadius: "12px",
                  backgroundColor: "rgba(124, 58, 237, 0.12)",
                  color: "#7c3aed",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Volume2 size={24} />
              </div>
              <div>
                <h3 style={{ fontSize: "18px", fontWeight: 700, margin: 0, color: "#0f172a" }}>
                  FacePay Payment Soundbox
                </h3>
                <p style={{ fontSize: "13px", color: "#64748b", margin: "2px 0 0" }}>
                  Paytm-style instant audio confirmations played via your laptop's built-in speakers.
                </p>
              </div>
            </div>

            {/* Status Banner */}
            <div
              style={{
                padding: "14px 18px",
                borderRadius: "12px",
                backgroundColor: soundEnabled && audioUnlocked ? "#f0fdf4" : "#fefce8",
                border: `1px solid ${soundEnabled && audioUnlocked ? "#bbf7d0" : "#fef08a"}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: "20px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                {soundEnabled && audioUnlocked ? (
                  <CheckCircle2 size={20} style={{ color: "#16a34a" }} />
                ) : (
                  <AlertCircle size={20} style={{ color: "#ca8a04" }} />
                )}
                <div>
                  <div style={{ fontWeight: 700, fontSize: "13px", color: soundEnabled && audioUnlocked ? "#166534" : "#854d0e" }}>
                    {soundEnabled && audioUnlocked
                      ? "Soundbox Active • Automatic Sound Confirmation Ready"
                      : "Soundbox Requires One-Click Audio Unlock"}
                  </div>
                  <div style={{ fontSize: "12px", color: "#64748b" }}>
                    Laptop internal speakers will automatically chime when customer biometric payments clear.
                  </div>
                </div>
              </div>

              {!audioUnlocked && (
                <button
                  type="button"
                  onClick={() => void enableSound()}
                  style={{
                    padding: "8px 16px",
                    backgroundColor: "#7c3aed",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: "8px",
                    fontWeight: 700,
                    fontSize: "12px",
                    cursor: "pointer",
                    boxShadow: "0 2px 6px rgba(124, 58, 237, 0.3)",
                  }}
                >
                  Enable Sound
                </button>
              )}
            </div>

            {/* Controls Grid */}
            <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
              {/* Toggle 1: Automatic Sound */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingBottom: "14px",
                  borderBottom: "1px solid #f1f5f9",
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: "14px", color: "#0f172a" }}>
                    Automatic Payment Confirmation Sound
                  </div>
                  <div style={{ fontSize: "12px", color: "#64748b" }}>
                    Plays the pleasant 3-tone FacePay digital confirmation chime on verified payments.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (soundEnabled) disableSound();
                    else void enableSound();
                  }}
                  style={{
                    width: "48px",
                    height: "26px",
                    borderRadius: "13px",
                    backgroundColor: soundEnabled ? "#7c3aed" : "#cbd5e1",
                    border: "none",
                    cursor: "pointer",
                    position: "relative",
                    transition: "background-color 0.2s ease",
                  }}
                >
                  <span
                    style={{
                      position: "absolute",
                      top: "3px",
                      left: soundEnabled ? "25px" : "3px",
                      width: "20px",
                      height: "20px",
                      borderRadius: "50%",
                      backgroundColor: "#ffffff",
                      transition: "left 0.2s ease",
                      boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
                    }}
                  />
                </button>
              </div>

              {/* Volume Slider */}
              <div style={{ paddingBottom: "14px", borderBottom: "1px solid #f1f5f9" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
                  <label style={{ fontWeight: 600, fontSize: "14px", color: "#0f172a" }}>
                    Soundbox Volume
                  </label>
                  <span style={{ fontSize: "13px", fontWeight: 700, color: "#7c3aed" }}>
                    {Math.round(volume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="1.0"
                  step="0.05"
                  value={volume}
                  onChange={(e) => setVolume(parseFloat(e.target.value))}
                  style={{
                    width: "100%",
                    accentColor: "#7c3aed",
                    cursor: "pointer",
                  }}
                />
              </div>

              {/* Toggle 2: Voice Announcement */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingBottom: "14px",
                  borderBottom: "1px solid #f1f5f9",
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: "14px", color: "#0f172a" }}>
                    Voice Announcement (Paytm Style)
                  </div>
                  <div style={{ fontSize: "12px", color: "#64748b" }}>
                    Speaks "Payment received: [amount] rupees" following the confirmation chime.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setVoiceEnabled(!voiceEnabled)}
                  style={{
                    width: "48px",
                    height: "26px",
                    borderRadius: "13px",
                    backgroundColor: voiceEnabled ? "#7c3aed" : "#cbd5e1",
                    border: "none",
                    cursor: "pointer",
                    position: "relative",
                    transition: "background-color 0.2s ease",
                  }}
                >
                  <span
                    style={{
                      position: "absolute",
                      top: "3px",
                      left: voiceEnabled ? "25px" : "3px",
                      width: "20px",
                      height: "20px",
                      borderRadius: "50%",
                      backgroundColor: "#ffffff",
                      transition: "left 0.2s ease",
                      boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
                    }}
                  />
                </button>
              </div>

              {/* Action: Test Sound */}
              <div style={{ display: "flex", alignItems: "center", gap: "14px", paddingTop: "6px" }}>
                <button
                  type="button"
                  onClick={() => void playTestSound()}
                  style={{
                    padding: "11px 22px",
                    backgroundColor: "#7c3aed",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: "10px",
                    fontWeight: 700,
                    fontSize: "13px",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    boxShadow: "0 2px 8px rgba(124, 58, 237, 0.25)",
                  }}
                >
                  <Play size={15} fill="#ffffff" />
                  TEST PAYMENT SOUND (₹500.00)
                </button>
                <div style={{ fontSize: "12px", color: "#94a3b8" }}>
                  Outputs directly to your laptop built-in speakers. No transaction is created.
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

