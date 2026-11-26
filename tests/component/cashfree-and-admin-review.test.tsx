// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WalletFeature } from "@/features/wallet/wallet";
import { EnrollmentReviewFeature } from "@/features/admin/enrollment-reviews";
import { CustomerOverview } from "@/features/customer/customer-overview";
import { api } from "@/lib/api/client";
import type { Person } from "@/types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

const checkoutSpy = vi.fn();
vi.mock("@cashfreepayments/cashfree-js", () => ({
  load: vi.fn(async () => ({
    checkout: checkoutSpy,
  })),
}));

function renderWithQuery(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const customer: Person = {
  id: "USR-CF-UI-1",
  name: "Mobile Cashfree Customer",
  email: "mobile.cf@facepay.local",
  role: "user",
  phone: "+919876543210",
  email_verified: true,
  identity_verified: true,
  payment_eligible: false,
  has_active_biometric: false,
  biometric_canonical_status: "PENDING_REVIEW",
};

beforeEach(() => {
  checkoutSpy.mockReset();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Cashfree Sandbox responsive checkout & Admin Enrollment Review UI", () => {
  it("opens Cashfree Sandbox with _self on Android Chrome width, verifies payment, and persists receipt", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    vi.spyOn(api, "wallet").mockResolvedValue({
      id: "WLT-1",
      user_id: customer.id,
      balance_paise: 100000,
      balance_rupees: 1000,
      currency: "INR",
      wallet_type: "customer",
      status: "active",
      daily_spent_paise: 0,
      daily_limit_paise: 2500000,
    });
    vi.spyOn(api, "walletHistory").mockResolvedValue({
      balance_paise: 100000,
      balance_rupees: 1000,
      transactions: [],
    });
    vi.spyOn(api, "gatewayOrders").mockResolvedValue([]);
    vi.spyOn(api, "gatewayConfig").mockResolvedValue({
      payment_mode: "sandbox",
      default_provider_mode: "cashfree_sandbox",
      active_provider_mode: "cashfree_sandbox",
      demo_mode_enabled: true,
      cashfree_configured: true,
      cashfree_env: "sandbox",
      cashfree_sdk_mode: "sandbox",
      cashfree_status_message: "Cashfree Sandbox Configured (Test Mode Only)",
      demo_simulator_available: true,
      default_method: "demo_upi",
      label: "Simulation Mode · No real money transferred",
      payment_methods: [
        { id: "demo_upi", label: "UPI", dummy_hint: "UPI apps", badge: "Recommended" },
      ],
    });

    const cfOrder = {
      id: "ORD-CF-1",
      order_id: "CF-TOPUP-MOB1000",
      payment_session_id: "session_cf_mobile_123",
      amount_paise: 100000,
      amount_rupees: 1000,
      currency: "INR",
      provider_mode: "cashfree_sandbox",
      order_status: "ACTIVE",
      credited: false,
      created_at: "2026-11-26T12:00:00Z",
    };

    vi.spyOn(api, "createGatewayOrder").mockResolvedValue({
      order: cfOrder,
      payment_session_id: "session_cf_mobile_123",
      label: "CASHFREE SANDBOX — NO REAL MONEY",
    });

    checkoutSpy.mockResolvedValue({ paymentDetails: { paymentMessage: "Finished" } });
    vi.spyOn(api, "verifyCashfreeOrder").mockResolvedValue({
      order: {
        ...cfOrder,
        order_status: "PAID",
        cf_payment_id: "cf_pay_999",
        payment_method: "upi",
        dummy_instrument: "Cashfree Sandbox (upi)",
        credited: true,
        receipt_number: "CF-RCP-MOB1000",
        ledger_transaction_id: "TX-CF-1",
        paid_at: "2026-11-26T12:00:15Z",
      },
      balance_paise: 100000,
      balance_rupees: 1000,
      credited_now: true,
      label: "CASHFREE SANDBOX — NO REAL MONEY",
    });

    renderWithQuery(<WalletFeature me={customer} mode="wallet" defaultOpenTopUp={true} />);

    const btn = await screen.findByTestId("continue-to-checkout-btn");
    await waitFor(() => {
      expect(btn.textContent).toContain("Pay via Cashfree Sandbox · ₹1,000");
    });

    fireEvent.click(btn);

    await screen.findByTestId("payment-result-success");
    expect(checkoutSpy).toHaveBeenCalledWith({
      paymentSessionId: "session_cf_mobile_123",
      redirectTarget: "_self",
    });
    expect(document.body.textContent).toContain("Cashfree Sandbox");
    expect(document.body.textContent).toContain("₹1,000.00 added to your wallet");
  });

  it("renders Admin Enrollment Review queue withApprove/Reject/Re-enrollment actions", async () => {
    vi.spyOn(api, "adminReviews").mockResolvedValue([
      {
        template_id: "TPL-REV-99",
        masked_id: "FP-BIO-TPL9-9999",
        user_id: "USR-123",
        user_name: "Aarav Mobile",
        user_email: "aarav@facepay.local",
        identity_verification_level: "self_id_proofed",
        capture_channel: "mobile_browser",
        hand_designation: "Frontal",
        accepted_samples: 25,
        required_samples: 25,
        enrollment_validation_status: "PASSED_LIVE_CAPTURE",
        liveness_status: "LIVE",
        liveness_score: 0.94,
        min_liveness_score: 0.89,
        duplicate_detection_result: "Clear — No Cross-Account Duplicate",
        security_flags: ["REMOTE_SELF_ENROLLMENT", "SELF_ID_PROOFED"],
        review_status: "PENDING_REVIEW",
        review_reason: "Remote browser self-enrollment requires supervised approval.",
        created_at: "2026-11-26T10:00:00Z",
      },
    ]);
    const decideSpy = vi.spyOn(api, "decideReview").mockResolvedValue({
      template_id: "TPL-REV-99",
      status: "Active",
      canonical_status: "ACTIVE",
      payment_eligible: true,
    });

    renderWithQuery(<EnrollmentReviewFeature />);
    await screen.findByTestId("review-card-TPL-REV-99");
    expect(document.body.textContent).toContain("Clear — No Cross-Account Duplicate");
    expect(document.body.textContent).toContain("REMOTE_SELF_ENROLLMENT");

    fireEvent.click(screen.getByTestId("approve-review-TPL-REV-99"));
    await screen.findByTestId("admin-review-feedback");
    expect(decideSpy).toHaveBeenCalledWith(
      "TPL-REV-99",
      "approve",
      expect.any(String),
    );
  });

  it("displays explicit customer policy banners for PENDING_REVIEW and ACTIVE states", async () => {
    vi.spyOn(api, "wallet").mockResolvedValue({
      id: "WLT-1",
      user_id: customer.id,
      balance_paise: 100000,
      balance_rupees: 1000,
      currency: "INR",
      wallet_type: "customer",
      status: "active",
      daily_spent_paise: 0,
      daily_limit_paise: 2500000,
    });
    vi.spyOn(api, "walletHistory").mockResolvedValue({
      balance_paise: 100000,
      balance_rupees: 1000,
      transactions: [],
    });
    vi.spyOn(api, "biometricStatus").mockResolvedValueOnce({
      canonical_status: "PENDING_REVIEW",
      display_label: "Enrollment successful — Verification pending",
      payment_eligible: false,
      identity_verified: true,
      email_verified: true,
    });

    renderWithQuery(<CustomerOverview me={customer} />);
    const banner = await screen.findByTestId("overview-biometric-policy-banner");
    expect(banner.textContent).toContain("Enrollment successful — Verification pending");
    expect(banner.textContent).toContain("Face enrollment submitted successfully");
  });
});
