"use client";
import React from "react";
import { Volume2, VolumeX, Sparkles } from "lucide-react";
import { usePaymentAudio } from "@/context/payment-audio-context";

export function SoundboxTopbarPill() {
  const { soundEnabled, audioUnlocked, speechState, volume, enableSound, setSettingsOpen } =
    usePaymentAudio();

  if (!soundEnabled || speechState === "needs_activation") {
    return (
      <button
        onClick={() => void enableSound()}
        title="Click once to unlock laptop built-in speaker audio and voice announcements"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "7px",
          height: "36px",
          padding: "0 14px",
          backgroundColor: "#0d9488",
          color: "#ffffff",
          border: "none",
          borderRadius: "8px",
          fontSize: "12px",
          fontWeight: 700,
          cursor: "pointer",
          letterSpacing: "0.02em",
          boxShadow: "0 2px 8px rgba(13, 148, 136, 0.35)",
          transition: "all 0.15s ease",
          boxSizing: "border-box",
          whiteSpace: "nowrap",
        }}
      >
        <Volume2 size={15} />
        <span>ENABLE PAYMENT SOUND</span>
      </button>
    );
  }

  return (
    <button
      onClick={() => setSettingsOpen(true)}
      title="FacePay Soundbox is active on laptop built-in speakers. Click to open sound settings."
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "7px",
        height: "36px",
        padding: "0 12px",
        backgroundColor: "#f0fdf4",
        border: "1px solid #bbf7d0",
        color: "#166534",
        borderRadius: "8px",
        fontSize: "12px",
        fontWeight: 700,
        cursor: "pointer",
        letterSpacing: "0.01em",
        transition: "all 0.15s ease",
        boxSizing: "border-box",
        whiteSpace: "nowrap",
      }}
    >
      <span
        style={{
          width: "7px",
          height: "7px",
          borderRadius: "50%",
          backgroundColor: "#16a34a",
          boxShadow: "0 0 6px #16a34a",
        }}
      />
      <Volume2 size={14} style={{ color: "#16a34a" }} />
      <span>SOUNDBOX ACTIVE</span>
      <span style={{ fontSize: "11px", opacity: 0.75, fontWeight: 500 }}>
        ({Math.round(volume * 100)}%)
      </span>
    </button>
  );
}
