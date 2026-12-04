// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { PaymentAudioProvider } from "@/context/payment-audio-context";

vi.mock("@/components/camera/biometric-camera-scanner", () => ({
  BiometricCameraScanner: ({
    isActive,
    liveHint,
    scanResetToken,
    onCaptureFrame,
  }: {
    isActive: boolean;
    liveHint?: string | null;
    scanResetToken?: string | null;
    onCaptureFrame: (capture: { source: "browser-rgb"; image: string; sampleId: string }, frames?: string[]) => void;
  }) => (
    <div data-testid="mock-biometric-scanner" data-active={String(isActive)} data-reset-token={scanResetToken ?? ""}>
      {liveHint ? <div data-testid="scanner-live-hint">{liveHint}</div> : null}
      <button
        type="button"
        onClick={() =>
          onCaptureFrame(
            {
              source: "browser-rgb",
              image: "data:image/jpeg;base64,fakehero",
              sampleId: "smp-test-1",
            },
            ["data:image/jpeg;base64,frame1", "data:image/jpeg;base64,frame2", "data:image/jpeg;base64,fakehero"],
          )
        }
      >
        Trigger Mock Scan
      </button>
    </div>
  ),
}));

import { PaymentTerminalFeature } from "@/features/payment/payment-terminal";

function renderTerminal() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PaymentAudioProvider>
        <PaymentTerminalFeature mock={false} />
      </PaymentAudioProvider>
    </QueryClientProvider>,
  );
}

function mockReadyDeviceAndPayment(initialNonce = "nonce-init-1") {
  vi.spyOn(api, "merchantDevices").mockResolvedValue({
    stores: [{ id: "STR-1", name: "Fast Store", status: "Active" }],
    devices: [
      {
        id: "DEV-FAST-1",
        store_id: "STR-1",
        store_name: "Fast Store",
        name: "Counter 1",
        device_type: "browser-rgb",
        status: "Active",
        ready: true,
        message: "Ready",
      },
    ],
  });
  vi.spyOn(api, "createPayment").mockResolvedValue({
    id: "PAY-UI-1",
    store_id: "STR-1",
    device_id: "DEV-FAST-1",
    merchant_user_id: "USR-M-1",
    amount_paise: 25000,
    amount_rupees: 250,
    status: "AWAITING_SCAN",
    challenge_nonce: initialNonce,
    expires_at: new Date(Date.now() + 120_000).toISOString(),
    created_at: new Date().toISOString(),
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Fast Payment Terminal Spoof Feedback & Error Distinction", () => {
  it("immediately stops scan on SPOOF_DETECTED, displays red warning card, and resets cleanly on Try Again", async () => {
    mockReadyDeviceAndPayment("nonce-spoof-1");
    const scanSpy = vi.spyOn(api, "scanPayment").mockResolvedValueOnce({
      id: "PAY-UI-1",
      store_id: "STR-1",
      device_id: "DEV-FAST-1",
      merchant_user_id: "USR-M-1",
      amount_paise: 25000,
      amount_rupees: 250,
      status: "FAILED",
      failure_reason: "SPOOF_DETECTED: Photo or screen detected (SCREEN). Please use your real face.",
      liveness_status: "SPOOF_DETECTED",
      attack_type: "SCREEN",
      liveness_score: 0.03,
      challenge_nonce: "nonce-rotated-2",
      expires_at: new Date(Date.now() + 120_000).toISOString(),
      created_at: new Date().toISOString(),
    });

    renderTerminal();
    const startBtn = await screen.findByRole("button", { name: /Request Contactless Payment/i });
    await waitFor(() => expect((startBtn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(startBtn);

    const triggerBtn = await screen.findByRole("button", { name: /Trigger Mock Scan/i });
    fireEvent.click(triggerBtn);

    await waitFor(() => expect(scanSpy).toHaveBeenCalledTimes(1));

    const failedCard = await screen.findByTestId("payment-failed-card");
    expect(failedCard.textContent).toContain("⚠️ Spoof Detected — Verification Failed");
    expect(failedCard.textContent).toContain("Photo or screen detected. Please use your real face.");
    expect(screen.queryByTestId("mock-biometric-scanner")).toBeNull();

    const tryAgainBtn = screen.getByRole("button", { name: /Try Again/i });
    fireEvent.click(tryAgainBtn);

    const reopenedScanner = await screen.findByTestId("mock-biometric-scanner");
    expect(reopenedScanner.getAttribute("data-reset-token")).toBe("nonce-rotated-2");
    expect(screen.queryByTestId("payment-failed-card")).toBeNull();
  });

  it("distinguishes UNKNOWN_USER and NO_FACE from SPOOF_DETECTED", async () => {
    mockReadyDeviceAndPayment("nonce-unk-1");
    const scanSpy = vi
      .spyOn(api, "scanPayment")
      .mockResolvedValueOnce({
        id: "PAY-UI-1",
        store_id: "STR-1",
        device_id: "DEV-FAST-1",
        merchant_user_id: "USR-M-1",
        amount_paise: 25000,
        amount_rupees: 250,
        status: "FAILED",
        failure_reason: "UNKNOWN_USER: Face not recognized or confidence below threshold",
        liveness_status: "LIVE",
        attack_type: "NONE",
        liveness_score: 0.97,
        challenge_nonce: "nonce-unk-2",
        expires_at: new Date(Date.now() + 120_000).toISOString(),
        created_at: new Date().toISOString(),
      })
      .mockResolvedValueOnce({
        id: "PAY-UI-1",
        store_id: "STR-1",
        device_id: "DEV-FAST-1",
        merchant_user_id: "USR-M-1",
        amount_paise: 25000,
        amount_rupees: 250,
        status: "FAILED",
        failure_reason: "NO_FACE: Position face within camera guide.",
        liveness_status: "INCONCLUSIVE",
        attack_type: "NONE",
        liveness_score: 0.0,
        challenge_nonce: "nonce-unk-3",
        expires_at: new Date(Date.now() + 120_000).toISOString(),
        created_at: new Date().toISOString(),
      });

    renderTerminal();
    const startBtn = await screen.findByRole("button", { name: /Request Contactless Payment/i });
    await waitFor(() => expect((startBtn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(startBtn);

    const triggerBtn = await screen.findByRole("button", { name: /Trigger Mock Scan/i });
    fireEvent.click(triggerBtn);

    await waitFor(() => expect(scanSpy).toHaveBeenCalledTimes(1));
    const unkHint = await screen.findByTestId("scanner-live-hint");
    expect(unkHint.textContent).toContain("Unknown User");
    expect(screen.queryByTestId("payment-failed-card")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Trigger Mock Scan/i }));
    await waitFor(() => expect(scanSpy).toHaveBeenCalledTimes(2));
    expect((await screen.findByTestId("scanner-live-hint")).textContent).toContain("No face detected");
    expect(screen.queryByTestId("payment-failed-card")).toBeNull();
  });

  it("displays exact backend LIVENESS_INCONCLUSIVE diagnostic reason instead of hardcoded optical reflection message", async () => {
    mockReadyDeviceAndPayment("nonce-inc-1");
    const scanSpy = vi.spyOn(api, "scanPayment").mockResolvedValueOnce({
      id: "PAY-UI-1",
      store_id: "STR-1",
      device_id: "DEV-FAST-1",
      merchant_user_id: "USR-M-1",
      amount_paise: 25000,
      amount_rupees: 250,
      status: "FAILED",
      failure_reason:
        "LIVENESS_INCONCLUSIVE: Liveness confidence below threshold (ensemble: 0.58 < 0.65, min_scale: 0.55). Hold steady in clear, even lighting.",
      liveness_status: "INCONCLUSIVE",
      attack_type: "INCONCLUSIVE",
      liveness_score: 0.58,
      challenge_nonce: "nonce-inc-2",
      expires_at: new Date(Date.now() + 120_000).toISOString(),
      created_at: new Date().toISOString(),
    });

    renderTerminal();
    const startBtn = await screen.findByRole("button", { name: /Request Contactless Payment/i });
    await waitFor(() => expect((startBtn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(startBtn);

    fireEvent.click(await screen.findByRole("button", { name: /Trigger Mock Scan/i }));
    await waitFor(() => expect(scanSpy).toHaveBeenCalledTimes(1));

    const hint = await screen.findByTestId("scanner-live-hint");
    expect(hint.textContent).toContain("Liveness confidence below threshold (ensemble: 0.58 < 0.65");
    expect(hint.textContent).not.toContain("Optical reflection check failed");
  });
});
