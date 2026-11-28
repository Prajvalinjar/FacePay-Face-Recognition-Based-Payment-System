"use client";
import React from "react";
import {
  Volume2,
  VolumeX,
  Play,
  X,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  UserCheck,
  ShieldAlert,
} from "lucide-react";
import { usePaymentAudio } from "@/context/payment-audio-context";
import { NameStyle } from "@/lib/audio/amount-to-words";

export function SoundboxSettingsModal() {
  const {
    settingsOpen,
    setSettingsOpen,
    soundEnabled,
    voiceEnabled,
    recognitionVoiceEnabled,
    nameStyle,
    volume,
    audioUnlocked,
    speechState,
    availableVoices,
    selectedVoiceUri,
    enableSound,
    disableSound,
    setVolume,
    setVoiceEnabled,
    setRecognitionVoiceEnabled,
    setNameStyle,
    setSelectedVoiceUri,
    playTestSound,
    playTestVoiceAnnouncement,
  } = usePaymentAudio();

  if (!settingsOpen) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        backgroundColor: "rgba(15, 23, 42, 0.65)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
      onClick={() => setSettingsOpen(false)}
    >
      <div
        style={{
          width: "520px",
          maxWidth: "100%",
          backgroundColor: "#ffffff",
          borderRadius: "16px",
          boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.25)",
          overflow: "hidden",
          border: "1px solid #e2e8f0",
          animation: "scaleIn 0.2s ease-out",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: "18px 24px",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            backgroundColor: "#0b1120",
            color: "#ffffff",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div
              style={{
                width: "36px",
                height: "36px",
                borderRadius: "10px",
                backgroundColor: "rgba(13, 148, 136, 0.2)",
                color: "#14b8a6",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Volume2 size={20} />
            </div>
            <div>
              <h3 style={{ fontSize: "16px", fontWeight: 700, margin: 0, color: "#ffffff" }}>
                Payment Soundbox Settings
              </h3>
              <p style={{ fontSize: "12px", color: "#94a3b8", margin: "2px 0 0" }}>
                Laptop built-in speaker chime &amp; customer name voice announcements
              </p>
            </div>
          </div>
          <button
            onClick={() => setSettingsOpen(false)}
            aria-label="Close settings"
            style={{
              background: "transparent",
              border: "none",
              color: "#94a3b8",
              cursor: "pointer",
              padding: "4px",
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div
          style={{
            padding: "24px",
            display: "flex",
            flexDirection: "column",
            gap: "18px",
            overflowY: "auto",
          }}
        >
          {/* Status Badge Callout */}
          <div
            style={{
              padding: "12px 16px",
              borderRadius: "10px",
              backgroundColor:
                speechState === "enabled"
                  ? "#f0fdf4"
                  : speechState === "needs_activation"
                    ? "#fefce8"
                    : speechState === "unavailable"
                      ? "#fef2f2"
                      : "#f8fafc",
              border: `1px solid ${
                speechState === "enabled"
                  ? "#bbf7d0"
                  : speechState === "needs_activation"
                    ? "#fef08a"
                    : speechState === "unavailable"
                      ? "#fecaca"
                      : "#e2e8f0"
              }`,
              display: "flex",
              alignItems: "center",
              gap: "12px",
            }}
          >
            {speechState === "enabled" ? (
              <CheckCircle2 size={20} style={{ color: "#16a34a", flexShrink: 0 }} />
            ) : speechState === "unavailable" ? (
              <ShieldAlert size={20} style={{ color: "#dc2626", flexShrink: 0 }} />
            ) : (
              <AlertCircle size={20} style={{ color: "#ca8a04", flexShrink: 0 }} />
            )}
            <div style={{ fontSize: "13px" }}>
              <span
                style={{
                  fontWeight: 700,
                  color:
                    speechState === "enabled"
                      ? "#166534"
                      : speechState === "unavailable"
                        ? "#991b1b"
                        : speechState === "needs_activation"
                          ? "#854d0e"
                          : "#475569",
                }}
              >
                {speechState === "enabled"
                  ? "Soundbox Active • Ready for Live Payments"
                  : speechState === "needs_activation"
                    ? "Click 'Enable Payment Sound' to unlock laptop speaker speech"
                    : speechState === "unavailable"
                      ? "Speech Synthesis Unavailable in browser (Chime still operates)"
                      : "Soundbox Disabled"}
              </span>
              <p style={{ margin: "3px 0 0", color: "#64748b", fontSize: "11px", lineHeight: 1.4 }}>
                Audio is synthesized programmatically through the laptop built-in speakers. No external speaker or soundbox hardware required.
              </p>
            </div>
          </div>

          {/* Toggle 1: Enable Payment Sound (Chime) */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "4px 0",
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: "14px", color: "#0f172a" }}>
                Payment Confirmation Chime
              </div>
              <div style={{ fontSize: "12px", color: "#64748b" }}>
                Play 3-tone ascending digital chime on confirmed payment
              </div>
            </div>
            <button
              onClick={() => {
                if (soundEnabled) {
                  disableSound();
                } else {
                  void enableSound();
                }
              }}
              aria-label="Toggle payment confirmation chime"
              style={{
                width: "48px",
                height: "26px",
                borderRadius: "13px",
                backgroundColor: soundEnabled ? "#0d9488" : "#cbd5e1",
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

          {/* Toggle 2: Voice Announcement */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "4px 0",
              borderTop: "1px solid #f1f5f9",
              paddingTop: "12px",
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: "14px", color: "#0f172a" }}>
                Voice Announcement (With Customer Name)
              </div>
              <div style={{ fontSize: "12px", color: "#64748b" }}>
                Speaks: &quot;Payment of [amount] completed successfully by [customer name].&quot;
              </div>
            </div>
            <button
              onClick={() => setVoiceEnabled(!voiceEnabled)}
              aria-label="Toggle voice announcement"
              style={{
                width: "48px",
                height: "26px",
                borderRadius: "13px",
                backgroundColor: voiceEnabled ? "#0d9488" : "#cbd5e1",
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

          {/* Toggle 3: Customer Recognition Announcement (Default OFF) */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "4px 0",
              borderTop: "1px solid #f1f5f9",
              paddingTop: "12px",
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: "14px", color: "#0f172a", display: "flex", alignItems: "center", gap: "6px" }}>
                <UserCheck size={16} style={{ color: "#0d9488" }} />
                <span>Recognition Announcement (Optional)</span>
              </div>
              <div style={{ fontSize: "12px", color: "#64748b" }}>
                Speaks: &quot;[Name] recognized. Please proceed with payment.&quot; (Does not indicate payment)
              </div>
            </div>
            <button
              onClick={() => setRecognitionVoiceEnabled(!recognitionVoiceEnabled)}
              aria-label="Toggle recognition announcement"
              style={{
                width: "48px",
                height: "26px",
                borderRadius: "13px",
                backgroundColor: recognitionVoiceEnabled ? "#0d9488" : "#cbd5e1",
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
                  left: recognitionVoiceEnabled ? "25px" : "3px",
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

          {/* Name Style Selector */}
          <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
              <label style={{ fontWeight: 600, fontSize: "13px", color: "#0f172a" }}>
                Customer Name Spoken Style
              </label>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px" }}>
              {(
                [
                  { id: "full", label: "Full Name", desc: "e.g. Rahul Sharma" },
                  { id: "first", label: "First Name Only", desc: "e.g. Rahul" },
                  { id: "none", label: "No Name", desc: "Amount only" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setNameStyle(opt.id as NameStyle)}
                  style={{
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: `1.5px solid ${nameStyle === opt.id ? "#0d9488" : "#e2e8f0"}`,
                    backgroundColor: nameStyle === opt.id ? "#f0fdfa" : "#ffffff",
                    color: nameStyle === opt.id ? "#0f766e" : "#334155",
                    cursor: "pointer",
                    textAlign: "center",
                    transition: "all 0.15s ease",
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: "12px" }}>{opt.label}</div>
                  <div style={{ fontSize: "10px", opacity: 0.75, marginTop: "2px" }}>{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Slider: Master Volume Control */}
          <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
              <label style={{ fontWeight: 600, fontSize: "13px", color: "#0f172a" }}>
                Master Soundbox Volume
              </label>
              <span style={{ fontSize: "13px", fontWeight: 700, color: "#0d9488" }}>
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
                accentColor: "#0d9488",
                cursor: "pointer",
              }}
            />
          </div>

          {/* Optional Voice Selector */}
          {availableVoices.length > 0 && (
            <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: "12px" }}>
              <label style={{ fontWeight: 600, fontSize: "13px", color: "#0f172a", display: "block", marginBottom: "6px" }}>
                Synthesizer Voice (Default: Indian English)
              </label>
              <select
                value={selectedVoiceUri || ""}
                onChange={(e) => setSelectedVoiceUri(e.target.value || undefined)}
                style={{
                  width: "100%",
                  padding: "8px 10px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  fontSize: "12px",
                  color: "#1e293b",
                  backgroundColor: "#ffffff",
                }}
              >
                <option value="">Auto-Detect (Indian English Preferred)</option>
                {availableVoices
                  .filter((v) => v.lang.toLowerCase().startsWith("en"))
                  .map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
              </select>
            </div>
          )}

          {/* Action Buttons: Test Chime & Test Voice Announcement */}
          <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: "16px", display: "flex", gap: "10px" }}>
            <button
              onClick={() => void playTestSound()}
              style={{
                flex: 1,
                padding: "10px 14px",
                backgroundColor: "#f0fdfa",
                color: "#0f766e",
                border: "1.5px solid #0d9488",
                borderRadius: "10px",
                fontWeight: 700,
                fontSize: "12px",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
              }}
            >
              <Volume2 size={15} />
              TEST CHIME
            </button>
            <button
              onClick={() => void playTestVoiceAnnouncement()}
              style={{
                flex: 1.4,
                padding: "10px 14px",
                backgroundColor: "#0d9488",
                color: "#ffffff",
                border: "none",
                borderRadius: "10px",
                fontWeight: 700,
                fontSize: "12px",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
                boxShadow: "0 4px 12px rgba(13, 148, 136, 0.25)",
              }}
            >
              <Play size={15} fill="#ffffff" />
              TEST VOICE ANNOUNCEMENT
            </button>
          </div>

          {/* Disclaimer / Browser Support Note */}
          <div
            style={{
              padding: "10px 12px",
              borderRadius: "8px",
              backgroundColor: "#f8fafc",
              border: "1px solid #e2e8f0",
              fontSize: "11px",
              color: "#64748b",
              lineHeight: 1.4,
            }}
          >
            <strong>Note on Browser Speech Limitations:</strong> The browser tab must remain open and active to synthesize audio. Audio will not play if the browser is closed, the tab is frozen/backgrounded, or the laptop is in sleep mode. Test sample announcements use fictional values and never create financial transactions.
          </div>
        </div>
      </div>
    </div>
  );
}
