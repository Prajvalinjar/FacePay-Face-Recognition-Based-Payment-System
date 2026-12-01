// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { nav } from "@/components/layout/navigation";
import { Shell } from "@/components/layout/shell";
import { PaymentAudioProvider } from "@/context/payment-audio-context";
import { CustomerOverview } from "@/features/customer/customer-overview";
import { WalletFeature } from "@/features/wallet/wallet";
import { BiometricIdFeature } from "@/features/customer/biometric-id";
import { api } from "@/lib/api/client";
import type { Person } from "@/types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

function renderWithQuery(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PaymentAudioProvider>{ui}</PaymentAudioProvider>
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const baseUser: Person = {
  id: "USR-CUST-A",
  name: "Prajval Injar",
  email: "user@facepay.local",
  role: "user",
  phone: "+919876543210",
  email_verified: true,
  identity_verified: true,
  payment_eligible: true,
  has_active_biometric: true,
  biometric_status: "Active",
  biometric_canonical_status: "ACTIVE",
  biometric_label: "Face Enrollment Active",
};

describe("Customer portal bugfixes & cleanup", () => {
  it("contains only the 7 approved customer sidebar navigation items (TESTS 13-15)", () => {
    const slugs = nav.user.flatMap((g) => g.items.map((i) => i.slug));
    expect(slugs).toEqual([
      "dashboard",
      "wallet",
      "transactions",
      "send-money",
      "biometric-id",
      "enroll",
      "settings",
    ]);
    expect(slugs).not.toContain("scan-pay");
    expect(slugs).not.toContain("add-money");
    expect(slugs).not.toContain("registration");
  });

  it("renders authoritative wallet balance in sidebar instead of hardcoded 10,00,250.00 (ISSUE 1)", async () => {
    vi.spyOn(api, "session").mockResolvedValue(baseUser);
    vi.spyOn(api, "wallet").mockResolvedValue({
      id: "WLT-1",
      user_id: "USR-CUST-A",
      balance_paise: 50000,
      balance_rupees: 500.0,
      currency: "INR",
      wallet_type: "customer",
      status: "active",
      daily_spent_paise: 0,
      daily_limit_paise: 2500000,
    });
    vi.spyOn(api, "biometricStatus").mockResolvedValue({
      canonical_status: "ACTIVE",
      display_label: "Face Enrollment Active",
      payment_eligible: true,
    });

    renderWithQuery(
      <Shell role="user" section="dashboard" me={baseUser} mock={false}>
        <div>Child</div>
      </Shell>
    );

    const balEl = await screen.findByTestId("sidebar-wallet-balance");
    await vi.waitFor(() => {
      expect(balEl.textContent).toBe("₹500.00");
    });
    expect(document.body.textContent).not.toContain("10,00,250.00");
    expect(document.body.textContent).not.toContain("Scan & Pay");
  });

  it("renders merchant checkout strictly as DEBIT even when legacy description contains '+' (ISSUE 2 & 9)", async () => {
    vi.spyOn(api, "wallet").mockResolvedValue({
      id: "WLT-1",
      user_id: "USR-CUST-A",
      balance_paise: 50000,
      balance_rupees: 500.0,
      currency: "INR",
      wallet_type: "customer",
      status: "active",
      daily_spent_paise: 0,
      daily_limit_paise: 2500000,
    });
    vi.spyOn(api, "walletHistory").mockResolvedValue({
      balance_paise: 50000,
      balance_rupees: 500.0,
      transactions: [
        {
          id: "8cc34389-314b-4f08-a826-abd254d241b4",
          transaction_type: "payment",
          direction: "debit",
          amount_paise: 50000,
          amount_rupees: 500.0,
          signed_amount_paise: -50000,
          signed_amount_rupees: -500.0,
          description: "FacePay Merchant Checkout (+₹500.00)",
          display_description: "FacePay Payment at D-Mart - Store 001",
          reference: "RCP-20261125-F7E023",
          counterparty: "D-Mart - Store 001",
          biometric_verified: true,
          status: "completed",
          created_at: "2026-11-25T04:09:18Z",
          entries: [
            {
              id: "ENT-1",
              entry_type: "debit",
              amount_paise: 50000,
              amount_rupees: 500.0,
              balance_after_paise: 50000,
              balance_after_rupees: 500.0,
              created_at: "2026-11-25T04:09:18Z",
            },
          ],
        },
        {
          id: "topup-11111111",
          transaction_type: "topup",
          direction: "credit",
          amount_paise: 100000,
          amount_rupees: 1000.0,
          signed_amount_paise: 100000,
          signed_amount_rupees: 1000.0,
          description: "Simulated Wallet Top-Up",
          display_description: "Simulated Wallet Top-Up (Demo Funds)",
          reference: "DEMO-TOPUP-111",
          counterparty: "Simulated Demo Gateway",
          biometric_verified: false,
          status: "completed",
          created_at: "2026-11-25T04:00:00Z",
          entries: [
            {
              id: "ENT-2",
              entry_type: "credit",
              amount_paise: 100000,
              amount_rupees: 1000.0,
              balance_after_paise: 100000,
              balance_after_rupees: 1000.0,
              created_at: "2026-11-25T04:00:00Z",
            },
          ],
        },
      ],
    });
    vi.spyOn(api, "biometricStatus").mockResolvedValue({
      canonical_status: "ACTIVE",
      display_label: "Face Enrollment Active",
      masked_id: "FP-BIO-D210-C84C",
      payment_eligible: true,
      identity_verified: true,
      email_verified: true,
    });

    const { unmount } = renderWithQuery(<CustomerOverview me={baseUser} />);
    await vi.waitFor(() => {
      expect(screen.getByTestId("overview-wallet-balance").textContent).toBe("₹500.00");
      expect(screen.getByTestId("overview-total-spending").textContent).toBe("₹500.00");
      expect(screen.getByTestId("overview-biometric-status").textContent).toBe("Face Enrollment Active");
    });
    expect(document.body.textContent).toContain("-₹500.00");
    expect(document.body.textContent).toContain("Manage Face Enrollment");
    expect(document.body.textContent).not.toContain("Verified Citizen");
    expect(document.body.textContent).not.toContain("PP-TXN-");
    unmount();

    renderWithQuery(<WalletFeature me={baseUser} mode="wallet" />);
    await vi.waitFor(() => {
      expect(screen.getByTestId("wallet-page-balance").textContent).toBe("₹500.00");
    });
    expect(document.body.textContent).toContain("FacePay Payment at D-Mart - Store 001");
    expect(document.body.textContent).toContain("RCP-20261125-F7E023");
    expect(document.body.textContent).not.toContain("GW-UPI-");
  });

  it("never defaults unenrolled customer biometric card to Active or Verified Citizen (ISSUE 3)", async () => {
    const unenrolled: Person = {
      id: "USR-CUST-B",
      name: "New User",
      email: "newuser@example.com",
      role: "user",
      phone: "",
      email_verified: true,
      identity_verified: false,
      payment_eligible: false,
      has_active_biometric: false,
      biometric_canonical_status: "NOT_ENROLLED",
      biometric_label: "Enroll Your Face",
    };

    vi.spyOn(api, "biometricStatus").mockResolvedValue({
      has_template: false,
      masked_id: null,
      status: "NotEnrolled",
      canonical_status: "NOT_ENROLLED",
      display_label: "Enroll Your Face",
      payment_eligible: false,
    });

    renderWithQuery(<BiometricIdFeature me={unenrolled} />);
    await vi.waitFor(() => {
      expect(screen.getByTestId("biometric-id-status-pill").textContent).toBe("Enroll Your Face");
    });
    expect(document.body.textContent).not.toContain("Verified Citizen");
    expect(document.body.textContent).toContain("NOT-ENROLLED");
    expect(document.body.textContent).toContain("Not Enrolled");
  });

  it("displays polished FacePay Checkout with UPI selected automatically, neutral UPI apps/ID/QR, collapsible Developer Test Scenarios, Success & Receipt (Tests 1-5)", async () => {
    vi.spyOn(api, "wallet").mockResolvedValue({
      id: "WLT-1",
      user_id: "USR-CUST-A",
      balance_paise: 0,
      balance_rupees: 0.0,
      currency: "INR",
      wallet_type: "customer",
      status: "active",
      daily_spent_paise: 0,
      daily_limit_paise: 2500000,
    });
    vi.spyOn(api, "walletHistory").mockResolvedValue({
      balance_paise: 0,
      balance_rupees: 0.0,
      transactions: [],
    });
    vi.spyOn(api, "gatewayConfig").mockResolvedValue({
      default_provider_mode: "demo_simulator",
      active_provider_mode: "demo_simulator",
      demo_mode_enabled: true,
      cashfree_configured: false,
      cashfree_env: "sandbox",
      cashfree_status_message: "Cashfree Sandbox Not Configured",
      demo_simulator_available: true,
      default_method: "demo_upi",
      label: "Simulation Mode · No real money transferred",
      payment_methods: [
        { id: "demo_upi", label: "UPI", dummy_hint: "UPI apps, UPI ID, or QR", badge: "Recommended" },
        { id: "demo_card", label: "Debit / Credit Card", dummy_hint: "Card payment" },
        { id: "demo_netbanking", label: "Net Banking", dummy_hint: "Instant bank transfer" },
        { id: "demo_wallet", label: "Wallet", dummy_hint: "Partner wallet balance" },
      ],
    });
    vi.spyOn(api, "gatewayOrders").mockResolvedValue([]);

    const orderBase = {
      id: "ORD-ROW-1",
      order_id: "FP-DEMO-9A4B2C11",
      amount_paise: 100000,
      amount_rupees: 1000,
      currency: "INR",
      provider_mode: "demo_simulator",
      order_status: "CREATED",
      payment_method: "demo_upi",
      dummy_instrument: "UPI",
      credited: false,
      created_at: "2026-11-25T12:00:00Z",
    };

    const attemptBase = {
      id: "ATT-1",
      order_id: "FP-DEMO-9A4B2C11",
      attempt_number: 1,
      provider: "facepay_demo",
      payment_method: "demo_upi",
      sub_method: "upi_app",
      instrument_label: "Quick UPI",
      fictional_reference: "UPI-DEMO-9A4B2C11",
      attempt_status: "AWAITING_AUTHORIZATION",
      created_at: "2026-11-25T12:00:05Z",
    };

    vi.spyOn(api, "createGatewayOrder").mockResolvedValue({
      order: orderBase,
      customer_name: "Prajval Injar",
      label: "Simulation Mode · No real money transferred",
    });
    vi.spyOn(api, "selectGatewayMethod").mockResolvedValue({
      order: { ...orderBase, order_status: "AWAITING_AUTHORIZATION", dummy_instrument: "Quick UPI" },
      latest_attempt: attemptBase,
      customer_name: "Prajval Injar",
      label: "Simulation Mode · No real money transferred",
    });
    vi.spyOn(api, "authorizeGatewayAttempt").mockResolvedValue({
      order: { ...orderBase, order_status: "PROCESSING", dummy_instrument: "Quick UPI" },
      latest_attempt: { ...attemptBase, attempt_status: "PROCESSING" },
      customer_name: "Prajval Injar",
      label: "Simulation Mode · No real money transferred",
    });
    vi.spyOn(api, "confirmGatewayPayment").mockResolvedValue({
      order: {
        ...orderBase,
        order_status: "SUCCESS",
        credited: true,
        receipt_number: "FP-RCP-20261125-ABC123",
      },
      attempt: { ...attemptBase, attempt_status: "SUCCESS" },
      balance_paise: 100000,
      balance_rupees: 1000,
      credited_now: true,
      duplicate_ignored: false,
      receipt: {
        receipt_number: "FP-RCP-20261125-ABC123",
        order_id: "FP-DEMO-9A4B2C11",
        transaction_reference: "DEMO-PAY-12345678",
        fictional_upi_reference: "UPI-DEMO-9A4B2C11",
        ledger_transaction_id: "TX-12345678",
        payment_method: "UPI",
        dummy_instrument: "Quick UPI",
        amount_paise: 100000,
        amount_rupees: 1000,
        currency: "INR",
        provider_mode: "demo_simulator",
        customer_name: "Prajval Injar",
        wallet_balance_rupees: 1000,
        paid_at: "2026-11-25T12:00:10Z",
        disclaimer: "Academic prototype transaction. No real funds were transferred.",
      },
      label: "Simulation Mode · No real money transferred",
    });

    renderWithQuery(<WalletFeature me={baseUser} mode="wallet" defaultOpenTopUp={true} />);

    // Step 1: Add Money
    const banner = await screen.findByTestId("simulation-gateway-banner");
    expect(banner.textContent).toContain("Simulation Mode · No real money transferred");
    expect(document.body.textContent).toContain("Choose an amount to add to your wallet.");
    await vi.waitFor(() => {
      expect(screen.getByTestId("cashfree-provider-info").textContent).toContain("Cashfree Sandbox Not Configured");
    });

    // Step 2: Continue -> FacePay Checkout + UPI auto-selected
    fireEvent.click(screen.getByTestId("continue-to-checkout-btn"));
    await screen.findByTestId("payment-summary-card");
    expect(document.body.textContent).toContain("FacePay Checkout");
    expect(screen.getByTestId("summary-order-id").textContent).toBe("FP-DEMO-9A4B2C11");
    expect(screen.getByTestId("method-option-demo_upi").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("demo-upi-flow")).toBeTruthy();
    expect(document.body.textContent).toContain("Quick UPI");
    expect(document.body.textContent).not.toContain("@facepay-app1");

    // Check UPI ID and QR tabs
    fireEvent.click(screen.getByTestId("upi-tab-upi_id"));
    expect((screen.getByPlaceholderText("customer@facepay-demo") as HTMLInputElement).value).toBe("customer@facepay-demo");
    fireEvent.click(screen.getByTestId("upi-tab-demo_qr"));
    expect(screen.getByTestId("qr-simulation-pill").textContent).toBe("Simulation");
    fireEvent.click(screen.getByTestId("upi-tab-upi_app"));

    // Step 3: Payment Authorization (Developer Test Scenarios collapsed initially)
    fireEvent.click(screen.getByTestId("continue-to-auth-btn"));
    await screen.findByTestId("demo-authorization-screen");
    expect(document.body.textContent).toContain("Confirm Payment");
    expect(document.body.textContent).toContain("FacePay Wallet");
    expect(document.body.textContent).toContain("Confirm ₹1,000 Top-Up");
    expect(screen.getByTestId("dev-scenarios-toggle").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("simulate-failure-btn")).toBeNull();
    expect(screen.queryByPlaceholderText(/pin/i)).toBeNull();

    // Step 4 -> 5: Confirm -> Payment Successful + Receipt
    fireEvent.click(screen.getByTestId("authorize-demo-payment-btn"));
    await screen.findByTestId("payment-result-success");
    expect(document.body.textContent).toContain("Payment Successful");
    expect(document.body.textContent).toContain("₹1,000.00 added to your wallet");
    expect(screen.getByTestId("simulation-gateway-banner").textContent).toContain(
      "Simulation Mode · No real money transferred",
    );

    fireEvent.click(screen.getByTestId("view-receipt-btn"));
    await screen.findByTestId("demo-receipt-screen");
    expect(document.body.textContent).toContain("FP-RCP-20261125-ABC123");
    expect(screen.getByTestId("receipt-disclosure-footer").textContent).toBe(
      "Academic prototype transaction. No real funds were transferred.",
    );
  });

  it("renders Payment Failed (with Retry) and Payment Status Pending from collapsible Developer Test Scenarios", async () => {
    vi.spyOn(api, "wallet").mockResolvedValue({
      id: "WLT-1",
      user_id: "USR-CUST-A",
      balance_paise: 0,
      balance_rupees: 0.0,
      currency: "INR",
      wallet_type: "customer",
      status: "active",
      daily_spent_paise: 0,
      daily_limit_paise: 2500000,
    });
    vi.spyOn(api, "walletHistory").mockResolvedValue({
      balance_paise: 0,
      balance_rupees: 0.0,
      transactions: [],
    });
    vi.spyOn(api, "gatewayConfig").mockResolvedValue({
      default_provider_mode: "demo_simulator",
      active_provider_mode: "demo_simulator",
      demo_mode_enabled: true,
      cashfree_configured: false,
      cashfree_env: "sandbox",
      cashfree_status_message: "Cashfree Sandbox Not Configured",
      demo_simulator_available: true,
      default_method: "demo_upi",
      label: "Simulation Mode · No real money transferred",
      payment_methods: [
        { id: "demo_upi", label: "UPI", dummy_hint: "UPI apps", badge: "Recommended" },
      ],
    });
    vi.spyOn(api, "gatewayOrders").mockResolvedValue([]);

    const baseOrd = {
      id: "ORD-ROW-2",
      order_id: "FP-DEMO-FAIL1122",
      amount_paise: 50000,
      amount_rupees: 500,
      currency: "INR",
      provider_mode: "demo_simulator",
      order_status: "CREATED",
      payment_method: "demo_upi",
      credited: false,
      created_at: "2026-11-25T12:00:00Z",
    };
    const baseAtt = {
      id: "ATT-2",
      order_id: "FP-DEMO-FAIL1122",
      attempt_number: 1,
      provider: "facepay_demo",
      payment_method: "demo_upi",
      sub_method: "upi_app",
      instrument_label: "Quick UPI",
      fictional_reference: "UPI-DEMO-FAIL1122",
      attempt_status: "AWAITING_AUTHORIZATION",
      created_at: "2026-11-25T12:00:02Z",
    };

    vi.spyOn(api, "createGatewayOrder").mockResolvedValue({
      order: baseOrd,
      label: "Simulation Mode · No real money transferred",
    });
    vi.spyOn(api, "selectGatewayMethod").mockResolvedValue({
      order: { ...baseOrd, order_status: "AWAITING_AUTHORIZATION" },
      latest_attempt: baseAtt,
      label: "Simulation Mode · No real money transferred",
    });
    vi.spyOn(api, "authorizeGatewayAttempt").mockResolvedValue({
      order: { ...baseOrd, order_status: "PROCESSING" },
      latest_attempt: { ...baseAtt, attempt_status: "PROCESSING" },
      label: "Simulation Mode · No real money transferred",
    });

    const confirmSpy = vi
      .spyOn(api, "confirmGatewayPayment")
      .mockResolvedValueOnce({
        order: {
          ...baseOrd,
          order_status: "FAILED",
          credited: false,
          failure_reason: "Simulated decline",
        },
        attempt: { ...baseAtt, attempt_status: "FAILED" },
        balance_paise: 0,
        balance_rupees: 0,
        credited_now: false,
        duplicate_ignored: false,
        receipt: null,
        label: "Simulation Mode · No real money transferred",
      })
      .mockResolvedValueOnce({
        order: {
          ...baseOrd,
          order_status: "PROCESSING",
          attempt_status: "TIMED_OUT",
          credited: false,
          gateway_message: "Pending confirmation",
        },
        attempt: { ...baseAtt, attempt_number: 2, attempt_status: "TIMED_OUT" },
        balance_paise: 0,
        balance_rupees: 0,
        credited_now: false,
        duplicate_ignored: false,
        receipt: null,
        label: "Simulation Mode · No real money transferred",
      });

    vi.spyOn(api, "retryGatewayOrder").mockResolvedValue({
      order: { ...baseOrd, order_status: "AWAITING_AUTHORIZATION", attempt_count: 2 },
      latest_attempt: { ...baseAtt, attempt_number: 2 },
      label: "Simulation Mode · No real money transferred",
    });
    vi.spyOn(api, "gatewayOrderStatus").mockResolvedValue({
      order: { ...baseOrd, order_status: "PROCESSING", credited: false },
      latest_attempt: { ...baseAtt, attempt_number: 2, attempt_status: "TIMED_OUT" },
      label: "Simulation Mode · No real money transferred",
    });

    renderWithQuery(<WalletFeature me={baseUser} mode="wallet" defaultOpenTopUp={true} />);
    await screen.findByTestId("continue-to-checkout-btn");
    fireEvent.click(screen.getByTestId("continue-to-checkout-btn"));
    await screen.findByTestId("continue-to-auth-btn");
    fireEvent.click(screen.getByTestId("continue-to-auth-btn"));
    await screen.findByTestId("dev-scenarios-toggle");

    // Expand Developer Test Scenarios -> Failure
    fireEvent.click(screen.getByTestId("dev-scenarios-toggle"));
    fireEvent.click(screen.getByTestId("simulate-failure-btn"));
    await screen.findByTestId("payment-result-failed");
    expect(document.body.textContent).toContain("Payment Failed");
    expect(confirmSpy).toHaveBeenCalledWith("FP-DEMO-FAIL1122", "fail", "ATT-2");

    // Retry -> Expand Developer Test Scenarios -> Timeout
    fireEvent.click(screen.getByTestId("retry-payment-btn"));
    await screen.findByTestId("dev-scenarios-toggle");
    fireEvent.click(screen.getByTestId("dev-scenarios-toggle"));
    fireEvent.click(screen.getByTestId("simulate-timeout-btn"));
    await screen.findByTestId("payment-result-timeout");
    expect(document.body.textContent).toContain("Payment Status Pending");
    expect(screen.getByTestId("refresh-status-btn")).toBeTruthy();
  });
});
