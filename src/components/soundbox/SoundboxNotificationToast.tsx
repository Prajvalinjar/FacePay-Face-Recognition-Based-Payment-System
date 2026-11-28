"use client";
import React from "react";
import { CheckCircle2, X, Printer, Volume2 } from "lucide-react";
import { usePaymentAudio } from "@/context/payment-audio-context";

export function SoundboxNotificationToast() {
  const { activeNotification, dismissNotification } = usePaymentAudio();

  if (!activeNotification) return null;

  const {
    amountRupees,
    receiptNumber,
    transactionId,
    orderId,
    customerName,
    storeName,
    timestamp,
  } = activeNotification;

  const formattedTime = new Date(timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  const formattedAmount = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amountRupees);

  return (
    <div
      role="status"
      aria-live="polite"
      className="soundbox-toast"
      style={{
        position: "fixed",
        top: "84px",
        right: "24px",
        zIndex: 9999,
        width: "420px",
        maxWidth: "calc(100vw - 32px)",
        background: "linear-gradient(145deg, #0b1120, #0f172a)",
        color: "#ffffff",
        borderRadius: "16px",
        border: "1px solid rgba(13, 148, 136, 0.45)",
        boxShadow: "0 20px 40px -10px rgba(0, 0, 0, 0.5), 0 0 25px rgba(13, 148, 136, 0.25)",
        overflow: "hidden",
      }}
    >
      {/* Soundbox Header Banner */}
      <div
        style={{
          background: "linear-gradient(90deg, #0f766e, #0d9488)",
          padding: "10px 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: "12px",
          fontWeight: 700,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Volume2 size={16} />
          <span>PAYMENT SUCCESSFUL</span>
        </div>
        <button
          onClick={dismissNotification}
          aria-label="Close notification"
          style={{
            background: "transparent",
            border: "none",
            color: "#ffffff",
            cursor: "pointer",
            padding: "2px",
            display: "flex",
            alignItems: "center",
            opacity: 0.85,
          }}
        >
          <X size={16} />
        </button>
      </div>

      {/* Main Content */}
      <div style={{ padding: "20px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "16px" }}>
          <div
            style={{
              width: "48px",
              height: "48px",
              borderRadius: "50%",
              background: "rgba(13, 148, 136, 0.15)",
              border: "1.5px solid #0d9488",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#14b8a6",
              flexShrink: 0,
            }}
          >
            <CheckCircle2 size={28} />
          </div>
          <div>
            <div style={{ fontSize: "11px", fontWeight: 600, color: "#94a3b8", textTransform: "uppercase" }}>
              Amount Received
            </div>
            <div
              style={{
                fontSize: "28px",
                fontWeight: 800,
                color: "#14b8a6",
                letterSpacing: "-0.02em",
                lineHeight: 1.1,
              }}
            >
              ₹{formattedAmount}
            </div>
          </div>
        </div>

        {/* Transaction Metadata Grid */}
        <div
          style={{
            background: "rgba(15, 23, 42, 0.6)",
            borderRadius: "10px",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            padding: "12px",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
            fontSize: "12px",
            marginBottom: "16px",
          }}
        >
          {customerName && (
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "#94a3b8" }}>Customer Name:</span>
              <span style={{ fontWeight: 700, color: "#f8fafc" }}>{customerName}</span>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "#94a3b8" }}>Receipt Number:</span>
            <span style={{ fontWeight: 600, fontFamily: "monospace", color: "#e2e8f0" }}>{receiptNumber}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "#94a3b8" }}>Transaction ID:</span>
            <span style={{ fontWeight: 600, fontFamily: "monospace", color: "#cbd5e1" }}>{transactionId}</span>
          </div>
          {orderId && orderId !== transactionId && (
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "#94a3b8" }}>Order ID:</span>
              <span style={{ fontWeight: 600, fontFamily: "monospace", color: "#cbd5e1" }}>{orderId}</span>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "#94a3b8" }}>Store:</span>
            <span style={{ fontWeight: 600, color: "#cbd5e1" }}>{storeName}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "#94a3b8" }}>Time:</span>
            <span style={{ color: "#94a3b8" }}>{formattedTime}</span>
          </div>
        </div>

        {/* Action Buttons */}
        <div style={{ display: "flex", gap: "10px" }}>
          <button
            onClick={() => window.print()}
            style={{
              flex: 1,
              padding: "9px 14px",
              background: "rgba(255, 255, 255, 0.08)",
              border: "1px solid rgba(255, 255, 255, 0.15)",
              color: "#f8fafc",
              borderRadius: "8px",
              fontSize: "12px",
              fontWeight: 600,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "6px",
              cursor: "pointer",
            }}
          >
            <Printer size={14} />
            Print Receipt
          </button>
          <button
            onClick={dismissNotification}
            style={{
              flex: 1,
              padding: "9px 14px",
              background: "#0d9488",
              border: "none",
              color: "#ffffff",
              borderRadius: "8px",
              fontSize: "12px",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
