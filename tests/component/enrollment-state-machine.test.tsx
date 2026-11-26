// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Enrollment } from "@/features/enrollment/enrollment";
import { api } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { Person } from "@/types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

const verifiedCustomer: Person = {
  id: "USR-MOBILE-NEW",
  name: "New Mobile User",
  email: "new.mobile@facepay.local",
  role: "user",
  phone: "+919876543210",
  email_verified: true,
  phone_verified: false,
  privacy_notice_accepted: true,
  identity_verified: true,
  identity_verification_level: "self_id_proofed",
  payment_eligible: false,
  has_active_biometric: false,
  biometric_canonical_status: "NOT_ENROLLED",
  biometric_label: "Enroll Your Face",
};

function makeFakeStream() {
  const stopFn = vi.fn();
  const track = {
    kind: "video",
    readyState: "live",
    stop: stopFn,
    onended: null as (() => void) | null,
  } as unknown as MediaStreamTrack;
  const stream = {
    getTracks: () => [track],
    getVideoTracks: () => [track],
    getAudioTracks: () => [],
  } as unknown as MediaStream;
  return { stream, track, stopFn };
}

function renderEnrollment() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Enrollment mock={false} me={verifiedCustomer} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    configurable: true,
    value: vi.fn().mockResolvedValue(undefined),
  });
  Object.defineProperty(HTMLMediaElement.prototype, "srcObject", {
    configurable: true,
    writable: true,
    value: null,
  });
  Object.defineProperty(window, "isSecureContext", {
    configurable: true,
    value: true,
  });
  vi.spyOn(api, "session").mockResolvedValue(verifiedCustomer);
  vi.spyOn(api, "biometricStatus").mockResolvedValue({
    canonical_status: "NOT_ENROLLED",
    display_label: "Enroll Your Face",
    payment_eligible: false,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Enrollment mobile camera & state machine", () => {
  it("requests front video-only camera first, starts session, transitions IDLE -> CAPTURING, and cleans up on cancel", async () => {
    const { stream, stopFn } = makeFakeStream();
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });
    const startSpy = vi.spyOn(api, "start").mockResolvedValue({
      id: "ENR-MOBILE-01",
      status: "capturing",
      required: 25,
      count: 0,
      challenge_nonce: "nonce-123",
    });
    const cancelSpy = vi.spyOn(api, "cancelEnrollment").mockResolvedValue({
      id: "ENR-MOBILE-01",
      status: "cancelled",
      required: 25,
      count: 0,
    });

    renderEnrollment();
    expect(screen.getByTestId("enrollment-state-badge").textContent).toBe("Ready");

    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /Start enrollment/i }));

    await waitFor(() => {
      expect(screen.getByLabelText("Live camera preview")).toBeTruthy();
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
    });
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("enrollment-state-badge").textContent).toBe("Live Capture");

    fireEvent.click(screen.getByRole("button", { name: /Cancel Enrollment/i }));
    await waitFor(() => {
      expect(screen.getByTestId("enrollment-state-badge").textContent).toBe("Cancelled");
    });
    expect(stopFn).toHaveBeenCalled();
    expect(cancelSpy).toHaveBeenCalledWith("ENR-MOBILE-01");

    fireEvent.click(screen.getByRole("button", { name: /Start New Enrollment/i }));
    expect(screen.getByTestId("enrollment-state-badge").textContent).toBe("Ready");
  });

  it("blocks insecure non-localhost HTTP with CAMERA_HTTPS_REQUIRED before calling backend", async () => {
    Object.defineProperty(window, "isSecureContext", {
      configurable: true,
      value: false,
    });
    const origLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...origLocation, hostname: "192.168.1.50" },
    });
    const startSpy = vi.spyOn(api, "start");

    try {
      renderEnrollment();
      fireEvent.click(screen.getByRole("checkbox"));
      fireEvent.click(screen.getByRole("button", { name: /Start enrollment/i }));

      const panel = await screen.findByTestId("enrollment-error-panel");
      expect(panel.getAttribute("data-error-source")).toBe("camera");
      expect(panel.getAttribute("data-error-code")).toBe("CAMERA_HTTPS_REQUIRED");
      expect(startSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: origLocation,
      });
    }
  });

  it("maps NotAllowedError, NotFoundError, NotReadableError and retries OverconstrainedError with simpler constraints", async () => {
    const startSpy = vi.spyOn(api, "start");

    // NotAllowedError -> CAMERA_PERMISSION_DENIED
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(Object.assign(new Error("Denied"), { name: "NotAllowedError" })),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });
    renderEnrollment();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /Start enrollment/i }));

    let panel = await screen.findByTestId("enrollment-error-panel");
    expect(panel.getAttribute("data-error-code")).toBe("CAMERA_PERMISSION_DENIED");
    expect(startSpy).not.toHaveBeenCalled();

    cleanup();

    // NotFoundError -> CAMERA_NOT_FOUND
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(Object.assign(new Error("Missing"), { name: "NotFoundError" })),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });
    renderEnrollment();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /Start enrollment/i }));
    panel = await screen.findByTestId("enrollment-error-panel");
    expect(panel.getAttribute("data-error-code")).toBe("CAMERA_NOT_FOUND");
    expect(startSpy).not.toHaveBeenCalled();

    cleanup();

    // NotReadableError -> CAMERA_IN_USE
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(Object.assign(new Error("Busy"), { name: "NotReadableError" })),
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });
    renderEnrollment();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /Start enrollment/i }));
    panel = await screen.findByTestId("enrollment-error-panel");
    expect(panel.getAttribute("data-error-code")).toBe("CAMERA_IN_USE");
    expect(startSpy).not.toHaveBeenCalled();

    cleanup();

    // OverconstrainedError -> retries simpler video constraints & succeeds
    const { stream } = makeFakeStream();
    const fallbackGetUserMedia = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("Overconstrained"), { name: "OverconstrainedError" }))
      .mockResolvedValueOnce(stream);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: fallbackGetUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });
    startSpy.mockResolvedValue({
      id: "ENR-FALLBACK-02",
      status: "capturing",
      required: 25,
      count: 0,
      challenge_nonce: "nonce-fallback",
    });

    renderEnrollment();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /Start enrollment/i }));

    await waitFor(() => {
      expect(screen.getByTestId("enrollment-state-badge").textContent).toBe("Live Capture");
    });
    expect(fallbackGetUserMedia).toHaveBeenCalledTimes(2);
    expect(fallbackGetUserMedia).toHaveBeenNthCalledWith(2, {
      audio: false,
      video: { facingMode: "user" },
    });
  });

  it("stops acquired camera tracks immediately if backend /enrollment/start fails and retries cleanly", async () => {
    const first = makeFakeStream();
    const second = makeFakeStream();
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(first.stream)
      .mockResolvedValueOnce(second.stream);

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([]),
      },
    });

    const startSpy = vi
      .spyOn(api, "start")
      .mockRejectedValueOnce(
        new ApiError(
          500,
          "Could not start the enrollment session due to a database error.",
          "ENROLLMENT_SESSION_FAILED",
          "req-corr-999",
        ),
      )
      .mockResolvedValueOnce({
        id: "ENR-RETRY-OK",
        status: "capturing",
        required: 25,
        count: 0,
        challenge_nonce: "nonce-ok",
      });

    renderEnrollment();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /Start enrollment/i }));

    const panel = await screen.findByTestId("enrollment-error-panel");
    expect(panel.getAttribute("data-error-source")).toBe("backend");
    expect(panel.getAttribute("data-error-code")).toBe("ENROLLMENT_SESSION_FAILED");
    expect(panel.textContent).toContain("req-corr-999");
    expect(panel.textContent).not.toContain("Internal server error");
    expect(first.stopFn).toHaveBeenCalled();

    // Retry works directly without browser refresh
    fireEvent.click(screen.getByRole("button", { name: /Try Again/i }));
    await waitFor(() => {
      expect(screen.getByTestId("enrollment-state-badge").textContent).toBe("Live Capture");
    });
    expect(startSpy).toHaveBeenCalledTimes(2);
  });
});
