// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DemoReceipt } from "@/features/wallet/checkout/DemoReceipt";
import {
  PrintableWalletReceipt,
  canPrintWalletReceipt,
} from "@/features/wallet/checkout/PrintableWalletReceipt";
import { WalletFeature } from "@/features/wallet/wallet";
import { api } from "@/lib/api/client";
import type { GatewayReceipt, Person } from "@/types";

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

const SAMPLE_RECEIPT: GatewayReceipt = {
  receipt_number: "RCP-WLT-20261204-001",
  order_id: "CF-TOPUP-20261204-889",
  transaction_reference: "cf_pay_99887766",
  ledger_transaction_id: "TX-LEDGER-5544",
  payment_method: "upi",
  dummy_instrument: "Cashfree Sandbox (upi)",
  amount_paise: 100000,
  amount_rupees: 1000,
  currency: "INR",
  provider_mode: "cashfree_sandbox",
  customer_name: "Prajval Injar",
  wallet_balance_rupees: 2500,
  paid_at: "2026-12-04T15:30:00.000Z",
  disclaimer: "CASHFREE SANDBOX — NO REAL MONEY",
};

const WALLET_CUSTOMER: Person = {
  id: "USR-WLT-1",
  name: "Prajval Injar",
  email: "prajval@facepay.local",
  role: "user",
  phone: "+919876543210",
  email_verified: true,
  identity_verified: true,
  payment_eligible: true,
  has_active_biometric: true,
  biometric_canonical_status: "ACTIVE",
};

function renderWithQuery(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  vi.restoreAllMocks();
  checkoutSpy.mockReset();
  window.sessionStorage.clear();
  document.body.classList.remove("facepay-printing-receipt");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.classList.remove("facepay-printing-receipt");
});

describe("User Wallet top-up receipt print isolation", () => {
  it("allows printing only when authentic GatewayReceipt details are complete", () => {
    expect(canPrintWalletReceipt(null)).toBe(false);
    expect(canPrintWalletReceipt(undefined)).toBe(false);
    expect(canPrintWalletReceipt({ ...SAMPLE_RECEIPT, receipt_number: "  " })).toBe(false);
    expect(canPrintWalletReceipt({ ...SAMPLE_RECEIPT, transaction_reference: "" })).toBe(false);
    expect(canPrintWalletReceipt({ ...SAMPLE_RECEIPT, order_id: "" })).toBe(false);
    expect(canPrintWalletReceipt({ ...SAMPLE_RECEIPT, amount_rupees: 0 })).toBe(false);
    expect(canPrintWalletReceipt(SAMPLE_RECEIPT)).toBe(true);
  });

  it("renders a standalone print-only wallet receipt portal without sidebar, modal backdrop, or buttons", async () => {
    render(
      <div className="shell">
        <aside className="sidebar">Customer Sidebar Navigation</aside>
        <div className="modal-backdrop">Modal Dark Backdrop Step 1 Add Money</div>
        <PrintableWalletReceipt receipt={SAMPLE_RECEIPT} />
      </div>,
    );

    const portal = await screen.findByTestId("printable-wallet-receipt");
    expect(portal.parentElement).toBe(document.body);
    expect(portal.className).toContain("facepay-print-receipt-root");

    const text = portal.textContent ?? "";
    expect(text).toContain("FACEPAY");
    expect(text).toContain("Payment Successful");
    expect(text).toContain("+₹1,000.00");
    expect(text).toContain("RCP-WLT-20261204-001");
    expect(text).toContain("cf_pay_99887766");
    expect(text).toContain("CF-TOPUP-20261204-889");
    expect(text).toContain("Cashfree Sandbox · UPI");
    expect(text).toContain("Prajval Injar");
    expect(text).toContain("₹2,500.00");
    expect(text).toContain("DEMO PAYMENT — NO REAL MONEY");

    // Must not include page chrome, dark modal backdrop, steps, or action buttons
    expect(text).not.toContain("Customer Sidebar Navigation");
    expect(text).not.toContain("Modal Dark Backdrop");
    expect(text).not.toContain("Go to Wallet");
    expect(text).not.toContain("Transaction History");
    expect(text).not.toContain("Print Receipt");
  });

  it("handles unavailable balance and missing customer name without fabricating data", async () => {
    const partialReceipt = {
      ...SAMPLE_RECEIPT,
      customer_name: null,
      wallet_balance_rupees: undefined as unknown as number,
    };

    render(<PrintableWalletReceipt receipt={partialReceipt} />);

    const portal = await screen.findByTestId("printable-wallet-receipt");
    const text = portal.textContent ?? "";
    expect(text).not.toContain("Updated Wallet Balance");
    expect(text).toContain("Customer—");
  });

  it("preserves DemoReceipt on-screen modal and isolates printing via body class and afterprint cleanup", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});

    render(
      <DemoReceipt
        receipt={SAMPLE_RECEIPT}
        onDone={vi.fn()}
        onViewHistory={vi.fn()}
      />,
    );

    // Existing on-screen modal elements remain intact
    const screenReceipt = screen.getByTestId("demo-receipt-screen");
    expect(screenReceipt.textContent).toContain("Payment Successful");
    expect(screenReceipt.textContent).toContain("Go to Wallet");
    expect(screenReceipt.textContent).toContain("Transaction History");
    expect(screen.getByTestId("receipt-disclosure-footer").textContent).toContain(
      "Academic prototype transaction. No real funds were transferred.",
    );

    const portal = await screen.findByTestId("printable-wallet-receipt");
    expect(portal.parentElement).toBe(document.body);

    const printBtn = screen.getByRole("button", { name: /Print Receipt/i }) as HTMLButtonElement;
    expect(printBtn.disabled).toBe(false);

    fireEvent.click(printBtn);
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(document.body.classList.contains("facepay-printing-receipt")).toBe(true);

    fireEvent(window, new Event("afterprint"));
    expect(document.body.classList.contains("facepay-printing-receipt")).toBe(false);
  });

  it("disables Print Receipt if receipt data is incomplete", () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});

    render(
      <DemoReceipt
        receipt={{ ...SAMPLE_RECEIPT, receipt_number: "" }}
        onDone={vi.fn()}
        onViewHistory={vi.fn()}
      />,
    );

    const printBtn = screen.getByRole("button", { name: /Print Receipt/i }) as HTMLButtonElement;
    expect(printBtn.disabled).toBe(true);
    expect(screen.queryByTestId("printable-wallet-receipt")).toBeNull();
    fireEvent.click(printBtn);
    expect(printSpy).not.toHaveBeenCalled();
  });

  it("mounts isolated receipt portal only after successful wallet top-up reaches View Receipt", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});

    vi.spyOn(api, "wallet").mockResolvedValue({
      id: "WLT-1",
      user_id: WALLET_CUSTOMER.id,
      balance_paise: 150000,
      balance_rupees: 1500,
      currency: "INR",
      wallet_type: "customer",
      status: "active",
      daily_spent_paise: 0,
      daily_limit_paise: 2500000,
    });
    vi.spyOn(api, "walletHistory").mockResolvedValue({
      balance_paise: 150000,
      balance_rupees: 1500,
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
      id: "ORD-CF-WLT-1",
      order_id: "CF-TOPUP-20261204-889",
      payment_session_id: "session_cf_wlt_123",
      amount_paise: 100000,
      amount_rupees: 1000,
      currency: "INR",
      provider_mode: "cashfree_sandbox",
      payment_method: "upi",
      dummy_instrument: "Cashfree Sandbox",
      order_status: "ACTIVE",
      credited: false,
      created_at: "2026-12-04T15:29:00Z",
    };

    vi.spyOn(api, "createGatewayOrder").mockResolvedValue({
      order: cfOrder,
      payment_session_id: "session_cf_wlt_123",
      label: "CASHFREE SANDBOX — NO REAL MONEY",
    });

    checkoutSpy.mockResolvedValue({ paymentDetails: { paymentMessage: "Finished" } });
    vi.spyOn(api, "verifyCashfreeOrder").mockResolvedValue({
      order: {
        ...cfOrder,
        order_status: "PAID",
        cf_payment_id: "cf_pay_99887766",
        payment_method: "upi",
        dummy_instrument: "Cashfree Sandbox (upi)",
        credited: true,
        receipt_number: "RCP-WLT-20261204-001",
        ledger_transaction_id: "TX-LEDGER-5544",
        paid_at: "2026-12-04T15:30:00.000Z",
      },
      balance_paise: 250000,
      balance_rupees: 2500,
      credited_now: true,
      label: "CASHFREE SANDBOX — NO REAL MONEY",
    });

    renderWithQuery(
      <div className="shell">
        <aside className="sidebar">Wallet Sidebar Menu</aside>
        <WalletFeature me={WALLET_CUSTOMER} mode="wallet" defaultOpenTopUp={true} />
      </div>,
    );

    const continueBtn = await screen.findByTestId("continue-to-checkout-btn");
    await waitFor(() => expect(continueBtn.textContent).toContain("Pay via Cashfree Sandbox"));
    expect(screen.queryByTestId("printable-wallet-receipt")).toBeNull();

    fireEvent.click(continueBtn);

    const viewReceiptBtn = await screen.findByTestId("view-receipt-btn");
    expect(screen.queryByTestId("printable-wallet-receipt")).toBeNull();

    fireEvent.click(viewReceiptBtn);

    const portal = await screen.findByTestId("printable-wallet-receipt");
    expect(portal.textContent).toContain("RCP-WLT-20261204-001");
    expect(portal.textContent).toContain("cf_pay_99887766");
    expect(portal.textContent).toContain("DEMO PAYMENT — NO REAL MONEY");
    expect(portal.textContent).not.toContain("Wallet Sidebar Menu");

    fireEvent.click(screen.getByRole("button", { name: /Print Receipt/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(document.body.classList.contains("facepay-printing-receipt")).toBe(true);
  });

  it("enforces single-page white background @media print isolation rules in globals.css", () => {
    const css = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/globals.css"),
      "utf8",
    );
    expect(css).toContain("@media print");
    expect(css).toContain("background: #ffffff !important;");
    expect(css).toContain("body.facepay-printing-receipt > *:not(.facepay-print-receipt-root)");
    expect(css).toContain("box-sizing: border-box;");
    expect(css).toContain("max-width: 78mm;");
    expect(css).toContain("break-inside: avoid;");
  });
});
