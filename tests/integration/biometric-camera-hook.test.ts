import { describe, it, expect } from "vitest";
import {
  evaluateFrameQuality,
  mapCameraError,
  isLocalHostname,
} from "@/components/camera/use-biometric-camera";

describe("Biometric Camera Quality & Error Handling Engine", () => {
  describe("isLocalHostname", () => {
    it("allows standard localhost and loopback hosts", () => {
      expect(isLocalHostname("localhost")).toBe(true);
      expect(isLocalHostname("127.0.0.1")).toBe(true);
      expect(isLocalHostname("[::1]")).toBe(true);
      expect(isLocalHostname("store.local")).toBe(true);
    });

    it("rejects non-local unencrypted hosts", () => {
      expect(isLocalHostname("example.com")).toBe(false);
      expect(isLocalHostname("192.168.1.50")).toBe(false);
    });
  });

  describe("evaluateFrameQuality", () => {
    it("rejects low resolution frames", () => {
      const pixels = new Uint8ClampedArray(200 * 150 * 4);
      const res = evaluateFrameQuality(pixels, 200, 150);
      expect(res.isAcceptable).toBe(false);
      expect(res.guidance).toContain("resolution too low");
    });

    it("detects underexposure / dark frames", () => {
      const width = 640;
      const height = 480;
      const pixels = new Uint8ClampedArray(width * height * 4);
      // Fill with very dark pixels (brightness ~ 15)
      pixels.fill(15);
      const res = evaluateFrameQuality(pixels, width, height);
      expect(res.isAcceptable).toBe(false);
      expect(res.guidance).toContain("too dark");
    });

    it("detects overexposure / glare frames", () => {
      const width = 640;
      const height = 480;
      const pixels = new Uint8ClampedArray(width * height * 4);
      // Fill with white glare pixels (brightness ~ 240)
      pixels.fill(240);
      const res = evaluateFrameQuality(pixels, width, height);
      expect(res.isAcceptable).toBe(false);
      expect(res.guidance).toContain("High glare or overexposure");
    });

    it("accepts balanced illuminated frames with gradients", () => {
      const width = 640;
      const height = 480;
      const pixels = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const idx = (y * width + x) * 4;
          const val = 100 + ((x + y) % 60);
          pixels[idx] = val;     // R
          pixels[idx + 1] = val; // G
          pixels[idx + 2] = val; // B
          pixels[idx + 3] = 255; // A
        }
      }
      const res = evaluateFrameQuality(pixels, width, height);
      expect(res.isAcceptable).toBe(true);
      expect(res.guidance).toBeNull();
      expect(res.score).toBeGreaterThan(50);
    });
  });

  describe("mapCameraError", () => {
    it("maps permission errors with actionable guidance", () => {
      const err = { name: "NotAllowedError", message: "Permission denied" };
      expect(mapCameraError(err)).toContain("Camera permission was denied");
    });

    it("maps not found errors", () => {
      const err = { name: "NotFoundError", message: "No device" };
      expect(mapCameraError(err)).toContain("No camera device was detected");
    });

    it("maps busy camera errors", () => {
      const err = { name: "NotReadableError", message: "Device in use" };
      expect(mapCameraError(err)).toContain("in use by another application");
    });

    it("maps security / HTTPS errors", () => {
      const err = { name: "SecurityError", message: "Insecure" };
      expect(mapCameraError(err)).toContain("requires HTTPS or localhost");
    });
  });
});
