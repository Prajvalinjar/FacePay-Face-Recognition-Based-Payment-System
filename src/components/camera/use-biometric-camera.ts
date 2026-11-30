"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { detectFacePresence } from "./palm-camera";

export type CameraStatus =
  | "idle"
  | "requesting"
  | "ready"
  | "streaming"
  | "error";

export interface CameraDevice {
  deviceId: string;
  label: string;
}

export interface FrameQuality {
  meanBrightness: number;
  contrast: number;
  sharpness: number;
  score: number;
  isAcceptable: boolean;
  guidance: string | null;
}

export interface UseBiometricCameraOptions {
  idealWidth?: number;
  idealHeight?: number;
  facingMode?: "user" | "environment";
  preferredDeviceId?: string;
  onFrameQuality?: (quality: FrameQuality) => void;
  onError?: (errMessage: string) => void;
}

export function isLocalHostname(host: string): boolean {
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    host.endsWith(".local")
  );
}

export function evaluateFrameQuality(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): FrameQuality {
  if (width < 320 || height < 240) {
    return {
      meanBrightness: 0,
      contrast: 0,
      sharpness: 0,
      score: 0,
      isAcceptable: false,
      guidance: "Camera resolution too low (minimum 320×240 required).",
    };
  }

  let sum = 0;
  let squares = 0;
  let count = 0;

  // Step across pixels for fast evaluation
  for (let i = 0; i < pixels.length; i += 32) {
    const luma = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
    sum += luma;
    squares += luma * luma;
    count++;
  }

  const mean = count > 0 ? sum / count : 0;
  const variance = count > 0 ? Math.max(0, squares / count - mean * mean) : 0;
  const contrast = Math.sqrt(variance);

  // Measure Laplacian gradient sharpness in central oval region
  let gradSum = 0;
  let gradCount = 0;
  const yStart = Math.floor(height * 0.2);
  const yEnd = Math.floor(height * 0.8);
  const xStart = Math.floor(width * 0.25);
  const xEnd = Math.floor(width * 0.75);

  for (let y = yStart; y < yEnd - 2; y += 4) {
    for (let x = xStart; x < xEnd - 2; x += 4) {
      const idx = (y * width + x) * 4;
      const idxR = (y * width + (x + 2)) * 4;
      const idxD = ((y + 2) * width + x) * 4;
      const g = pixels[idx + 1];
      const dX = Math.abs(g - pixels[idxR + 1]);
      const dY = Math.abs(g - pixels[idxD + 1]);
      gradSum += dX + dY;
      gradCount++;
    }
  }

  const sharpness = gradCount > 0 ? gradSum / gradCount : 10;
  const brightnessScore = Math.max(0, 100 - Math.abs(mean - 128) * 0.8);
  const contrastScore = Math.min(100, contrast * 2.5);
  const sharpScore = Math.min(100, sharpness * 4.5);
  const score = Math.min(
    100,
    Math.max(10, Math.round(brightnessScore * 0.35 + contrastScore * 0.35 + sharpScore * 0.30)),
  );

  let guidance: string | null = null;
  let isAcceptable = true;

  if (mean < 38) {
    guidance = "Environment is too dark. Increase lighting or step closer.";
    isAcceptable = false;
  } else if (mean > 225) {
    guidance = "High glare or overexposure. Avoid direct light behind you.";
    isAcceptable = false;
  } else if (sharpness < 3.2) {
    guidance = "Hold still — camera image is slightly blurry.";
    isAcceptable = false;
  } else if (contrast < 15) {
    guidance = "Low contrast. Position your face in even light.";
    isAcceptable = false;
  }

  return {
    meanBrightness: Math.round(mean),
    contrast: Math.round(contrast),
    sharpness: Math.round(sharpness * 10) / 10,
    score,
    isAcceptable,
    guidance,
  };
}

export function mapCameraError(err: unknown): string {
  if (!err) return "Unknown camera error.";
  const name = (err as { name?: string })?.name || "";
  const msg = (err as { message?: string })?.message || "";

  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was denied. Please allow camera access in your browser settings (look for the camera icon in your address bar) and retry.";
  }
  if (
    name === "NotFoundError" ||
    name === "DevicesNotFoundError"
  ) {
    return "No camera device was detected on your computer. Please connect a webcam and retry.";
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return "The camera is currently in use by another application or browser tab. Please close any other app using the camera and retry.";
  }
  if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
    return "Camera resolution constraints could not be satisfied. Retrying with fallback constraints.";
  }
  if (name === "SecurityError") {
    return "Camera access requires HTTPS or localhost. Please ensure you are connected securely.";
  }
  return msg || "Failed to initialize camera. Please check your webcam and retry.";
}

export function useBiometricCamera(options: UseBiometricCameraOptions = {}) {
  const {
    idealWidth = 1280,
    idealHeight = 720,
    facingMode = "user",
    preferredDeviceId = "",
    onFrameQuality,
    onError,
  } = options;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const activeDeviceIdRef = useRef<string>("");
  const generationRef = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevSampleLumaRef = useRef<number[] | null>(null);
  const isCleaningUpRef = useRef(false);

  const [status, setStatus] = useState<CameraStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(preferredDeviceId);
  const [videoDimensions, setVideoDimensions] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const statusRef = useRef<CameraStatus>(status);
  statusRef.current = status;
  const selectedDeviceIdRef = useRef<string>(selectedDeviceId);
  selectedDeviceIdRef.current = selectedDeviceId;
  const onFrameQualityRef = useRef(onFrameQuality);
  onFrameQualityRef.current = onFrameQuality;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  // Stop active media stream cleanly without triggering onended false errors
  const stopTracks = useCallback(() => {
    isCleaningUpRef.current = true;
    prevSampleLumaRef.current = null;
    activeDeviceIdRef.current = "";
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        try {
          track.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }
    isCleaningUpRef.current = false;
  }, []);

  // Stop camera and reset status
  const stopCamera = useCallback(() => {
    generationRef.current++;
    stopTracks();
    setStatus("idle");
    setErrorMessage(null);
    setVideoDimensions({ width: 0, height: 0 });
  }, [stopTracks]);

  // Update enumerated video devices
  const refreshDevices = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
      return [];
    }
    try {
      const allDevices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = allDevices
        .filter((d) => d.kind === "videoinput" && Boolean(d.deviceId))
        .map((d, index) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${index + 1}`,
        }));
      setDevices(videoInputs);
      return videoInputs;
    } catch {
      return [];
    }
  }, []);

  // Start camera stream once per active session, reusing live stream when unchanged
  const startCamera = useCallback(
    async (deviceIdOverride?: string) => {
      const targetDeviceId =
        deviceIdOverride !== undefined ? deviceIdOverride : selectedDeviceIdRef.current;

      // Reuse active live stream instead of restarting hardware tracks
      const existingStream = streamRef.current;
      const existingTrack = existingStream?.getVideoTracks()?.[0];
      if (
        existingStream &&
        existingTrack &&
        existingTrack.readyState === "live" &&
        deviceIdOverride === undefined
      ) {
        const videoEl = videoRef.current;
        if (videoEl) {
          if (videoEl.srcObject !== existingStream) {
            videoEl.srcObject = existingStream;
          }
          if (videoEl.paused) {
            void videoEl.play().catch(() => {});
          }
        }
        if (statusRef.current !== "streaming") {
          setStatus("streaming");
        }
        return true;
      }

      // Security Context Check
      if (typeof window !== "undefined") {
        const host = window.location?.hostname || "";
        if (window.isSecureContext === false && !isLocalHostname(host)) {
          const err = "Camera access requires HTTPS or localhost. Please navigate via https://.";
          setErrorMessage(err);
          setStatus("error");
          onErrorRef.current?.(err);
          return false;
        }
      }

      const mediaDevices =
        typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
      if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
        const err =
          "Browser camera API (getUserMedia) is unsupported or blocked in this environment.";
        setErrorMessage(err);
        setStatus("error");
        onErrorRef.current?.(err);
        return false;
      }

      // Increment generation ticket to invalidate in-flight calls
      const ticket = ++generationRef.current;
      stopTracks();

      setStatus("requesting");
      setErrorMessage(null);

      // Progressive constraint list: ideal 720p -> ideal SD -> fallback true
      const constraintAttempts: MediaStreamConstraints[] = targetDeviceId
        ? [
            {
              audio: false,
              video: {
                deviceId: { exact: targetDeviceId },
                width: { ideal: idealWidth },
                height: { ideal: idealHeight },
                frameRate: { ideal: 30, min: 15 },
              },
            },
            {
              audio: false,
              video: {
                deviceId: { ideal: targetDeviceId },
                width: { ideal: 640 },
                height: { ideal: 480 },
              },
            },
            {
              audio: false,
              video: { deviceId: { ideal: targetDeviceId } },
            },
            {
              audio: false,
              video: true,
            },
          ]
        : [
            {
              audio: false,
              video: {
                facingMode,
                width: { ideal: idealWidth },
                height: { ideal: idealHeight },
                frameRate: { ideal: 30, min: 15 },
              },
            },
            {
              audio: false,
              video: {
                facingMode,
                width: { ideal: 640 },
                height: { ideal: 480 },
              },
            },
            {
              audio: false,
              video: { facingMode },
            },
            {
              audio: false,
              video: true,
            },
          ];

      let stream: MediaStream | null = null;
      let lastErr: unknown = null;

      for (let i = 0; i < constraintAttempts.length; i++) {
        if (ticket !== generationRef.current) {
          return false;
        }
        try {
          stream = await mediaDevices.getUserMedia(constraintAttempts[i]);
          break;
        } catch (err) {
          lastErr = err;
          const name = (err as { name?: string })?.name || "";
          if (
            name === "NotAllowedError" ||
            name === "PermissionDeniedError" ||
            name === "NotFoundError"
          ) {
            break;
          }
        }
      }

      if (ticket !== generationRef.current) {
        if (stream) {
          stream.getTracks().forEach((t) => t.stop());
        }
        return false;
      }

      if (!stream) {
        const errorText = mapCameraError(lastErr);
        setErrorMessage(errorText);
        setStatus("error");
        onErrorRef.current?.(errorText);
        return false;
      }

      streamRef.current = stream;
      activeDeviceIdRef.current = targetDeviceId;

      const primaryTrack = stream.getVideoTracks()[0];
      if (primaryTrack) {
        primaryTrack.onended = () => {
          if (!isCleaningUpRef.current) {
            stopCamera();
            const disconnectMsg =
              "Camera hardware was disconnected. Please reconnect your webcam and retry.";
            setErrorMessage(disconnectMsg);
            setStatus("error");
            onErrorRef.current?.(disconnectMsg);
          }
        };
      }

      const videoEl = videoRef.current;
      if (videoEl) {
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.setAttribute("playsinline", "true");
        videoEl.setAttribute("webkit-playsinline", "true");
        videoEl.srcObject = stream;

        try {
          await new Promise<void>((resolve, reject) => {
            if (videoEl.readyState >= 1 && videoEl.videoWidth > 0) {
              resolve();
              return;
            }
            const onLoadedMetadata = () => {
              videoEl.removeEventListener("loadedmetadata", onLoadedMetadata);
              videoEl.removeEventListener("error", onErrorEvent);
              resolve();
            };
            const onErrorEvent = (e: Event) => {
              videoEl.removeEventListener("loadedmetadata", onLoadedMetadata);
              videoEl.removeEventListener("error", onErrorEvent);
              reject(e);
            };
            videoEl.addEventListener("loadedmetadata", onLoadedMetadata);
            videoEl.addEventListener("error", onErrorEvent);
          });

          await videoEl.play();

          if (ticket === generationRef.current) {
            setVideoDimensions({
              width: videoEl.videoWidth,
              height: videoEl.videoHeight,
            });
            setStatus("streaming");
          }
        } catch (playErr) {
          if (ticket === generationRef.current) {
            const playErrText = mapCameraError(playErr);
            setErrorMessage(playErrText);
            setStatus("error");
            onErrorRef.current?.(playErrText);
            stopTracks();
            return false;
          }
        }
      } else {
        setStatus("ready");
      }

      void refreshDevices();
      return true;
    },
    [facingMode, idealHeight, idealWidth, refreshDevices, stopCamera, stopTracks],
  );

  // Switch camera device cleanly without waiting on React state propagation
  const switchDevice = useCallback(
    async (deviceId: string) => {
      selectedDeviceIdRef.current = deviceId;
      setSelectedDeviceId(deviceId);
      const cur = statusRef.current;
      if (cur === "streaming" || cur === "ready" || cur === "requesting") {
        await startCamera(deviceId);
      }
    },
    [startCamera],
  );

  // Lightweight 320x240 frame presence, quality & natural-motion delta analyzer
  const analyzeVideoFrame = useCallback((): {
    presence: { detected: boolean; skinRatio: number; centered: boolean };
    quality: FrameQuality;
    hasMotion: boolean;
  } | null => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight || video.readyState < 2) {
      return null;
    }
    if (!analysisCanvasRef.current) {
      analysisCanvasRef.current = document.createElement("canvas");
    }
    const canvas = analysisCanvasRef.current;
    const aW = 320;
    const aH = 240;
    if (canvas.width !== aW || canvas.height !== aH) {
      canvas.width = aW;
      canvas.height = aH;
    }
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0, aW, aH);
    const imgData = ctx.getImageData(0, 0, aW, aH);
    const quality = evaluateFrameQuality(imgData.data, aW, aH);
    const presence = detectFacePresence(imgData.data, aW, aH);

    // Check subtle frame delta to avoid wasting backend bandwidth on frozen pixels
    let hasMotion = true;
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
      hasMotion = diffSum / sampleVec.length >= 0.35;
    }
    prevSampleLumaRef.current = sampleVec;

    onFrameQualityRef.current?.(quality);
    return { presence, quality, hasMotion };
  }, []);

  // Capture current video frame to crisp JPEG data URL (max 560px wide for sharp PAD + small payload)
  const captureCurrentFrame = useCallback((): {
    imageDataUrl: string | null;
    quality: FrameQuality | null;
  } => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight || video.readyState < 2) {
      return { imageDataUrl: null, quality: null };
    }

    if (!canvasRef.current) {
      canvasRef.current = document.createElement("canvas");
    }
    const canvas = canvasRef.current;
    const vW = video.videoWidth;
    const vH = video.videoHeight;

    const targetScale = Math.min(1, 560 / vW);
    const cW = Math.round(vW * targetScale);
    const cH = Math.round(vH * targetScale);

    if (canvas.width !== cW || canvas.height !== cH) {
      canvas.width = cW;
      canvas.height = cH;
    }

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { imageDataUrl: null, quality: null };

    ctx.drawImage(video, 0, 0, cW, cH);
    const imgData = ctx.getImageData(0, 0, cW, cH);

    const quality = evaluateFrameQuality(imgData.data, cW, cH);
    onFrameQualityRef.current?.(quality);

    const imageDataUrl = canvas.toDataURL("image/jpeg", 0.82);
    return { imageDataUrl, quality };
  }, []);

  // Clean hardware tracks on page unmount or tab hidden
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        stopCamera();
      }
    };
    const onPageHide = () => stopCamera();

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      stopTracks();
    };
  }, [stopCamera, stopTracks]);

  return {
    videoRef,
    status,
    errorMessage,
    devices,
    selectedDeviceId,
    videoDimensions,
    startCamera,
    stopCamera,
    switchDevice,
    captureCurrentFrame,
    analyzeVideoFrame,
  };
}
