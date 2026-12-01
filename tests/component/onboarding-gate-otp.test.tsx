// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OnboardingGate } from "@/features/enrollment/onboarding-gate";
import { api } from "@/lib/api/client";
import type { Person } from "@/types";

vi.mock("@/lib/api/client", () => ({
  api: {
    sendVerification: vi.fn(),
    verifyContact: vi.fn(),
    acceptConsent: vi.fn(),
    submitIdentityProofing: vi.fn(),
  },
}));

const basePerson: Person = {
  id: "USR-TEST-1",
  name: "Test User",
  email: "user@gmail.com",
  role: "user",
  phone: "+919876543210",
  email_verified: false,
  phone_verified: false,
  identity_verified: false,
  privacy_notice_accepted: false,
  payment_eligible: false,
};

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("OnboardingGate email OTP delivery UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows truthful delivery error when backend returns sent=false (e.g. Resend HTTP 403)", async () => {
    vi.mocked(api.sendVerification).mockResolvedValueOnce({
      sent: false,
      channel: "email",
      destination_masked: "u***r@gmail.com",
      expires_in_seconds: 0,
      dev_otp_preview: null,
      error_message:
        "Email delivery was rejected by the email provider (HTTP 403). Verify your sending domain in Resend or use an authorized recipient address.",
    });

    renderWithQuery(<OnboardingGate person={basePerson} onUpdated={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /send 6-digit verification code/i }));

    await waitFor(() => {
      expect(screen.getByText(/could not send verification code\./i)).toBeInTheDocument();
    });
    expect(
      screen.getByText(/rejected by the email provider \(HTTP 403\)/i),
    ).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("123456")).not.toBeInTheDocument();
  });

  it("marks SMS channel as unavailable", () => {
    renderWithQuery(<OnboardingGate person={basePerson} onUpdated={vi.fn()} />);
    const smsOption = screen.getByRole("option", { name: /phone sms.*unavailable/i }) as HTMLOptionElement;
    expect(smsOption.disabled).toBe(true);
  });
});
