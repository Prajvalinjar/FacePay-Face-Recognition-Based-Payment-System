"use client";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ScanLine } from "lucide-react";
import { z } from "zod";
import { PalmCamera, type CameraErrorCode } from "./palm-camera";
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
  onCameraStateChange,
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
  onCameraStateChange?: (state: {
    status: "idle" | "requesting" | "ready" | "error";
    code?: CameraErrorCode;
    message?: string;
  }) => void;
}) {
  const [source, setSource] = useState<"scanner" | "browser">("browser");
  if (mock)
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
      />
    );
  return (
    <div className="stack">
      <label className="field">
        Capture method
        <select
          value={source}
          onChange={(e) =>
            setSource(e.target.value === "scanner" ? "scanner" : "browser")
          }
        >
          <option value="scanner">Registered Face scanner</option>
          <option value="browser">Webcam RGB camera</option>
        </select>
      </label>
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
  const rawScanners =
    devices.data?.filter((s) => !deviceId || s.id === deviceId) ?? [];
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
  if (devices.isPending)
    return <Loading label="Checking connected scanners…" />;
  if (devices.error)
    return <Failure error={devices.error} retry={() => devices.refetch()} />;
  if (!selected)
    return <Empty>No face scanner is available for this workspace.</Empty>;
  return (
    <div className="stack">
      <label className="field">
        Connected scanner
        <select
          disabled={capture.isPending}
          value={selected.id}
          onChange={(e) => setPicked(e.target.value)}
        >
          {scanners.map((s, idx) => (
            <option key={`scan-dev-${s.id}-${idx}`} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <p role="status">
        {selected.ready
          ? "Scanner ready. Position your face inside the camera guide."
          : selected.message || "Waiting for scanner readiness."}
      </p>
      <Button
        disabled={!selected.ready || capture.isPending}
        onClick={() => capture.mutate()}
      >
        <ScanLine size={17} />
        {capture.isPending ? "Acquiring sample…" : "Capture with face scanner"}
      </Button>
      {capture.error && <Failure error={capture.error} />}
    </div>
  );
}
