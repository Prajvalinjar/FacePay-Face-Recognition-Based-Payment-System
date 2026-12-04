"use client";
import React, { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ScanLine, Camera, Cpu } from "lucide-react";
import { z } from "zod";
import { PalmCamera, type CameraErrorCode, type CameraTelemetry } from "./palm-camera";
import { api } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Failure, Loading, Empty } from "@/components/ui/common";
import type { Capture } from "@/types";

export function CaptureStation({
  mock,
  deviceId,
  onCapture,
  autoCapture = false,
  autoStart = false,
  targetFrames = 50,
  currentCount = 0,
  purpose = "enrollment",
  initialStream = null,
  browserOnly = false,
  onCameraStateChange,
  onTelemetryChange,
}: {
  mock: boolean;
  deviceId?: string;
  onCapture: (sample: Capture) => void;
  autoCapture?: boolean;
  autoStart?: boolean;
  targetFrames?: number;
  currentCount?: number;
  purpose?: "enrollment" | "payment";
  initialStream?: MediaStream | null;
  browserOnly?: boolean;
  onCameraStateChange?: (state: {
    status: "idle" | "requesting" | "ready" | "error";
    code?: CameraErrorCode;
    message?: string;
  }) => void;
  onTelemetryChange?: (telemetry: CameraTelemetry) => void;
}) {
  const [source, setSource] = useState<"scanner" | "browser">("browser");

  if (mock || browserOnly) {
    return (
      <PalmCamera
        mock
        onCapture={onCapture}
        autoCapture={autoCapture}
        autoStart={autoStart}
        targetFrames={targetFrames}
        currentCount={currentCount}
        purpose={purpose}
        initialStream={initialStream}
        onCameraStateChange={onCameraStateChange}
        onTelemetryChange={onTelemetryChange}
      />
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      {/* Capture Method Controls Section */}
      <div
        style={{
          background: "#F8FAFC",
          border: "1px solid #E2E8F0",
          borderRadius: "12px",
          padding: "12px 14px",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <span style={{ fontSize: "0.8rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "#64748B" }}>
            Capture Method
          </span>
          <div className="capture-method-segmented" role="radiogroup" aria-label="Select capture method">
            <button
              type="button"
              role="radio"
              aria-checked={source === "browser"}
              className={`capture-method-btn ${source === "browser" ? "active" : ""}`}
              onClick={() => setSource("browser")}
            >
              <Camera size={14} style={{ color: source === "browser" ? "#0DB7A8" : "#64748B" }} />
              <span>Webcam RGB Camera</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={source === "scanner"}
              className={`capture-method-btn ${source === "scanner" ? "active" : ""}`}
              onClick={() => setSource("scanner")}
            >
              <ScanLine size={14} style={{ color: source === "scanner" ? "#0DB7A8" : "#64748B" }} />
              <span>Registered Face Scanner</span>
            </button>
          </div>
        </div>
        <p style={{ margin: 0, fontSize: "0.78rem", color: "#64748B" }}>
          {source === "browser"
            ? "Live browser front camera with sub-150ms facial liveness and quality precheck."
            : "Dedicated external biometric scanner hardware connected via FacePay driver."}
        </p>
      </div>

      {source === "browser" ? (
        <PalmCamera
          mock={false}
          onCapture={onCapture}
          autoCapture={autoCapture}
          autoStart={autoStart}
          targetFrames={targetFrames}
          currentCount={currentCount}
          purpose={purpose}
          initialStream={initialStream}
          onCameraStateChange={onCameraStateChange}
          onTelemetryChange={onTelemetryChange}
        />
      ) : (
        <ConnectedScanner deviceId={deviceId} onCapture={onCapture} />
      )}
    </div>
  );
}

function ConnectedScanner({
  deviceId,
  onCapture,
}: {
  deviceId?: string;
  onCapture: (sample: Capture) => void;
}) {
  const [picked, setPicked] = useState("");
  const devices = useQuery({
    queryKey: ["scanners"],
    queryFn: api.scanners,
    refetchInterval: 5000,
  });

  const rawScanners = devices.data?.filter((s) => !deviceId || s.id === deviceId) ?? [];
  const scanners = Array.from(new Map(rawScanners.map((s) => [s.id, s])).values());
  const selected = scanners.find((s) => s.id === picked) ?? scanners[0];

  const capture = useMutation({
    mutationFn: async () =>
      z
        .object({
          sampleId: z.uuid(),
          source: z.literal("nir-device"),
          captureId: z.string().min(1),
        })
        .parse(await api.scan(selected.id)),
    onSuccess: onCapture,
  });

  if (devices.isPending) return <Loading label="Checking connected scanners…" />;
  if (devices.error) return <Failure error={devices.error} retry={() => devices.refetch()} />;
  if (!selected) return <Empty>No registered face scanner is currently detected.</Empty>;

  return (
    <div className="face-enrollment-terminal" style={{ padding: "1.25rem" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.85rem", fontWeight: 700, color: "#11182D" }}>
          Connected Hardware Scanner
          <select
            disabled={capture.isPending}
            value={selected.id}
            onChange={(e) => setPicked(e.target.value)}
            className="lens-select-field"
            style={{ width: "100%", padding: "8px 12px" }}
          >
            {scanners.map((s, idx) => (
              <option key={`scan-dev-${s.id}-${idx}`} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <p style={{ margin: 0, fontSize: "0.82rem", color: "#64748B" }}>
          {selected.ready
            ? "Scanner hardware ready. Stand in front of the optical sensor."
            : selected.message || "Waiting for scanner readiness..."}
        </p>
        <button
          type="button"
          className="btn-capture-teal"
          disabled={!selected.ready || capture.isPending}
          onClick={() => capture.mutate()}
          style={{ width: "fit-content", marginTop: "6px" }}
        >
          <ScanLine size={16} />
          <span>{capture.isPending ? "Acquiring Scanner Sample..." : "Scan Face Hardware"}</span>
        </button>
      </div>
    </div>
  );
}
