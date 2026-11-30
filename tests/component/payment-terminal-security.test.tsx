// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PaymentAudioProvider } from "@/context/payment-audio-context";
import { PaymentTerminalFeature } from "@/features/payment/payment-terminal";
import { api } from "@/lib/api/client";
import type { Capture } from "@/types";

let lastCapturedOnFrame: ((c: Capture) => void) | null = null;
let frameSeq = 0;

vi.mock("@/components/camera/biometric-camera-scanner", () => ({
  BiometricCameraScanner: ({
    isActive,
    liveHint,
    onCaptureFrame,
  }: {
    isActive: boolean;
    liveHint?: string | null;
    onCaptureFrame: (c: Capture) => void;
  }) => {
    lastCapturedOnFrame = onCaptureFrame;
    if (!isActive) return null;
    return (
      <div data-testid="mock-scanner">
        {liveHint && <div data-testid="scanner-hint">{liveHint}</div>}
        <button
          type="button"
          onClick={() => {
            frameSeq += 1;
            onCaptureFrame({
              source: "browser-rgb",
              sampleId: `TERM-CAP-${frameSeq}`,
              image: `data:image/jpeg;base64,/9j/4AAQ_TERM_${frameSeq}`,
            });
          }}
        >
          Capture Terminal Frame
        </button>
      </div>
    );
  },
}));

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

afterEach(() => {
  lastCapturedOnFrame = null;
  cleanup();
  vi.restoreAllMocks();
});

describe("Store Owner Portal PaymentTerminal liveness & anti-spoofing security", () => {
  it("never labels single-frame face match as Live Human or offers Authorize & Pay, and blocks static phone photo attacks", async () => {
    vi.spyOn(api, "scanners").mockResolvedValue([
      { id: "DEV-101", name: "Counter Terminal 1", ready: true, message: "Ready" },
    ]);

    vi.spyOn(api, "createPayment").mockResolvedValue({
      id: "PAY-TERM-250",
      store_id: "STR-101",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      amount_paise: 25000,
      amount_rupees: 250,
      status: "AWAITING_SCAN",
      challenge_nonce: "SCAN-NONCE-250",
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });

    const scanSpy = vi.spyOn(api, "scanPayment").mockResolvedValue({
      id: "PAY-TERM-250",
      store_id: "STR-101",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      customer_user_id: "USR-CUST-1",
      customer_name: "Prajval Injar",
      amount_paise: 25000,
      amount_rupees: 250,
      status: "AWAITING_AUTHORIZATION",
      liveness_status: "PENDING_ACTIVE_LIVENESS",
      liveness_score: 0.72,
      liveness_challenge_type: "HEAD_NOD",
      liveness_challenge_prompt: "Nod your head gently down once to verify live presence",
      liveness_challenge_nonce: "LIVE-CHAL-NONCE-1",
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });

    const authSpy = vi.spyOn(api, "authorizePayment");
    const verifyLivenessSpy = vi.spyOn(api, "verifyPaymentLiveness").mockResolvedValue({
      id: "PAY-TERM-250",
      store_id: "STR-101",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      customer_user_id: "USR-CUST-1",
      customer_name: "Prajval Injar",
      amount_paise: 25000,
      amount_rupees: 250,
      status: "FAILED",
      liveness_status: "SPOOF_DETECTED",
      attack_type: "STATIC_PHOTO",
      failure_reason: "STATIC_OR_REPLAY_REJECTED: No natural camera motion detected between frames. Static photos cannot authorize payment.",
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });

    renderTerminal();

    // Create ₹250 checkout session
    fireEvent.click(screen.getByRole("button", { name: "₹250" }));
    fireEvent.click(screen.getByRole("button", { name: /Request Contactless Payment of ₹250/i }));

    const captureBtn = await screen.findByRole("button", { name: "Capture Terminal Frame" });
    // Two temporal scan frames collected before hitting /scan
    fireEvent.click(captureBtn);
    fireEvent.click(captureBtn);

    await waitFor(() => expect(scanSpy).toHaveBeenCalledTimes(1));

    // CRITICAL INVARIANT: Match alone MUST NOT show "Live Human", "Liveness Verified", or "Authorize & Pay"
    expect(await screen.findByText(/Face Matched · Active Liveness Required/i)).toBeTruthy();
    expect(screen.getByText(/Active Liveness Gesture Required/i)).toBeTruthy();
    expect(screen.getByText(/Nod your head gently down once/i)).toBeTruthy();
    expect(screen.queryByText(/Optical Liveness Passed \(Live Human\)/i)).toBeNull();
    expect(screen.queryByText(/Biometric Face Matched & Liveness Verified/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /Authorize & Pay/i })).toBeNull();
    expect(authSpy).not.toHaveBeenCalled();

    // Present static still photo -> >= 300ms apart gesture captures rejected fail-closed as SPOOF_DETECTED
    const capAfterMatch = await screen.findByRole("button", { name: "Capture Terminal Frame" });
    fireEvent.click(capAfterMatch);
    await new Promise((r) => setTimeout(r, 340));
    fireEvent.click(capAfterMatch);

    await waitFor(() => expect(verifyLivenessSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Payment Authorization Unsuccessful/i)).toBeTruthy();
    expect(screen.getByText(/STATIC_OR_REPLAY_REJECTED/i)).toBeTruthy();
    expect(authSpy).not.toHaveBeenCalled();
  });

  it("unlocks genuine customer mobile approval state only after active liveness passes, and never self-debits from merchant UI", async () => {
    vi.spyOn(api, "scanners").mockResolvedValue([
      { id: "DEV-101", name: "Counter Terminal 1", ready: true, message: "Ready" },
    ]);
    vi.spyOn(api, "createPayment").mockResolvedValue({
      id: "PAY-TERM-LIVE",
      store_id: "STR-101",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      amount_paise: 25000,
      amount_rupees: 250,
      status: "AWAITING_SCAN",
      challenge_nonce: "SCAN-NONCE-LIVE",
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });
    vi.spyOn(api, "scanPayment").mockResolvedValue({
      id: "PAY-TERM-LIVE",
      store_id: "STR-101",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      customer_user_id: "USR-CUST-1",
      customer_name: "Prajval Injar",
      amount_paise: 25000,
      amount_rupees: 250,
      status: "AWAITING_AUTHORIZATION",
      liveness_status: "PENDING_ACTIVE_LIVENESS",
      liveness_score: 0.91,
      liveness_challenge_type: "HEAD_TURN",
      liveness_challenge_prompt: "Turn your head gently left or right",
      liveness_challenge_nonce: "LIVE-CHAL-NONCE-2",
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });
    vi.spyOn(api, "verifyPaymentLiveness").mockResolvedValue({
      id: "PAY-TERM-LIVE",
      store_id: "STR-101",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      customer_user_id: "USR-CUST-1",
      customer_name: "Prajval Injar",
      amount_paise: 25000,
      amount_rupees: 250,
      status: "AWAITING_AUTHORIZATION",
      liveness_status: "LIVE",
      liveness_score: 0.96,
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });
    const authSpy = vi.spyOn(api, "authorizePayment");

    renderTerminal();
    fireEvent.click(screen.getByRole("button", { name: "₹250" }));
    fireEvent.click(screen.getByRole("button", { name: /Request Contactless Payment of ₹250/i }));

    const captureBtn = await screen.findByRole("button", { name: "Capture Terminal Frame" });
    fireEvent.click(captureBtn);
    fireEvent.click(captureBtn);

    expect(await screen.findByText(/Face Matched · Active Liveness Required/i)).toBeTruthy();

    const capLiveness = await screen.findByRole("button", { name: "Capture Terminal Frame" });
    fireEvent.click(capLiveness);
    await new Promise((r) => setTimeout(r, 340));
    fireEvent.click(capLiveness);

    expect(await screen.findByText(/Active Liveness Passed \(Live Human\)/i)).toBeTruthy();
    expect(screen.getByText(/Approve & Pay/i)).toBeTruthy();
    // Merchant UI MUST NOT offer its own "Authorize & Pay" button even after active liveness
    expect(screen.queryByRole("button", { name: /Authorize & Pay/i })).toBeNull();
    expect(authSpy).not.toHaveBeenCalled();
  });
});
