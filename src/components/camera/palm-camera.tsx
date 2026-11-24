"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, ScanFace, ScanLine, VideoOff, Sparkles, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Failure } from "@/components/ui/common";
import type { Capture } from "@/types";

export function detectFacePresence(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): { detected: boolean; skinRatio: number } {
  if (width < 20 || height < 20) return { detected: false, skinRatio: 0 };
  const boxX1 = Math.round(width * 0.25);
  const boxX2 = Math.round(width * 0.75);
  const boxY1 = Math.round(height * 0.15);
  const boxY2 = Math.round(height * 0.85);
  let total = 0;
  let skinCount = 0;

  for (let y = boxY1; y < boxY2; y += 4) {
    for (let x = boxX1; x < boxX2; x += 4) {
      const idx = (y * width + x) * 4;
      const r = pixels[idx];
      const g = pixels[idx + 1];
      const b = pixels[idx + 2];
      total++;
      if (
        r > 65 &&
        g > 30 &&
        b > 15 &&
        r > g &&
        r > b &&
        Math.max(r, g, b) - Math.min(r, g, b) > 12 &&
        Math.abs(r - g) > 10
      ) {
        skinCount++;
      }
    }
  }
  const skinRatio = total > 0 ? skinCount / total : 0;
  return { detected: skinRatio >= 0.10, skinRatio };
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
  if (mean < 35) return "Frame is too dark. Increase the lighting and retake.";
  if (mean > 230)
    return "Frame is overexposed. Reduce the lighting and retake.";
  if (Math.sqrt(squares / count - mean * mean) < 10)
    return "Frame has too little contrast. Reposition your face and retake.";
  return "";
}

export function frameMetrics(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
) {
  if (width < 10 || height < 10) return { mean: 0, std: 0, quality: 0 };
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
  const variance = Math.max(0, squares / count - mean * mean);
  const std = Math.sqrt(variance);
  const brightnessScore = Math.max(0, 100 - Math.abs(mean - 128) * 0.8);
  const contrastScore = Math.min(100, std * 2.5);
  const quality = Math.min(
    99,
    Math.max(10, Math.round(brightnessScore * 0.4 + contrastScore * 0.6)),
  );
  return { mean, std, quality };
}

export function PalmCamera({
  mock,
  onCapture,
  autoCapture = false,
  autoStart = false,
  targetFrames = 50,
  currentCount = 0,
  purpose = "enrollment",
}: {
  mock: boolean;
  onCapture: (v: Capture) => void;
  autoCapture?: boolean;
  autoStart?: boolean;
  targetFrames?: number;
  currentCount?: number;
  purpose?: "enrollment" | "payment";
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const seq = useRef(0);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selected, setSelected] = useState("");
  const [live, setLive] = useState(false);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [autoMode, setAutoMode] = useState(autoCapture);
  const [liveQuality, setLiveQuality] = useState<number | null>(null);
  const [palmInFrame, setPalmInFrame] = useState(false);
  const [flashActive, setFlashActive] = useState(false);
  const [simulating, setSimulating] = useState(false);

  const lastCaptureTime = useRef(0);
  const isCapturingFrame = useRef(false);
  const stableTicks = useRef(0);

  const release = useCallback(() => {
    seq.current++;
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
    stableTicks.current = 0;
  }, [release]);

  useEffect(() => {
    const media = navigator.mediaDevices;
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
      release();
    };
  }, [release]);

  useEffect(() => {
    if (autoStart && !live && !pending && !stream.current && (purpose === "payment" || currentCount === undefined || currentCount < targetFrames)) {
      void start();
    }
  }, [autoStart, live, pending, currentCount, targetFrames, purpose]);

  async function start() {
    stop();
    const ticket = seq.current;
    setPending(true);
    setError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw new Error(
          "Camera access requires HTTPS or localhost and a supported browser.",
        );
      const media = await navigator.mediaDevices.getUserMedia({
        video: selected
          ? { deviceId: { exact: selected } }
          : { width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      });
      if (ticket !== seq.current) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = media;
      const track = media.getVideoTracks()[0];
      track.onended = () => {
        stop();
        setError(
          "Camera disconnected. Reconnect it and start the preview again.",
        );
      };
      if (video.current) {
        video.current.srcObject = media;
        await video.current.play();
      }
      if (ticket !== seq.current) return;
      setLive(true);
      setPending(false);
      setDevices(
        (await navigator.mediaDevices.enumerateDevices()).filter(
          (d) => d.kind === "videoinput",
        ),
      );
    } catch (e) {
      if (ticket !== seq.current) return;
      stop();
      const err = e as Error;
      setError(
        err.name === "NotAllowedError"
          ? "Camera permission denied. Allow camera access in your browser and retry."
          : err.name === "NotFoundError" || err.name === "OverconstrainedError"
            ? "No camera detected. Connect a camera or choose another device."
            : err.name === "NotReadableError"
              ? "Camera unavailable or in use. Close other camera apps and retry."
              : err.message,
      );
    }
  }

  function capture() {
    try {
      const v = video.current;
      if (!v?.videoWidth) throw new Error("Wait for a camera frame and retry.");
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
      const image = c.toDataURL("image/jpeg", 0.75);
      if (!autoMode) {
        stop();
      }
      onCapture({
        source: "browser-rgb",
        image,
        sampleId: crypto.randomUUID(),
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Automatic multi-frame capture interval
  useEffect(() => {
    if (!live || !ready || !autoMode) return;

    const interval = setInterval(() => {
      if (purpose !== "payment" && currentCount >= targetFrames) {
        stop();
        return;
      }
      if (isCapturingFrame.current) return;
      const now = Date.now();
      if (now - lastCaptureTime.current < 350) return;

      const v = video.current;
      if (!v || !v.videoWidth || v.readyState < 2) return;

      try {
        isCapturingFrame.current = true;
        const c = document.createElement("canvas");
        const ratio = Math.min(1, 480 / v.videoWidth);
        c.width = Math.round(v.videoWidth * ratio);
        c.height = Math.round(v.videoHeight * ratio);
        const ctx = c.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(v, 0, 0, c.width, c.height);
        const imgData = ctx.getImageData(0, 0, c.width, c.height);

        // Client-side face presence check inside center guide box
        const pd = detectPalmPresence(imgData.data, c.width, c.height);
        setPalmInFrame(pd.detected);

        if (!pd.detected) {
          stableTicks.current = 0;
          setLiveQuality(null);
          return;
        }

        stableTicks.current++;

        const fb = frameFeedback(imgData.data, c.width, c.height);
        if (fb) {
          setError(fb);
          setLiveQuality(null);
          return;
        }

        const m = frameMetrics(imgData.data, c.width, c.height);
        setLiveQuality(m.quality);
        setError("");

        const minInterval = purpose === "payment" ? 400 : 280;
        if (now - lastCaptureTime.current < minInterval) return;

        // Require at least 2 consecutive frames of face presence before auto-capturing
        if (stableTicks.current >= 2 && m.quality >= 40) {
          lastCaptureTime.current = now;
          const image = c.toDataURL("image/jpeg", 0.72);
          setFlashActive(true);
          setTimeout(() => setFlashActive(false), 150);

          onCapture({
            source: "browser-rgb",
            image,
            sampleId: crypto.randomUUID(),
          });
        }
      } catch {
        // Ignored during stream fluctuations
      } finally {
        isCapturingFrame.current = false;
      }
    }, 250);

    return () => clearInterval(interval);
  }, [live, ready, autoMode, currentCount, targetFrames, onCapture, stop]);

  // Mock burst simulation
  async function simulateBurst() {
    setSimulating(true);
    for (let i = currentCount; i < targetFrames; i++) {
      onCapture({ source: "fixture", sampleId: crypto.randomUUID() });
      await new Promise((r) => setTimeout(r, 200));
    }
    setSimulating(false);
  }

  return (
    <div className="stack">
      <div className="panel-title">
        <div>
          <h2>{purpose === "payment" ? "Biometric Face Scanner" : "Camera preview"}</h2>
          <span className="pill">{purpose === "payment" ? "Live Identification" : "Development camera · RGB"}</span>
        </div>
        {autoCapture && (
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.85rem", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={autoMode}
              onChange={(e) => setAutoMode(e.target.checked)}
            />
            {purpose === "payment" ? "Auto-detect face" : "Auto-capture samples"}
          </label>
        )}
      </div>

      {autoCapture && (
        <div style={{
          background: purpose === "payment"
            ? palmInFrame ? "#f0fdf4" : "#fffbeb"
            : "#f1f5f9",
          border: purpose === "payment"
            ? palmInFrame ? "1px solid #bbf7d0" : "1px solid #fde68a"
            : undefined,
          color: purpose === "payment"
            ? palmInFrame ? "#166534" : "#92400e"
            : "inherit",
          padding: "0.75rem 1rem",
          borderRadius: "0.5rem",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: "0.85rem"
        }}>
          <div>
            {purpose === "payment" ? (
              <span style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 600 }}>
                <span
                  style={{
                    display: "inline-block",
                    width: "8px",
                    height: "8px",
                    borderRadius: "50%",
                    background: palmInFrame ? "#16a34a" : "#f59e0b",
                  }}
                />
                {palmInFrame
                  ? "Face detected • Auto-scanning customer"
                  : "Position face inside the center oval guide"}
              </span>
            ) : (
              <span><strong>Face Samples:</strong> {currentCount} / {targetFrames} collected</span>
            )}
          </div>
          {liveQuality !== null && (
            <div style={{ color: liveQuality > 65 ? "#16a34a" : "#f59e0b", fontWeight: 600 }}>
              Live Quality: {liveQuality}%
            </div>
          )}
        </div>
      )}

      <label className="field">
        Camera source
        <select
          value={selected}
          onChange={(e) => {
            stop();
            setSelected(e.target.value);
          }}
        >
          <option value="">Default camera</option>
          {devices
            .filter((d) => d.deviceId)
            .map((d, i) => (
              <option key={`cam-${d.deviceId}-${i}`} value={d.deviceId}>
                {d.label || "Camera " + (i + 1)}
              </option>
            ))}
        </select>
      </label>

      <div className="camera-stage">
        <video
          ref={video}
          autoPlay
          playsInline
          muted
          onLoadedData={() => setReady(true)}
          aria-label="Live camera preview"
        />
        <div
          className="guide face-oval-guide"
          style={{
            borderRadius: "50% / 60%",
            borderColor: flashActive
              ? "#14b8a6"
              : palmInFrame
                ? "#10b981"
                : "rgba(203, 213, 225, 0.7)",
            boxShadow: flashActive
              ? "0 0 24px #14b8a6"
              : palmInFrame
                ? "0 0 20px rgba(16, 185, 129, 0.45)"
                : undefined,
            transition: "all 0.15s ease",
          }}
        >
          <span />
          <span />
          <span />
          <span />
          {!live && <ScanFace size={52} strokeWidth={1.2} />}
        </div>
        <small>
          {live
            ? autoMode
              ? purpose === "payment"
                ? palmInFrame
                  ? "Face recognized in guide — verifying ArcFace biometrics..."
                  : "Position your face inside the center oval"
                : `Auto-capturing samples (${currentCount}/${targetFrames}) — ${
                    currentCount < Math.round(targetFrames * 0.35)
                      ? "Look directly forward"
                      : currentCount < Math.round(targetFrames * 0.7)
                        ? "Turn head slightly to your left"
                        : "Turn head slightly to your right"
                  }`
              : "Position your face within the guide"
            : "Preview stopped"}
        </small>
      </div>

      <p className="hint">
        Keep your face upright, centered, and well-lit. ArcFace facial landmark
        alignment (eyes, nose, mouth) operates automatically on live camera feed.
      </p>

      {error && <Failure error={error} />}

      <div className="actions">
        {live ? (
          <>
            <Button onClick={capture} disabled={!ready}>
              <Camera size={16} />
              Capture image
            </Button>
            <Button variant="outline" onClick={stop}>
              <VideoOff size={16} />
              Stop preview
            </Button>
          </>
        ) : (
          <Button onClick={start} disabled={pending}>
            <Camera size={16} />
            {pending ? "Requesting camera…" : "Start camera"}
          </Button>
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
          <ScanFace size={52} strokeWidth={1} />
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
            : "Frame exposure, contrast and resolution passed the local precheck."}
      </p>
    </div>
  );
}

export const FaceCamera = PalmCamera;
