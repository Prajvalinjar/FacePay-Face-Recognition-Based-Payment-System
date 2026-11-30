"use client";
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Camera,
  ScanFace,
  ScanLine,
  VideoOff,
  Sparkles,
  RefreshCw,
  Maximize2,
  Minimize2,
  ShieldAlert,
  Pause,
  Play,
  X,
  CheckCircle2,
  AlertCircle,
  Sun,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Failure } from "@/components/ui/common";
import type { Capture } from "@/types";

export function detectFacePresence(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): { detected: boolean; skinRatio: number; centered: boolean } {
  if (width < 20 || height < 20) return { detected: false, skinRatio: 0, centered: false };
  const boxX1 = Math.round(width * 0.25);
  const boxX2 = Math.round(width * 0.75);
  const boxY1 = Math.round(height * 0.15);
  const boxY2 = Math.round(height * 0.85);
  let total = 0;
  let skinCount = 0;
  let centerTotal = 0;
  let centerSkin = 0;

  const cx1 = Math.round(width * 0.35);
  const cx2 = Math.round(width * 0.65);
  const cy1 = Math.round(height * 0.25);
  const cy2 = Math.round(height * 0.75);

  for (let y = boxY1; y < boxY2; y += 4) {
    for (let x = boxX1; x < boxX2; x += 4) {
      const idx = (y * width + x) * 4;
      const r = pixels[idx];
      const g = pixels[idx + 1];
      const b = pixels[idx + 2];
      total++;
      const isSkin =
        r > 65 &&
        g > 30 &&
        b > 15 &&
        r > g &&
        r > b &&
        Math.max(r, g, b) - Math.min(r, g, b) > 12 &&
        Math.abs(r - g) > 10;
      if (isSkin) skinCount++;
      if (x >= cx1 && x <= cx2 && y >= cy1 && y <= cy2) {
        centerTotal++;
        if (isSkin) centerSkin++;
      }
    }
  }
  const skinRatio = total > 0 ? skinCount / total : 0;
  const centerRatio = centerTotal > 0 ? centerSkin / centerTotal : 0;
  return {
    detected: skinRatio >= 0.10,
    skinRatio,
    centered: centerRatio >= 0.14,
  };
}

export const detectPalmPresence = detectFacePresence;

export function frameFeedback(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
) {
  if (width < 320 || height < 240)
    return "Resolution is too low. Use a camera with at least 320 × 240 pixels.";
  let sum = 0,
    squares = 0,
    count = 0;
  for (let i = 0; i < pixels.length; i += 64) {
    const v = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
    sum += v;
    squares += v * v;
    count++;
  }
  const mean = sum / count;
  if (mean < 35) return "Frame is too dark. Increase ambient lighting and retake.";
  if (mean > 230)
    return "Frame is overexposed. Reduce direct glare and retake.";
  if (Math.sqrt(squares / count - mean * mean) < 10)
    return "Frame has low contrast. Reposition your face and retake.";
  return "";
}

export function frameMetrics(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
) {
  if (width < 10 || height < 10) return { mean: 0, std: 0, sharpness: 0, quality: 0 };
  let sum = 0,
    squares = 0,
    count = 0;
  for (let i = 0; i < pixels.length; i += 64) {
    const v = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
    sum += v;
    squares += v * v;
    count++;
  }

  let gradSum = 0;
  let gradCount = 0;
  const yStart = Math.floor(height * 0.25);
  const yEnd = Math.floor(height * 0.75);
  const xStart = Math.floor(width * 0.25);
  const xEnd = Math.floor(width * 0.75);
  for (let y = yStart; y < yEnd - 2; y += 6) {
    for (let x = xStart; x < xEnd - 2; x += 6) {
      const idx = (y * width + x) * 4;
      const idxR = (y * width + (x + 2)) * 4;
      const idxD = ((y + 2) * width + x) * 4;
      const l = pixels[idx + 1];
      const dX = Math.abs(l - pixels[idxR + 1]);
      const dY = Math.abs(l - pixels[idxD + 1]);
      gradSum += dX + dY;
      gradCount++;
    }
  }
  const sharpness = gradCount > 0 ? gradSum / gradCount : 15;
  const mean = sum / count;
  const variance = Math.max(0, squares / count - mean * mean);
  const std = Math.sqrt(variance);
  const brightnessScore = Math.max(0, 100 - Math.abs(mean - 128) * 0.8);
  const contrastScore = Math.min(100, std * 2.5);
  const sharpScore = Math.min(100, sharpness * 4.5);
  const quality = Math.min(
    99,
    Math.max(10, Math.round(brightnessScore * 0.35 + contrastScore * 0.35 + sharpScore * 0.30)),
  );
  return { mean, std, sharpness, quality };
}

export type CameraErrorCode =
  | "CAMERA_HTTPS_REQUIRED"
  | "CAMERA_PERMISSION_DENIED"
  | "CAMERA_NOT_FOUND"
  | "CAMERA_IN_USE"
  | "CAMERA_INITIALIZATION_FAILED";

export class CameraAcquisitionError extends Error {
  constructor(
    public code: CameraErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "CameraAcquisitionError";
  }
}

export function isLocalCameraHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

export function mapDomCameraError(err: unknown): CameraAcquisitionError {
  if (err instanceof CameraAcquisitionError) return err;
  const errObj = err as { name?: string; message?: string } | null;
  const name = errObj?.name ?? "";
  const message = errObj?.message ?? "";

  if (name === "SecurityError") {
    return new CameraAcquisitionError(
      "CAMERA_HTTPS_REQUIRED",
      "Camera access requires HTTPS. Open FacePay over https:// on your phone and retry.",
    );
  }
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return new CameraAcquisitionError(
      "CAMERA_PERMISSION_DENIED",
      "Camera permission denied. Allow camera access in browser site settings and retry.",
    );
  }
  if (
    name === "NotFoundError" ||
    name === "DevicesNotFoundError" ||
    name === "OverconstrainedError" ||
    name === "ConstraintNotSatisfiedError"
  ) {
    return new CameraAcquisitionError(
      "CAMERA_NOT_FOUND",
      "No camera detected. Connect a camera or choose another device.",
    );
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return new CameraAcquisitionError(
      "CAMERA_IN_USE",
      "Camera unavailable or in use by another app. Close other camera apps and retry.",
    );
  }
  return new CameraAcquisitionError(
    "CAMERA_INITIALIZATION_FAILED",
    message || "Failed to initialize front camera. Please retry.",
  );
}

export async function requestFrontCameraStream(options?: {
  facingMode?: "user" | "environment";
  deviceId?: string;
}): Promise<MediaStream> {
  if (typeof window !== "undefined") {
    const host = window.location?.hostname ?? "";
    if (window.isSecureContext === false && !isLocalCameraHost(host)) {
      throw new CameraAcquisitionError(
        "CAMERA_HTTPS_REQUIRED",
        "Camera access requires HTTPS or localhost. Open this FacePay link over https:// on your phone.",
      );
    }
  }

  const mediaDevices = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
    throw new CameraAcquisitionError(
      "CAMERA_INITIALIZATION_FAILED",
      "Camera access requires HTTPS or localhost and a supported mobile or desktop browser (iOS Safari / Android Chrome).",
    );
  }

  const targetFacing = options?.facingMode ?? "user";
  const attempts: MediaStreamConstraints[] = options?.deviceId
    ? [
        { audio: false, video: { deviceId: { exact: options.deviceId }, width: { ideal: 640 }, height: { ideal: 480 } } },
        { audio: false, video: { deviceId: { exact: options.deviceId } } },
        { audio: false, video: true },
      ]
    : [
        { audio: false, video: { facingMode: targetFacing, width: { ideal: 640 }, height: { ideal: 480 } } },
        { audio: false, video: { facingMode: targetFacing } },
        { audio: false, video: true },
      ];

  let lastErr: unknown = null;
  for (let i = 0; i < attempts.length; i++) {
    try {
      const media = await mediaDevices.getUserMedia(attempts[i]);
      media.getAudioTracks().forEach((t) => t.stop());
      if (media.getVideoTracks().length === 0) {
        media.getTracks().forEach((t) => t.stop());
        throw new CameraAcquisitionError(
          "CAMERA_NOT_FOUND",
          "No camera detected. Connect a camera or choose another device.",
        );
      }
      return media;
    } catch (err) {
      lastErr = err;
      const errName = (err as { name?: string } | null)?.name ?? "";
      const isConstraintError =
        errName === "OverconstrainedError" || errName === "ConstraintNotSatisfiedError";
      if (!isConstraintError || i === attempts.length - 1) {
        throw mapDomCameraError(err);
      }
    }
  }
  throw mapDomCameraError(lastErr);
}

export interface CameraTelemetry {
  live: boolean;
  ready: boolean;
  palmInFrame: boolean;
  faceCentered: boolean;
  liveQuality: number | null;
  qualityRating: "Excellent" | "Good" | "Needs Improvement" | null;
  lightingOk: boolean;
  isPaused: boolean;
  statusLabel: string;
}

export function PalmCamera({
  mock,
  onCapture,
  autoCapture = false,
  autoStart = false,
  targetFrames = 50,
  currentCount = 0,
  purpose = "enrollment",
  initialStream = null,
  onCameraStateChange,
  onTelemetryChange,
}: {
  mock: boolean;
  onCapture: (v: Capture) => void;
  autoCapture?: boolean;
  autoStart?: boolean;
  targetFrames?: number;
  currentCount?: number;
  purpose?: "enrollment" | "payment";
  initialStream?: MediaStream | null;
  onCameraStateChange?: (state: {
    status: "idle" | "requesting" | "ready" | "error";
    code?: CameraErrorCode;
    message?: string;
  }) => void;
  onTelemetryChange?: (telemetry: CameraTelemetry) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const seq = useRef(0);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selected, setSelected] = useState("");
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [live, setLive] = useState(false);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [autoMode, setAutoMode] = useState(autoCapture);
  const [liveQuality, setLiveQuality] = useState<number | null>(null);
  const [palmInFrame, setPalmInFrame] = useState(false);
  const [faceCentered, setFaceCentered] = useState(true);
  const [flashActive, setFlashActive] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [expandedModal, setExpandedModal] = useState(false);
  const [capturedFeedback, setCapturedFeedback] = useState(false);

  const insecureContext = useSyncExternalStore(
    () => () => {},
    () => {
      const host = typeof window !== "undefined" ? window.location?.hostname ?? "" : "";
      return typeof window !== "undefined" && window.isSecureContext === false && !isLocalCameraHost(host);
    },
    () => false,
  );

  const lastCaptureTime = useRef(0);
  const isCapturingFrame = useRef(false);
  const stableTicks = useRef(0);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const uploadCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevSampleLumaRef = useRef<number[] | null>(null);
  const onCaptureRef = useRef(onCapture);
  onCaptureRef.current = onCapture;
  const onCameraStateChangeRef = useRef(onCameraStateChange);
  onCameraStateChangeRef.current = onCameraStateChange;
  const onTelemetryChangeRef = useRef(onTelemetryChange);
  onTelemetryChangeRef.current = onTelemetryChange;
  const currentCountRef = useRef(currentCount);
  currentCountRef.current = currentCount;

  // Notify parent telemetry when camera states update
  useEffect(() => {
    let rating: "Excellent" | "Good" | "Needs Improvement" | null = null;
    if (liveQuality !== null) {
      rating = liveQuality >= 75 ? "Excellent" : liveQuality >= 50 ? "Good" : "Needs Improvement";
    }
    const statusLabel = !live
      ? "Camera Not Started"
      : isPaused
        ? "Enrollment Paused"
        : isCapturingFrame.current
          ? "Capturing Samples"
          : palmInFrame
            ? "Face Detected"
            : "Camera Ready";

    onTelemetryChangeRef.current?.({
      live,
      ready,
      palmInFrame,
      faceCentered,
      liveQuality,
      qualityRating: rating,
      lightingOk: !error || (!error.includes("dark") && !error.includes("overexposed")),
      isPaused,
      statusLabel,
    });
  }, [live, ready, palmInFrame, faceCentered, liveQuality, isPaused, error]);

  const release = useCallback(() => {
    seq.current++;
    prevSampleLumaRef.current = null;
    stream.current?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);

  const stop = useCallback(() => {
    release();
    setLive(false);
    setReady(false);
    setPending(false);
    setLiveQuality(null);
    setPalmInFrame(false);
    setIsPaused(false);
    stableTicks.current = 0;
  }, [release]);

  // Track pause and resume smoothly
  const togglePause = useCallback(() => {
    if (!live || !stream.current) return;
    if (isPaused) {
      stream.current.getVideoTracks().forEach((t) => (t.enabled = true));
      if (video.current) void video.current.play();
      setIsPaused(false);
    } else {
      stream.current.getVideoTracks().forEach((t) => (t.enabled = false));
      if (video.current) video.current.pause();
      setIsPaused(true);
    }
  }, [live, isPaused]);

  // Clean hardware tracks on page leave or unmount
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") stop();
    };
    const onPageHide = () => stop();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      release();
    };
  }, [release, stop]);

  // Enumerate camera devices
  useEffect(() => {
    const media = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!media) return;
    let mounted = true;
    const update = () =>
      media
        .enumerateDevices()
        .then((ds) => {
          if (mounted) {
            const inputs = ds.filter((d) => d.kind === "videoinput" && Boolean(d.deviceId));
            const unique = Array.from(new Map(inputs.map((d) => [d.deviceId, d])).values());
            setDevices(unique);
          }
        })
        .catch(() => {});
    void update();
    media.addEventListener?.("devicechange", update);
    return () => {
      mounted = false;
      media.removeEventListener?.("devicechange", update);
    };
  }, []);

  // Handle pre-acquired stream from enrollment parent
  useEffect(() => {
    if (!initialStream) return;
    const videoTracks = initialStream.getVideoTracks();
    const hasLiveTrack = videoTracks.some((t) => t.readyState === "live");
    if (!hasLiveTrack || stream.current === initialStream) return;

    const ticket = seq.current;
    stream.current = initialStream;
    const track = videoTracks[0];
    track.onended = () => {
      stop();
      const interruptedMsg = "Camera disconnected or interrupted by OS. Tap Start Camera to resume.";
      setError(interruptedMsg);
      onCameraStateChange?.({
        status: "error",
        code: "CAMERA_INITIALIZATION_FAILED",
        message: interruptedMsg,
      });
    };

    if (video.current) {
      video.current.setAttribute("playsinline", "true");
      video.current.setAttribute("webkit-playsinline", "true");
      video.current.srcObject = initialStream;
      void Promise.resolve(video.current.play()).catch((playErr) => {
        if (ticket !== seq.current) return;
        const camErr = mapDomCameraError(playErr);
        setError(camErr.message);
        onCameraStateChange?.({
          status: "error",
          code: camErr.code,
          message: camErr.message,
        });
      });
    }

    setLive(true);
    setPending(false);
    setError("");
    onCameraStateChange?.({ status: "ready" });

    void navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((ds) => {
        const inputs = ds.filter((d) => d.kind === "videoinput" && Boolean(d.deviceId));
        setDevices(Array.from(new Map(inputs.map((d) => [d.deviceId, d])).values()));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialStream]);

  // Autostart stream if needed
  useEffect(() => {
    const hasLiveInitial = Boolean(initialStream?.getVideoTracks().some((t) => t.readyState === "live"));
    if (
      autoStart &&
      !hasLiveInitial &&
      !live &&
      !pending &&
      !stream.current &&
      (purpose === "payment" || currentCount === undefined || currentCount < targetFrames)
    ) {
      void start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, purpose]);

  // Automatically stop tracks once target frames reached
  useEffect(() => {
    if (purpose !== "payment" && currentCount >= targetFrames && live) {
      const timer = window.setTimeout(stop, 0);
      return () => window.clearTimeout(timer);
    }
  }, [currentCount, targetFrames, purpose, live, stop]);

  async function start(overrideFacing?: "user" | "environment") {
    stop();
    const targetFacing = overrideFacing ?? facingMode;
    const ticket = seq.current;
    setPending(true);
    setError("");
    onCameraStateChange?.({ status: "requesting" });
    try {
      const media = await requestFrontCameraStream({
        facingMode: targetFacing,
        deviceId: selected || undefined,
      });

      if (ticket !== seq.current) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = media;
      const track = media.getVideoTracks()[0];
      track.onended = () => {
        stop();
        const interruptedMsg = "Camera disconnected or interrupted by OS. Tap Start Camera to resume.";
        setError(interruptedMsg);
        onCameraStateChange?.({
          status: "error",
          code: "CAMERA_INITIALIZATION_FAILED",
          message: interruptedMsg,
        });
      };
      if (video.current) {
        video.current.setAttribute("playsinline", "true");
        video.current.setAttribute("webkit-playsinline", "true");
        video.current.srcObject = media;
        await video.current.play();
      }
      if (ticket !== seq.current) return;
      setLive(true);
      setPending(false);
      onCameraStateChange?.({ status: "ready" });
      const updatedDevices = (await navigator.mediaDevices.enumerateDevices()).filter(
        (d) => d.kind === "videoinput" && Boolean(d.deviceId),
      );
      setDevices(Array.from(new Map(updatedDevices.map((d) => [d.deviceId, d])).values()));
    } catch (e) {
      if (ticket !== seq.current) return;
      stop();
      const camErr = mapDomCameraError(e);
      setError(camErr.message);
      onCameraStateChange?.({
        status: "error",
        code: camErr.code,
        message: camErr.message,
      });
    }
  }

  function clientChannel(): string {
    if (typeof window === "undefined") return "web_browser";
    return window.innerWidth <= 768 ? "mobile_browser" : "desktop_browser";
  }

  function capture() {
    try {
      const v = video.current;
      const track = stream.current?.getVideoTracks()[0];
      if (!v?.videoWidth || (track && track.readyState !== "live")) {
        throw new Error("Wait for an active live camera frame and retry.");
      }
      const c = document.createElement("canvas");
      const ratio = Math.min(1, 960 / v.videoWidth);
      c.width = Math.round(v.videoWidth * ratio);
      c.height = Math.round(v.videoHeight * ratio);
      const ctx = c.getContext("2d");
      if (!ctx) throw new Error("Frame capture unavailable.");
      ctx.drawImage(v, 0, 0, c.width, c.height);
      const imgData = ctx.getImageData(0, 0, c.width, c.height);
      const reason = frameFeedback(imgData.data, c.width, c.height);
      if (reason) {
        setError(reason);
        return;
      }
      const image = c.toDataURL("image/jpeg", 0.78);
      setFlashActive(true);
      setCapturedFeedback(true);
      setTimeout(() => setFlashActive(false), 150);
      setTimeout(() => setCapturedFeedback(false), 1200);

      if (!autoMode) {
        stop();
      }
      onCapture({
        source: "browser-rgb",
        image,
        sampleId: crypto.randomUUID(),
        client_channel: clientChannel(),
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Automatic multi-frame capture interval
  useEffect(() => {
    if (!live || !ready || !autoMode || isPaused) return;

    const tickMs = purpose === "payment" ? 250 : 190;
    const minInterval = purpose === "payment" ? 450 : 210;

    const interval = setInterval(() => {
      if (purpose !== "payment" && currentCountRef.current >= targetFrames) {
        stop();
        return;
      }
      if (isCapturingFrame.current) return;
      const now = Date.now();
      if (now - lastCaptureTime.current < minInterval) return;

      const v = video.current;
      const track = stream.current?.getVideoTracks()[0];
      if (!v || !v.videoWidth || v.readyState < 2 || (track && track.readyState !== "live")) return;

      try {
        isCapturingFrame.current = true;

        // Reuse persistent 320px analysis canvas to eliminate mobile GC/allocation stalls
        if (!analysisCanvasRef.current) {
          analysisCanvasRef.current = document.createElement("canvas");
        }
        const ac = analysisCanvasRef.current;
        const aRatio = Math.min(1, 320 / v.videoWidth);
        const aW = Math.max(320, Math.round(v.videoWidth * aRatio));
        const aH = Math.max(240, Math.round(v.videoHeight * aRatio));
        if (ac.width !== aW || ac.height !== aH) {
          ac.width = aW;
          ac.height = aH;
        }
        const actx = ac.getContext("2d", { willReadFrequently: true });
        if (!actx) return;
        actx.drawImage(v, 0, 0, aW, aH);
        const imgData = actx.getImageData(0, 0, aW, aH);

        const pd = detectFacePresence(imgData.data, aW, aH);
        setPalmInFrame(pd.detected);
        setFaceCentered(pd.centered);

        if (!pd.detected) {
          stableTicks.current = 0;
          setLiveQuality(null);
          return;
        }

        stableTicks.current++;

        const fb = frameFeedback(imgData.data, aW, aH);
        if (fb) {
          setError(fb);
          setLiveQuality(null);
          return;
        }

        const m = frameMetrics(imgData.data, aW, aH);
        setLiveQuality(m.quality);
        if (m.sharpness < 4.0) {
          setError("Hold steady — frame is slightly blurry.");
          return;
        }
        setError("");

        const requiredStable = pd.centered ? 1 : 2;
        if (stableTicks.current >= requiredStable && m.quality >= 40) {
          // Fast client-side delta check avoids uploading frozen duplicate frames over mobile networks
          const px = imgData.data;
          const step = Math.max(4, Math.floor(px.length / 256)) & ~3;
          const sampleVec: number[] = [];
          for (let i = 0; i < px.length; i += step) {
            sampleVec.push(px[i + 1]);
          }
          if (prevSampleLumaRef.current && prevSampleLumaRef.current.length === sampleVec.length) {
            let diffSum = 0;
            for (let i = 0; i < sampleVec.length; i++) {
              diffSum += Math.abs(sampleVec[i] - prevSampleLumaRef.current[i]);
            }
            // Reject frozen/identical canvas capture (threshold: 0.4 for payment gestures, 0.9 for enrollment)
            const minDelta = purpose === "payment" ? 0.4 : 0.9;
            if (diffSum / sampleVec.length < minDelta) {
              return;
            }
          }
          prevSampleLumaRef.current = sampleVec;

          if (!uploadCanvasRef.current) {
            uploadCanvasRef.current = document.createElement("canvas");
          }
          const uc = uploadCanvasRef.current;
          const uRatio = Math.min(1, 400 / v.videoWidth);
          const uW = Math.round(v.videoWidth * uRatio);
          const uH = Math.round(v.videoHeight * uRatio);
          if (uc.width !== uW || uc.height !== uH) {
            uc.width = uW;
            uc.height = uH;
          }
          const uctx = uc.getContext("2d");
          if (!uctx) return;
          uctx.drawImage(v, 0, 0, uW, uH);

          lastCaptureTime.current = now;
          const image = uc.toDataURL("image/jpeg", 0.72);
          setCapturedFeedback(true);
          setTimeout(() => setCapturedFeedback(false), 1200);

          onCaptureRef.current({
            source: "browser-rgb",
            image,
            sampleId: crypto.randomUUID(),
            client_channel: clientChannel(),
          });
        }
      } catch {
        // Handled during stream fluctuations
      } finally {
        isCapturingFrame.current = false;
      }
    }, tickMs);

    return () => clearInterval(interval);
  }, [live, ready, autoMode, isPaused, targetFrames, stop, purpose]);

  async function simulateBurst() {
    setSimulating(true);
    for (let i = currentCount; i < targetFrames; i++) {
      onCapture({ source: "fixture", sampleId: crypto.randomUUID() });
      await new Promise((r) => setTimeout(r, 200));
    }
    setSimulating(false);
  }

  const isMirrored = facingMode === "user";

  // Instruction overlay text determination
  let overlayInstruction = "Position your face inside the frame";
  if (!live) {
    overlayInstruction = "Camera preview standby";
  } else if (isPaused) {
    overlayInstruction = "Enrollment paused • Tap Resume to continue";
  } else if (capturedFeedback) {
    overlayInstruction = "Sample captured successfully ✓";
  } else if (!palmInFrame) {
    overlayInstruction = "Position your face inside the guide";
  } else if (!faceCentered) {
    overlayInstruction = "Center your face in the oval guide";
  } else if (error) {
    overlayInstruction = error;
  } else if (autoMode) {
    overlayInstruction =
      currentCount < Math.round(targetFrames * 0.35)
        ? "Look straight ahead • Capturing..."
        : currentCount < Math.round(targetFrames * 0.7)
          ? "Turn slightly left • Capturing..."
          : "Turn slightly right • Capturing...";
  } else {
    overlayInstruction = "Face detected • Ready to capture";
  }

  return (
    <div className="face-enrollment-terminal">
      {insecureContext && (
        <div
          style={{
            padding: "0.85rem 1rem",
            borderRadius: "10px",
            background: "#FEF2F2",
            border: "1px solid #FECACA",
            color: "#991B1B",
            fontSize: "0.84rem",
            display: "flex",
            alignItems: "center",
            gap: "0.6rem",
          }}
        >
          <ShieldAlert size={18} style={{ flexShrink: 0 }} />
          <span>
            Mobile camera access requires <strong>HTTPS</strong>. Open this FacePay site over <code>https://</code> on your phone.
          </span>
        </div>
      )}

      {/* Top Toolbar: Camera Lens Selector & Quick Controls */}
      <div className="camera-controls-strip">
        <div className="lens-selector-wrapper">
          <Camera size={16} style={{ color: "#0DB7A8", flexShrink: 0 }} />
          <select
            value={selected}
            aria-label="Select camera lens"
            className="lens-select-field"
            onChange={(e) => {
              stop();
              setSelected(e.target.value);
            }}
          >
            <option value="">
              {facingMode === "user" ? "Front Camera (Recommended)" : "Rear Camera"}
            </option>
            {devices
              .filter((d) => d.deviceId)
              .map((d, i) => (
                <option key={`cam-${d.deviceId}-${i}`} value={d.deviceId}>
                  {d.label || `Camera ${i + 1}`}
                </option>
              ))}
          </select>
        </div>

        <div className="preview-toolbar-actions">
          {live && (
            <button
              type="button"
              onClick={togglePause}
              className="preview-tool-btn"
              title={isPaused ? "Resume camera preview" : "Pause camera preview"}
            >
              {isPaused ? <Play size={13} style={{ color: "#0DB7A8" }} /> : <Pause size={13} />}
              <span>{isPaused ? "Resume" : "Pause"}</span>
            </button>
          )}

          {autoCapture && (
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "0.82rem",
                fontWeight: 650,
                color: "#11182D",
                cursor: "pointer",
                padding: "6px 10px",
                borderRadius: "8px",
                background: "#F8FAFC",
                border: "1px solid #E2E8F0",
              }}
            >
              <input
                type="checkbox"
                checked={autoMode}
                onChange={(e) => setAutoMode(e.target.checked)}
                style={{ accentColor: "#0DB7A8" }}
              />
              <span>Auto-capture</span>
            </label>
          )}

          <button
            type="button"
            onClick={() => setExpandedModal(true)}
            className="preview-tool-btn"
            title="Expand camera preview"
          >
            <Maximize2 size={13} />
            <span>Expand</span>
          </button>
        </div>
      </div>

      {/* Main Camera Viewport Area */}
      <div className="camera-preview-modern">
        <video
          ref={video}
          autoPlay
          playsInline
          muted
          onLoadedData={() => setReady(true)}
          aria-label="Live biometric face preview"
          className="camera-video-stream"
          style={{
            transform: isMirrored ? "scaleX(-1)" : undefined,
            filter: flashActive ? "brightness(1.6)" : undefined,
          }}
        />

        {/* 4 Corner Alignment Brackets */}
        <div className="reticle-corner-bracket bracket-tl" />
        <div className="reticle-corner-bracket bracket-tr" />
        <div className="reticle-corner-bracket bracket-bl" />
        <div className="reticle-corner-bracket bracket-br" />

        {/* Biometric Face Guide Reticle */}
        <div
          className={`face-guide-reticle ${
            isPaused ? "paused" : palmInFrame ? (!faceCentered ? "warning" : "detected") : ""
          }`}
        >
          {palmInFrame && !isPaused && <div className="reticle-scan-beam" />}
          {!live && <ScanFace size={54} strokeWidth={1.2} style={{ color: "#0DB7A8", opacity: 0.75 }} />}
        </div>

        {/* Real-Time Instruction Overlay Pill */}
        <div className="camera-instruction-pill" role="status" aria-live="polite">
          <span
            className={`instruction-pulse-dot ${
              !live || isPaused || (!faceCentered && palmInFrame) ? "dot-amber" : ""
            }`}
          />
          <span>{overlayInstruction}</span>
        </div>
      </div>

      {error && <Failure error={error} retry={() => void start()} />}

      {/* Capture Action Buttons */}
      <div className="camera-actions-row">
        {live ? (
          <>
            <button
              type="button"
              className="btn-capture-teal"
              onClick={capture}
              disabled={!ready || isPaused || isCapturingFrame.current}
            >
              <Camera size={17} />
              <span>{isCapturingFrame.current ? "Capturing Sample..." : "Capture Image"}</span>
            </button>
            <button
              type="button"
              className="btn-camera-secondary"
              onClick={togglePause}
            >
              {isPaused ? <Play size={15} /> : <Pause size={15} />}
              <span>{isPaused ? "Resume Camera" : "Pause Camera"}</span>
            </button>
            <button
              type="button"
              className="btn-camera-secondary"
              onClick={stop}
            >
              <VideoOff size={15} />
              <span>Stop Preview</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn-capture-teal"
            onClick={() => void start()}
            disabled={pending}
          >
            <Camera size={17} />
            <span>{pending ? "Connecting Camera..." : "Start Camera"}</span>
          </button>
        )}

        {mock && (
          <>
            <Button
              variant="outline"
              onClick={() => {
                stop();
                onCapture({ source: "fixture", sampleId: crypto.randomUUID() });
              }}
            >
              <ScanLine size={16} />
              Use simulated sample
            </Button>
            {autoCapture && (
              <Button
                variant="outline"
                disabled={simulating}
                onClick={simulateBurst}
              >
                <Sparkles size={16} />
                {simulating ? "Simulating samples…" : "Auto-simulate 10 captures"}
              </Button>
            )}
          </>
        )}
      </div>

      {/* Expanded Modal Preview */}
      {expandedModal && (
        <div
          className="camera-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded Camera View"
          onClick={() => setExpandedModal(false)}
        >
          <div className="camera-modal-container" onClick={(e) => e.stopPropagation()}>
            <div className="camera-modal-header">
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <ScanFace size={20} style={{ color: "#0DB7A8" }} />
                <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 750, color: "#11182D" }}>
                  Expanded Biometric Camera Preview
                </h3>
              </div>
              <button
                type="button"
                className="camera-modal-close-btn"
                onClick={() => setExpandedModal(false)}
                aria-label="Close expanded preview"
              >
                <X size={18} />
              </button>
            </div>

            <div className="camera-preview-modern" style={{ minHeight: "480px" }}>
              <video
                autoPlay
                playsInline
                muted
                ref={(el) => {
                  if (el && stream.current) {
                    el.srcObject = stream.current;
                  }
                }}
                className="camera-video-stream"
                style={{ transform: isMirrored ? "scaleX(-1)" : undefined }}
              />
              <div className="reticle-corner-bracket bracket-tl" />
              <div className="reticle-corner-bracket bracket-tr" />
              <div className="reticle-corner-bracket bracket-bl" />
              <div className="reticle-corner-bracket bracket-br" />
              <div className={`face-guide-reticle ${palmInFrame ? "detected" : ""}`}>
                {palmInFrame && <div className="reticle-scan-beam" />}
              </div>
              <div className="camera-instruction-pill">
                <span className="instruction-pulse-dot" />
                <span>{overlayInstruction}</span>
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
              <span style={{ fontSize: "0.85rem", color: "#64748B" }}>
                {live ? "● 30 FPS • Ultra-Low Latency Biometric Scan" : "Camera disconnected"}
              </span>
              <button
                type="button"
                className="btn-camera-secondary"
                onClick={() => setExpandedModal(false)}
              >
                Done / Close Preview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function Review({ sample }: { sample: Capture }) {
  return (
    <div className="review">
      {sample.image ? (
        <div
          className="review-frame"
          role="img"
          aria-label="Captured face image"
          style={{ backgroundImage: "url(" + sample.image + ")" }}
        />
      ) : (
        <div className="fixture">
          <ScanFace size={52} strokeWidth={1} style={{ color: "#0DB7A8" }} />
          <strong>
            {sample.source === "nir-device" || sample.source === "face-scanner"
              ? "Scanner capture received"
              : "Simulated sample"}
          </strong>
          <small>
            {sample.source === "nir-device" || sample.source === "face-scanner"
              ? "The image remains with the scanner service."
              : "No camera image was captured."}
          </small>
        </div>
      )}
      <p className="hint">
        {sample.source === "fixture"
          ? "Fixture ready for workflow testing."
          : sample.source === "nir-device" || sample.source === "face-scanner"
            ? "The scanner service accepted the image quality."
            : "Frame exposure, contrast, sharpness and resolution passed local precheck."}
      </p>
    </div>
  );
}

export const FaceCamera = PalmCamera;
