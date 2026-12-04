// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WalletFeature } from "@/features/wallet/wallet";
import {
  computeTransactionActivityStats,
  computeWalletAccountStats,
  enrichWalletTransactions,
} from "@/features/wallet/wallet-analytics";
import { api } from "@/lib/api/client";
import type { Person, Transaction, Wallet } from "@/types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

const CUSTOMER: Person = {
  id: "USR-DIFF-1",
  name: "Aarav Sharma",
  email: "aarav@facepay.local",
  role: "user",
  phone: "+919876543210",
  email_verified: true,
  identity_verified: true,
  payment_eligible: true,
  has_active_biometric: true,
  biometric_canonical_status: "ACTIVE",
};

const SAMPLE_WALLET: Wallet = {
  id: "WLT-8801",
  user_id: "USR-DIFF-1",
  balance_paise: 175000,
  balance_rupees: 1750,
  currency: "INR",
  wallet_type: "customer",
  status: "active",
  daily_spent_paise: 50000,
  daily_limit_paise: 2500000,
};

const SAMPLE_TRANSACTIONS: Transaction[] = [
  {
    id: "TX-TOPUP-1",
    transaction_type: "topup",
    direction: "credit",
    amount_paise: 200000,
    amount_rupees: 2000,
    description: "Wallet Top-Up via Cashfree",
    counterparty: "Cashfree Sandbox",
    receipt_number: "RCP-TOP-001",
    biometric_verified: false,
    status: "SUCCEEDED",
    created_at: "2026-12-04T09:00:00.000Z",
    entries: [
      {
        id: "ENT-1",
        entry_type: "credit",
        amount_paise: 200000,
        amount_rupees: 2000,
        balance_after_rupees: 2000,
        created_at: "2026-12-04T09:00:00.000Z",
      },
    ],
  },
  {
    id: "TX-PAY-1",
    transaction_type: "payment",
    direction: "debit",
    amount_paise: 50000,
    amount_rupees: 500,
    description: "FacePay Checkout at FreshMart Express",
    counterparty: "FreshMart Express",
    receipt_number: "RCP-PAY-501",
    biometric_verified: true,
    status: "SUCCEEDED",
    created_at: "2026-12-04T10:30:00.000Z",
    entries: [
      {
        id: "ENT-2",
        entry_type: "debit",
        amount_paise: 50000,
        amount_rupees: 500,
        balance_after_rupees: 1500,
        created_at: "2026-12-04T10:30:00.000Z",
      },
    ],
  },
  {
    id: "TX-REF-1",
    transaction_type: "refund",
    direction: "credit",
    amount_paise: 25000,
    amount_rupees: 250,
    description: "Partial Refund from FreshMart Express",
    counterparty: "FreshMart Express",
    receipt_number: "RCP-REF-201",
    biometric_verified: false,
    status: "SUCCEEDED",
    created_at: "2026-12-04T11:15:00.000Z",
    entries: [
      {
        id: "ENT-3",
        entry_type: "credit",
        amount_paise: 25000,
        amount_rupees: 250,
        balance_after_rupees: 1750,
        created_at: "2026-12-04T11:15:00.000Z",
      },
    ],
  },
  {
    id: "TX-FAIL-1",
    transaction_type: "payment",
    direction: "debit",
    amount_paise: 90000,
    amount_rupees: 900,
    description: "Declined Order at Campus Bookstore",
    counterparty: "Campus Bookstore",
    receipt_number: "RCP-FAIL-900",
    biometric_verified: true,
    status: "FAILED",
    created_at: "2026-12-04T12:00:00.000Z",
  },
];

function renderWithQuery(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, "wallet").mockResolvedValue(SAMPLE_WALLET);
  vi.spyOn(api, "walletHistory").mockResolvedValue({
    balance_paise: SAMPLE_WALLET.balance_paise,
    balance_rupees: SAMPLE_WALLET.balance_rupees,
    transactions: SAMPLE_TRANSACTIONS,
  });
  vi.spyOn(api, "gatewayConfig").mockResolvedValue({
    payment_mode: "sandbox",
    default_provider_mode: "demo_simulator",
    active_provider_mode: "demo_simulator",
    demo_mode_enabled: true,
    cashfree_configured: false,
    cashfree_env: "sandbox",
    cashfree_sdk_mode: "sandbox",
    cashfree_status_message: "Cashfree Sandbox Not Configured",
    demo_simulator_available: true,
    default_method: "demo_upi",
    label: "Demo Mode",
    payment_methods: [],
  });
  vi.spyOn(api, "gatewayOrders").mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Customer Wallet & Ledger vs Transactions differentiation", () => {
  it("computes accurate wallet accounting stats and transaction activity metrics without counting failed entries in balances", () => {
    const enriched = enrichWalletTransactions(SAMPLE_TRANSACTIONS);
    const walletStats = computeWalletAccountStats(SAMPLE_WALLET, enriched);
    const activityStats = computeTransactionActivityStats(enriched);

    expect(walletStats.totalCredits).toBe(2250);
    expect(walletStats.totalDebits).toBe(500);
    expect(walletStats.netFlow).toBe(1750);
    expect(walletStats.refundTotal).toBe(250);
    expect(walletStats.lastTopUp?.amountRupees).toBe(2000);
    expect(walletStats.dailyUsagePercent).toBe(2);

    expect(activityStats.totalCount).toBe(4);
    expect(activityStats.successfulPaymentsCount).toBe(1);
    expect(activityStats.successfulPaymentsVolume).toBe(500);
    expect(activityStats.topUpCount).toBe(1);
    expect(activityStats.refundCount).toBe(1);
    expect(activityStats.largestTransaction?.id).toBe("TX-TOPUP-1");
    expect(activityStats.mostRecentMerchant?.name).toBe("FreshMart Express");
  });

  it("renders Wallet & Ledger as a financial account dashboard with statement columns, summary KPIs, insights, and wallet actions", async () => {
    renderWithQuery(<WalletFeature me={CUSTOMER} mode="wallet" />);

    await waitFor(() => {
      expect(screen.getByTestId("wallet-page-balance").textContent).toBe("₹1,750.00");
    });

    expect(screen.getByTestId("wallet-account-hero")).toBeTruthy();
    expect(screen.getByTestId("wallet-summary-cards")).toBeTruthy();
    expect(screen.getByTestId("wallet-insights-panel")).toBeTruthy();
    expect(screen.getByTestId("wallet-ledger-table-card")).toBeTruthy();
    expect(screen.queryByTestId("transactions-explorer-header")).toBeNull();

    // Actions visible
    expect(screen.getByRole("button", { name: /Add Money/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Send Money/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Face Enrollment/i })).toBeTruthy();

    // Summary stats visible
    const summaryText = screen.getByTestId("wallet-summary-cards").textContent ?? "";
    expect(summaryText).toContain("+₹2,250.00");
    expect(summaryText).toContain("-₹500.00");
    expect(summaryText).toContain("₹250.00");

    // Statement filter pills work
    const tableCard = screen.getByTestId("wallet-ledger-table-card");
    expect(tableCard.textContent).toContain("Account Statement & Ledger");
    expect(tableCard.textContent).toContain("RCP-PAY-501");

    fireEvent.click(screen.getByRole("button", { name: "Debits Only" }));
    expect(tableCard.textContent).toContain("FreshMart Express");
    expect(tableCard.textContent).not.toContain("RCP-TOP-001");
  });

  it("renders Transactions as a distinct activity explorer with search, category chips, status/sort filters, and receipt modal", async () => {
    renderWithQuery(<WalletFeature me={CUSTOMER} mode="transactions" />);

    const feed = await screen.findByTestId("transaction-activity-list");
    expect(screen.getByTestId("transactions-explorer-header")).toBeTruthy();
    expect(screen.queryByTestId("wallet-account-hero")).toBeNull();
    expect(screen.queryByTestId("wallet-ledger-table-card")).toBeNull();

    const summary = screen.getByTestId("transactions-summary-cards").textContent ?? "";
    expect(summary).toContain("Total Transactions");
    expect(summary).toContain("Successful Payments");
    expect(summary).toContain("Refund Transactions");
    expect(summary).toContain("Most Recent Merchant");
    expect(summary).toContain("FreshMart Express");
    expect(feed.textContent).toContain("FreshMart Express");
    expect(feed.textContent).toContain("Campus Bookstore");
    expect(feed.textContent).toContain("Biometric Verified");

    // Filter by category chip: Refunds
    fireEvent.click(screen.getByRole("button", { name: "Refunds" }));
    expect(feed.textContent).toContain("RCP-REF-201");
    expect(feed.textContent).not.toContain("RCP-PAY-501");

    // Reset filters
    fireEvent.click(screen.getByRole("button", { name: "Reset Filters" }));
    expect(feed.textContent).toContain("RCP-PAY-501");

    // Status filter: Failed Only
    fireEvent.change(screen.getByLabelText("Filter by status"), {
      target: { value: "failed" },
    });
    expect(feed.textContent).toContain("Campus Bookstore");
    expect(feed.textContent).not.toContain("RCP-TOP-001");

    // Search query
    fireEvent.change(screen.getByLabelText("Filter by status"), {
      target: { value: "all" },
    });
    fireEvent.change(screen.getByLabelText("Search transactions"), {
      target: { value: "FreshMart" },
    });
    expect(feed.textContent).toContain("FreshMart Express");
    expect(feed.textContent).not.toContain("Campus Bookstore");

    // Clicking a transaction card opens Receipt Details modal
    fireEvent.click(screen.getByText("RCP-PAY-501"));
    expect(screen.getByText("Transaction Receipt Details")).toBeTruthy();
  });
});
