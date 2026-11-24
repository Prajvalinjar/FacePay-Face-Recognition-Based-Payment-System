// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PalmCamera, frameFeedback } from "@/components/camera/palm-camera";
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
  fireEvent.click(screen.getByRole("button", { name: "Start camera" }));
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
  fireEvent.click(screen.getByText("Start camera"));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "No camera detected",
  );
});
