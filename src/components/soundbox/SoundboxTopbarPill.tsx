"use client";
import React from "react";
import { SlidersHorizontal, Volume2, VolumeX } from "lucide-react";
import { usePaymentAudio } from "@/context/payment-audio-context";

export function SoundboxTopbarPill() {
  const {
    soundEnabled,
    needsActivation,
    volume,
    toggleSound,
    setSettingsOpen,
  } = usePaymentAudio();

  if (!soundEnabled) {
    return (
      <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
        <button
          type="button"
          onClick={() => void toggleSound()}
          aria-label="Turn payment sound on"
          aria-pressed={false}
          title="Payment sound is muted. Click to enable confirmation chime & announcements."
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            height: "36px",
            padding: "0 12px",
            backgroundColor: "#f8fafc",
            border: "1px solid #cbd5e1",
            color: "#475569",
            borderRadius: "8px",
            fontSize: "12px",
            fontWeight: 700,
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          <VolumeX size={15} />
          <span>Sound Off</span>
        </button>
      </div>
    );
  }

  if (needsActivation) {
    return (
      <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
        <button
          type="button"
          onClick={() => void toggleSound()}
          aria-label="Enable Sound"
          aria-pressed={false}
          title="Browser interaction required to unlock speaker audio for payment confirmations."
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
            letterSpacing: "0.01em",
            boxShadow: "0 2px 8px rgba(13, 148, 136, 0.3)",
            whiteSpace: "nowrap",
          }}
        >
          <Volume2 size={15} />
          <span>Enable Sound</span>
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
      <button
        type="button"
        onClick={() => void toggleSound()}
        aria-label="Mute payment sound"
        aria-pressed={true}
        title="Payment sound enabled. Click to mute."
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
          whiteSpace: "nowrap",
        }}
      >
        <span
          style={{
            width: "7px",
            height: "7px",
            borderRadius: "50%",
            backgroundColor: "#16a34a",
            display: "inline-block",
          }}
        />
        <Volume2 size={14} style={{ color: "#16a34a" }} />
        <span>Sound On ({Math.round(volume * 100)}%)</span>
      </button>
      <button
        type="button"
        onClick={() => setSettingsOpen(true)}
        aria-label="Soundbox settings"
        title="Open payment sound settings"
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: "36px",
          height: "36px",
          backgroundColor: "#f0fdf4",
          border: "1px solid #bbf7d0",
          color: "#166534",
          borderRadius: "8px",
          cursor: "pointer",
        }}
      >
        <SlidersHorizontal size={14} />
      </button>
    </div>
  );
}
