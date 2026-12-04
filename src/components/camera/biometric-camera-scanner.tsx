"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  Camera,
  ScanFace,
  VideoOff,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  ShieldAlert,
  LoaderCircle,
} from "lucide-react";
import { useBiometricCamera, type FrameQuality } from "./use-biometric-camera";
import type { Capture } from "@/types";

interface BiometricCameraScannerProps {
  isActive: boolean;
  isScanning: boolean;
  liveHint?: string | null;
  challengeAction?: string | null;
  challengeInstruction?: string | null;
  challengeNonce?: string | null;
  onCaptureFrame: (capture: Capture, frames?: string[]) => void;
  onCancelScan?: () => void;
}

const DEFAULT_CHALLENGE_INSTRUCTIONS: Record<string, string> = {
  BLINK_TWICE: "Look at the camera and blink twice naturally",
  TURN_LEFT: "Turn your head left, then look back at the camera",
  TURN_RIGHT: "Turn your head right, then look back at the camera",
};

export function BiometricCameraScanner({
  isActive,
  isScanning,
  liveHint,
  challengeAction,
  challengeInstruction,
  challengeNonce,
  onCaptureFrame,
  onCancelScan,
}: BiometricCameraScannerProps) {
  const [frameQuality, setFrameQuality] = useState<FrameQuality | null>(null);
  const [facePresence, setFacePresence] = useState<{ detected: boolean; centered: boolean } | null>(null);
  const [flashActive, setFlashActive] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [challengeCapturedCount, setChallengeCapturedCount] = useState(0);
  const [pipelineState, setPipelineState] = useState<
    "waiting" | "detecting" | "quality_check" | "stable" | "verifying"
  >("waiting");

  const lastCaptureTimeRef = useRef(0);
  const inFlightRef = useRef(isScanning);
  const consecutiveStableRef = useRef(0);
  const burstFramesRef = useRef<string[]>([]);
  const challengeFramesRef = useRef<string[]>([]);
  const lastBurstTickRef = useRef(0);
  const isAnalyzingRef = useRef(false);

  const isBlinkChallenge = challengeAction === "BLINK_TWICE";
  const targetChallengeFrames = challengeAction ? (isBlinkChallenge ? 13 : 8) : 3;
  const activePromptText = challengeAction
    ? challengeInstruction || DEFAULT_CHALLENGE_INSTRUCTIONS[challengeAction] || "Perform the liveness check naturally"
    : null;

  useEffect(() => {
    inFlightRef.current = isScanning;
    if (isScanning) {
      setPipelineState("verifying");
    }
  }, [isScanning]);

  // Reset buffered challenge frames whenever a fresh server challenge or new scan starts
  useEffect(() => {
    consecutiveStableRef.current = 0;
    burstFramesRef.current = [];
    challengeFramesRef.current = [];
    lastBurstTickRef.current = 0;
    setChallengeCapturedCount(0);
    if (!inFlightRef.current) {
      setPipelineState("waiting");
    }
  }, [challengeNonce, challengeAction, isActive]);

  const {
    videoRef,
    status,
    errorMessage,
    devices,
    selectedDeviceId,
    startCamera,
    stopCamera,
    switchDevice,
    captureCurrentFrame,
    analyzeVideoFrame,
  } = useBiometricCamera({
    idealWidth: 640,
    idealHeight: 480,
    facingMode: "user",
    onFrameQuality: (q) => setFrameQuality(q),
  });

  const togglePause = useCallback(() => {
    if (!videoRef.current) return;
    if (isPaused) {
      void videoRef.current.play();
      setIsPaused(false);
    } else {
      videoRef.current.pause();
      setIsPaused(true);
    }
  }, [isPaused, videoRef]);

  // Automatically start camera when scanner is active
  useEffect(() => {
    if (isActive && status === "idle") {
      void startCamera();
    } else if (!isActive && (status === "streaming" || status === "ready" || status === "requesting")) {
      stopCamera();
      setIsPaused(false);
      consecutiveStableRef.current = 0;
      burstFramesRef.current = [];
      setPipelineState("waiting");
    }
  }, [isActive, startCamera, status, stopCamera]);

  // Real-time detection loop with server-challenge timed capture or standard stability gating
  useEffect(() => {
    if (!isActive || status !== "streaming" || isPaused) return;

    let isDisposed = false;
    let rVFC_id: number | null = null;
    let rAF_id: number | null = null;
    let timer_id: ReturnType<typeof setTimeout> | null = null;
    let lastAnalysisTime = 0;
    const analysisStepMs = challengeAction ? (isBlinkChallenge ? 135 : 160) : 160;

    const resetChallengeBuffers = () => {
      consecutiveStableRef.current = 0;
      burstFramesRef.current = [];
      challengeFramesRef.current = [];
      lastBurstTickRef.current = 0;
      setChallengeCapturedCount(0);
    };

    const emitCapturePayload = (primaryImage: string, frames?: string[]) => {
      resetChallengeBuffers();
      lastCaptureTimeRef.current = Date.now();
      setFlashActive(true);
      setTimeout(() => setFlashActive(false), 120);

      onCaptureFrame(
        {
          source: "browser-rgb",
          image: primaryImage,
          sampleId: crypto.randomUUID(),
          client_channel:
            typeof window !== "undefined" && window.innerWidth < 768
              ? "mobile_browser"
              : "desktop_browser",
        },
        frames && frames.length >= 2 ? frames : undefined,
      );
    };

    const processFrame = () => {
      if (isDisposed) return;

      const now = performance.now();
      const elapsed = now - lastAnalysisTime;

      if (elapsed >= analysisStepMs) {
        lastAnalysisTime = now;

        if (!inFlightRef.current && !isAnalyzingRef.current) {
          isAnalyzingRef.current = true;
          const analysis = analyzeVideoFrame();
          isAnalyzingRef.current = false;

          if (analysis) {
            const { presence, quality } = analysis;
            setFrameQuality(quality);
            setFacePresence({ detected: presence.detected, centered: presence.centered });

            if (challengeAction) {
              const inActiveSequence = challengeFramesRef.current.length > 0;
              if (!presence.detected) {
                resetChallengeBuffers();
                setPipelineState("waiting");
              } else if (!inActiveSequence && !presence.centered) {
                resetChallengeBuffers();
                setPipelineState("detecting");
              } else if (!inActiveSequence && !quality.isAcceptable) {
                resetChallengeBuffers();
                setPipelineState("quality_check");
              } else {
                consecutiveStableRef.current += 1;
                setPipelineState("stable");

                // Require >=2 post-challenge centered frames (~300ms) before starting action sequence
                const captureElapsed = Date.now() - lastCaptureTimeRef.current;
                if (consecutiveStableRef.current >= 2 && captureElapsed >= 600) {
                  const burstStepMs = isBlinkChallenge ? 140 : 175;
                  if (now - lastBurstTickRef.current >= burstStepMs) {
                    lastBurstTickRef.current = now;
                    const { imageDataUrl } = captureCurrentFrame({
                      maxWidth: 480,
                      quality: 0.86,
                      skipQualityEval: true,
                    });
                    if (imageDataUrl) {
                      const prev = challengeFramesRef.current;
                      if (prev.length === 0 || prev[prev.length - 1] !== imageDataUrl) {
                        const updated = [...prev, imageDataUrl];
                        challengeFramesRef.current = updated;
                        setChallengeCapturedCount(updated.length);

                        if (updated.length >= targetChallengeFrames) {
                          const { imageDataUrl: heroImage } = captureCurrentFrame();
                          emitCapturePayload(heroImage || updated[updated.length - 1], updated);
                        }
                      }
                    }
                  }
                }
              }
            } else {
              if (!presence.detected) {
                consecutiveStableRef.current = 0;
                burstFramesRef.current = [];
                setPipelineState("waiting");
              } else if (!presence.centered) {
                consecutiveStableRef.current = 0;
                burstFramesRef.current = [];
                setPipelineState("detecting");
              } else if (!quality.isAcceptable) {
                consecutiveStableRef.current = 0;
                burstFramesRef.current = [];
                setPipelineState("quality_check");
              } else {
                // Face detected, centered, acceptable quality
                consecutiveStableRef.current += 1;
                setPipelineState("stable");

                const captureElapsed = Date.now() - lastCaptureTimeRef.current;
                const { imageDataUrl } = captureCurrentFrame();
                if (imageDataUrl) {
                  const prev = burstFramesRef.current;
                  if (prev.length === 0 || prev[prev.length - 1] !== imageDataUrl) {
                    burstFramesRef.current = [...prev.slice(-2), imageDataUrl];
                  }
                }

                // Gated trigger: require at least 3 consecutive stable frames (~450ms)
                if (consecutiveStableRef.current >= 3 && captureElapsed >= 500 && imageDataUrl) {
                  const burst = burstFramesRef.current.slice(-3);
                  emitCapturePayload(imageDataUrl, burst);
                }
              }
            }
          }
        }
      }

      // Schedule next frame check using requestVideoFrameCallback if available, else rAF
      const videoEl = videoRef.current;
      if (videoEl && "requestVideoFrameCallback" in videoEl) {
        rVFC_id = (videoEl as unknown as { requestVideoFrameCallback: (cb: () => void) => number }).requestVideoFrameCallback(processFrame);
      } else {
        rAF_id = requestAnimationFrame(processFrame);
      }
    };

    // Kick off loop
    const videoEl = videoRef.current;
    if (videoEl && "requestVideoFrameCallback" in videoEl) {
      rVFC_id = (videoEl as unknown as { requestVideoFrameCallback: (cb: () => void) => number }).requestVideoFrameCallback(processFrame);
    } else {
      rAF_id = requestAnimationFrame(processFrame);
    }

    return () => {
      isDisposed = true;
      if (rVFC_id !== null && videoEl && "cancelVideoFrameCallback" in videoEl) {
        (videoEl as unknown as { cancelVideoFrameCallback: (id: number) => void }).cancelVideoFrameCallback(rVFC_id);
      }
      if (rAF_id !== null) {
        cancelAnimationFrame(rAF_id);
      }
      if (timer_id !== null) {
        clearTimeout(timer_id);
      }
    };
  }, [
    isActive,
    status,
    isPaused,
    challengeAction,
    isBlinkChallenge,
    targetChallengeFrames,
    analyzeVideoFrame,
    captureCurrentFrame,
    onCaptureFrame,
    videoRef,
  ]);

  // Dynamic guidance text determination
  const guidanceText =
    liveHint ||
    (status === "streaming"
      ? isScanning
        ? "Verifying active liveness & customer identity…"
        : challengeAction && challengeCapturedCount > 0
          ? `${activePromptText} (${challengeCapturedCount}/${targetChallengeFrames})`
          : activePromptText && pipelineState === "stable"
            ? activePromptText
            : pipelineState === "waiting"
              ? "Position your face inside the biometric oval guide"
              : pipelineState === "detecting"
                ? "Move your face toward the center of the guide"
                : pipelineState === "quality_check"
                  ? frameQuality?.guidance || "Hold steady in even lighting"
                  : "Face aligned — hold steady for verification"
      : status === "requesting"
        ? "Initializing front webcam…"
        : status === "error"
          ? errorMessage || "Camera initialization failed"
          : "Camera preview standby");

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        width: "100%",
      }}
    >
      {/* Top Device Switcher Strip */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "8px",
          padding: "6px 10px",
          background: "#F0FAF8",
          border: "1px solid #B7E4DC",
          borderRadius: "8px",
          fontSize: "0.78rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
          <Camera size={14} style={{ color: "#0D9488", flexShrink: 0 }} />
          <span style={{ fontWeight: 700, color: "#111827", whiteSpace: "nowrap" }}>
            Webcam Feed:
          </span>
          <select
            value={selectedDeviceId}
            onChange={(e) => void switchDevice(e.target.value)}
            disabled={devices.length <= 1 || status === "requesting"}
            style={{
              padding: "2px 8px",
              borderRadius: "6px",
              border: "1px solid #B7E4DC",
              background: "#FFFFFF",
              color: "#111827",
              fontSize: "0.76rem",
              fontWeight: 600,
              outline: "none",
              cursor: devices.length > 1 ? "pointer" : "default",
              maxWidth: "200px",
              textOverflow: "ellipsis",
            }}
          >
            {devices.length === 0 ? (
              <option value="">Default Front Camera</option>
            ) : (
              devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))
            )}
          </select>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          {status === "streaming" && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                fontSize: "0.72rem",
                fontWeight: 700,
                color: "#0F766E",
                background: "#E6F7F4",
                padding: "2px 8px",
                borderRadius: "9999px",
                border: "1px solid #B7E4DC",
              }}
            >
              <span
                style={{
                  width: "6px",
                  height: "6px",
                  borderRadius: "50%",
                  background: "#0D9488",
                  boxShadow: "0 0 6px #0D9488",
                }}
              />
              Live 720p
            </span>
          )}

          {status === "error" && (
            <button
              type="button"
              onClick={() => void startCamera()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                padding: "3px 8px",
                borderRadius: "6px",
                background: "#0D9488",
                color: "#FFFFFF",
                fontSize: "0.74rem",
                fontWeight: 700,
                border: "none",
                cursor: "pointer",
              }}
            >
              <RefreshCw size={11} />
              Retry
            </button>
          )}
        </div>
      </div>

      {/* Main Viewport Container */}
      <div
        style={{
          position: "relative",
          width: "100%",
          height: "280px",
          background: "#0B1120",
          borderRadius: "12px",
          overflow: "hidden",
          border: "1px solid rgba(255, 255, 255, 0.12)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          boxShadow: "inset 0 2px 8px rgba(0, 0, 0, 0.5)",
        }}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            transform: "scaleX(-1)",
            filter: flashActive ? "brightness(1.5)" : undefined,
            transition: "filter 0.1s ease",
            display: status === "streaming" ? "block" : "none",
          }}
          aria-label="Live customer face video feed"
        />

        {/* Loading / Standby State */}
        {status !== "streaming" && (
          <div
            style={{
              textAlign: "center",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "8px",
              padding: "16px",
              color: "#94A3B8",
            }}
          >
            {status === "requesting" ? (
              <>
                <LoaderCircle className="spin" size={32} style={{ color: "#0D9488" }} />
                <span style={{ fontSize: "0.85rem", fontWeight: 600, color: "#E2E8F0" }}>
                  Opening camera device…
                </span>
                <span style={{ fontSize: "0.75rem", color: "#94A3B8" }}>
                  Allow camera permissions in your browser if prompted.
                </span>
              </>
            ) : status === "error" ? (
              <>
                <AlertCircle size={32} style={{ color: "#EF4444" }} />
                <span style={{ fontSize: "0.86rem", fontWeight: 700, color: "#FECACA" }}>
                  Camera Unavailable
                </span>
                <p
                  style={{
                    fontSize: "0.76rem",
                    color: "#FCA5A5",
                    margin: 0,
                    maxWidth: "300px",
                    lineHeight: 1.4,
                  }}
                >
                  {errorMessage || "Could not start camera feed."}
                </p>
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  style={{
                    marginTop: "6px",
                    padding: "6px 14px",
                    borderRadius: "8px",
                    background: "#0D9488",
                    color: "#FFFFFF",
                    fontSize: "0.8rem",
                    fontWeight: 700,
                    border: "none",
                    cursor: "pointer",
                  }}
                >
                  Retry Camera
                </button>
              </>
            ) : (
              <>
                <ScanFace size={40} style={{ color: "#0D9488", opacity: 0.8 }} />
                <span style={{ fontSize: "0.85rem", fontWeight: 600, color: "#E2E8F0" }}>
                  Camera Standby
                </span>
              </>
            )}
          </div>
        )}

        {/* Biometric Guide Reticle (Active when streaming) */}
        {status === "streaming" && (
          <>
            {/* Corner Alignment Brackets */}
            <div
              style={{
                position: "absolute",
                top: "14px",
                left: "14px",
                width: "20px",
                height: "20px",
                borderTop: "3px solid #0D9488",
                borderLeft: "3px solid #0D9488",
                borderTopLeftRadius: "6px",
              }}
            />
            <div
              style={{
                position: "absolute",
                top: "14px",
                right: "14px",
                width: "20px",
                height: "20px",
                borderTop: "3px solid #0D9488",
                borderRight: "3px solid #0D9488",
                borderTopRightRadius: "6px",
              }}
            />
            <div
              style={{
                position: "absolute",
                bottom: "14px",
                left: "14px",
                width: "20px",
                height: "20px",
                borderBottom: "3px solid #0D9488",
                borderLeft: "3px solid #0D9488",
                borderBottomLeftRadius: "6px",
              }}
            />
            <div
              style={{
                position: "absolute",
                bottom: "14px",
                right: "14px",
                width: "20px",
                height: "20px",
                borderBottom: "3px solid #0D9488",
                borderRight: "3px solid #0D9488",
                borderBottomRightRadius: "6px",
              }}
            />

            {/* Active-Liveness Challenge Banner inside live camera HUD */}
            {activePromptText && (
              <div
                data-testid="active-liveness-prompt"
                style={{
                  position: "absolute",
                  top: "10px",
                  left: "50%",
                  transform: "translateX(-50%)",
                  background: "rgba(15, 118, 110, 0.92)",
                  backdropFilter: "blur(4px)",
                  color: "#FFFFFF",
                  fontSize: "0.75rem",
                  fontWeight: 800,
                  padding: "5px 12px",
                  borderRadius: "9999px",
                  border: "1px solid rgba(94, 234, 212, 0.55)",
                  boxShadow: "0 2px 10px rgba(0, 0, 0, 0.35)",
                  maxWidth: "90%",
                  textAlign: "center",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  zIndex: 10,
                }}
              >
                {activePromptText}
              </div>
            )}

            {/* Central Biometric Oval Guide */}
            <div
              style={{
                position: "absolute",
                width: "160px",
                height: "210px",
                borderRadius: "50%",
                border: isScanning
                  ? "2px solid #0D9488"
                  : pipelineState === "stable"
                    ? "2px solid #10B981"
                    : pipelineState === "detecting" || pipelineState === "quality_check"
                      ? "2px dashed #0D9488"
                      : "2px dashed rgba(255, 255, 255, 0.4)",
                boxShadow: isScanning
                  ? "0 0 15px rgba(13, 148, 136, 0.5), inset 0 0 15px rgba(13, 148, 136, 0.2)"
                  : pipelineState === "stable"
                    ? "0 0 10px rgba(16, 185, 129, 0.4)"
                    : "none",
                pointerEvents: "none",
                transition: "all 0.2s ease",
              }}
            >
              {/* Laser Scanning Line when scanning */}
              {isScanning && (
                <div
                  style={{
                    position: "absolute",
                    top: "0",
                    left: "5%",
                    width: "90%",
                    height: "2px",
                    background: "linear-gradient(90deg, transparent, #0D9488, #5EEAD4, transparent)",
                    boxShadow: "0 0 8px #0D9488",
                    animation: "scanner-laser 1.6s ease-in-out infinite alternate",
                  }}
                />
              )}
            </div>

            {/* Bottom Guidance Pill */}
            <div
              style={{
                position: "absolute",
                bottom: "12px",
                left: "50%",
                transform: "translateX(-50%)",
                background: isScanning
                  ? "rgba(13, 148, 136, 0.95)"
                  : pipelineState === "quality_check" && frameQuality && !frameQuality.isAcceptable
                    ? "rgba(220, 38, 38, 0.9)"
                    : pipelineState === "stable"
                      ? "rgba(16, 185, 129, 0.9)"
                      : "rgba(15, 23, 42, 0.85)",
                backdropFilter: "blur(4px)",
                color: "#FFFFFF",
                fontSize: "0.76rem",
                fontWeight: 700,
                padding: "5px 14px",
                borderRadius: "9999px",
                border: "1px solid rgba(255, 255, 255, 0.2)",
                boxShadow: "0 2px 8px rgba(0, 0, 0, 0.3)",
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                maxWidth: "92%",
                textAlign: "center",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                zIndex: 10,
              }}
            >
              {isScanning ? (
                <LoaderCircle className="spin" size={13} style={{ flexShrink: 0 }} />
              ) : frameQuality && !frameQuality.isAcceptable ? (
                <AlertCircle size={13} style={{ flexShrink: 0 }} />
              ) : (
                <ShieldCheck size={13} style={{ color: "#5EEAD4", flexShrink: 0 }} />
              )}
              <span>{guidanceText}</span>
            </div>
          </>
        )}
      </div>

      {/* Action Controls */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "8px",
        }}
      >
        {status === "streaming" && (
          <button
            type="button"
            onClick={togglePause}
            style={{
              padding: "6px 12px",
              borderRadius: "8px",
              border: isPaused ? "1px solid #B7E4DC" : "1px solid #CBD5E1",
              background: isPaused ? "#E6F7F4" : "#FFFFFF",
              color: isPaused ? "#0F766E" : "#64748B",
              fontSize: "0.78rem",
              fontWeight: 700,
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              cursor: "pointer",
            }}
          >
            {isPaused ? <Camera size={13} /> : <VideoOff size={13} />}
            <span>{isPaused ? "Resume Camera" : "Pause Camera"}</span>
          </button>
        )}

        {onCancelScan && (
          <button
            type="button"
            onClick={onCancelScan}
            style={{
              padding: "6px 12px",
              borderRadius: "8px",
              border: "1px solid #FECACA",
              background: "#FEF2F2",
              color: "#DC2626",
              fontSize: "0.78rem",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Cancel Scan
          </button>
        )}
      </div>
    </div>
  );
}
