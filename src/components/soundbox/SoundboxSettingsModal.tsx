"use client";
import React from "react";
import {
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  Play,
  X,
  CheckCircle2,
  Laptop,
  ShieldCheck,
  AlertCircle,
} from "lucide-react";
import { usePaymentAudio } from "@/context/payment-audio-context";

export function SoundboxSettingsModal() {
  const {
    settingsOpen,
    setSettingsOpen,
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
          width: "480px",
          maxWidth: "100%",
          backgroundColor: "#ffffff",
          borderRadius: "16px",
          boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.25)",
          overflow: "hidden",
          border: "1px solid #e2e8f0",
          animation: "scaleIn 0.2s ease-out",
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
                backgroundColor: "rgba(124, 58, 237, 0.2)",
                color: "#a78bfa",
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
                Laptop built-in speaker payment notifications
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

        {/* Content */}
        <div style={{ padding: "24px", display: "flex", flexDirection: "column", gap: "20px" }}>
          {/* Status Badge Callout */}
          <div
            style={{
              padding: "12px 16px",
              borderRadius: "10px",
              backgroundColor: soundEnabled && audioUnlocked ? "#f0fdf4" : "#fefce8",
              border: `1px solid ${soundEnabled && audioUnlocked ? "#bbf7d0" : "#fef08a"}`,
              display: "flex",
              alignItems: "center",
              gap: "10px",
            }}
          >
            {soundEnabled && audioUnlocked ? (
              <CheckCircle2 size={18} style={{ color: "#16a34a", flexShrink: 0 }} />
            ) : (
              <AlertCircle size={18} style={{ color: "#ca8a04", flexShrink: 0 }} />
            )}
            <div style={{ fontSize: "13px" }}>
              <span style={{ fontWeight: 700, color: soundEnabled && audioUnlocked ? "#166534" : "#854d0e" }}>
                {soundEnabled && audioUnlocked
                  ? "Soundbox Active • Ready for Live Payments"
                  : soundEnabled && !audioUnlocked
                    ? "Click 'Enable Payment Sound' below to unlock laptop audio"
                    : "Payment Sound is Disabled"}
              </span>
              <p style={{ margin: "2px 0 0", color: "#64748b", fontSize: "11px" }}>
                Audio is played programmatically through the laptop built-in speakers. No external hardware needed.
              </p>
            </div>
          </div>

          {/* Toggle 1: Enable Payment Sound */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "8px 0",
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: "14px", color: "#0f172a" }}>
                Automatic Payment Sound
              </div>
              <div style={{ fontSize: "12px", color: "#64748b" }}>
                Play FacePay digital chime on successful checkout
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

          {/* Slider: Volume Control */}
          <div>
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
              padding: "8px 0",
              borderTop: "1px solid #f1f5f9",
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: "14px", color: "#0f172a" }}>
                Voice Announcement (Paytm Style)
              </div>
              <div style={{ fontSize: "12px", color: "#64748b" }}>
                Speaks "Payment received: [amount] rupees" after chime
              </div>
            </div>
            <button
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

          {/* Test Soundbox Button */}
          <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: "16px" }}>
            <button
              onClick={() => void playTestSound()}
              style={{
                width: "100%",
                padding: "12px 18px",
                backgroundColor: "#7c3aed",
                color: "#ffffff",
                border: "none",
                borderRadius: "10px",
                fontWeight: 700,
                fontSize: "14px",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                boxShadow: "0 4px 12px rgba(124, 58, 237, 0.25)",
              }}
            >
              <Play size={16} fill="#ffffff" />
              TEST PAYMENT SOUND (₹500.00)
            </button>
            <p style={{ margin: "8px 0 0", textAlign: "center", fontSize: "11px", color: "#94a3b8" }}>
              Plays through laptop built-in speakers. Does not create a real payment.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
