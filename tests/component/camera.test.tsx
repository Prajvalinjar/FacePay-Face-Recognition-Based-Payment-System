// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PalmCamera, frameFeedback } from "@/components/camera/palm-camera";
import { BiometricCameraScanner } from "@/components/camera/biometric-camera-scanner";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("explains denied camera permission and allows retry", async () => {
  const getUserMedia = vi
    .fn()
    .mockRejectedValue(new DOMException("denied", "NotAllowedError"));
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia, enumerateDevices: async () => [] },
  });
  render(<PalmCamera mock={false} onCapture={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Start Camera" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Camera permission denied",
  );
  expect(screen.queryByText("Use simulated sample")).toBeNull();
});
it("emits an explicit fixture without camera data", () => {
  const capture = vi.fn();
  render(<PalmCamera mock onCapture={capture} />);
  fireEvent.click(screen.getByText("Use simulated sample"));
  expect(capture).toHaveBeenCalledWith({
    sampleId: expect.any(String),
    source: "fixture",
  });
});
it("rejects unsuitable framing conditions", () => {
  expect(frameFeedback(new Uint8ClampedArray(1024), 640, 480)).toContain(
    "dark",
  );
  expect(
    frameFeedback(new Uint8ClampedArray(1024).fill(255), 640, 480),
  ).toContain("overexposed");
  expect(
    frameFeedback(new Uint8ClampedArray(1024).fill(128), 640, 480),
  ).toContain("contrast");
  expect(frameFeedback(new Uint8ClampedArray(1024), 100, 80)).toContain(
    "Resolution",
  );
});
it("describes missing hardware", async () => {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async () => {
        throw new DOMException("Missing", "NotFoundError");
      },
      enumerateDevices: async () => [],
    },
  });
  render(<PalmCamera mock={false} onCapture={vi.fn()} />);
  fireEvent.click(screen.getByText("Start Camera"));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "No camera detected",
  );
});

it("keeps BiometricCameraScanner stream alive without restarting on re-renders or hint updates", async () => {
  const stopTrack = vi.fn();
  const fakeStream = {
    getVideoTracks: () => [{ readyState: "live", stop: stopTrack, onended: null }],
    getTracks: () => [{ readyState: "live", stop: stopTrack, onended: null }],
  } as unknown as MediaStream;
  const getUserMedia = vi.fn().mockResolvedValue(fakeStream);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia, enumerateDevices: async () => [] },
  });
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    configurable: true,
    value: vi.fn().mockResolvedValue(undefined),
  });
  Object.defineProperty(HTMLMediaElement.prototype, "readyState", {
    configurable: true,
    get: () => 2,
  });
  Object.defineProperty(HTMLMediaElement.prototype, "videoWidth", {
    configurable: true,
    get: () => 1280,
  });
  Object.defineProperty(HTMLMediaElement.prototype, "videoHeight", {
    configurable: true,
    get: () => 720,
  });

  const { rerender, unmount } = render(
    <BiometricCameraScanner
      isActive={true}
      isScanning={false}
      liveHint="Scan customer face"
      onCaptureFrame={vi.fn()}
    />,
  );
  await waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(1));

  // Re-render with new callback identities, scanning state, and liveHint updates
  rerender(
    <BiometricCameraScanner
      isActive={true}
      isScanning={true}
      liveHint="Face Matched · Perform nod"
      onCaptureFrame={() => {}}
    />,
  );
  rerender(
    <BiometricCameraScanner
      isActive={true}
      isScanning={false}
      liveHint="Retry gentle head turn"
      onCaptureFrame={() => {}}
    />,
  );

  expect(getUserMedia).toHaveBeenCalledTimes(1);
  expect(stopTrack).not.toHaveBeenCalled();

  unmount();
  expect(stopTrack).toHaveBeenCalledTimes(1);
});
