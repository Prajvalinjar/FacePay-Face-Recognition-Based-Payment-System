// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MerchantApprovalsFeature } from "@/features/admin/merchant-approvals";
import { api } from "@/lib/api/client";

vi.mock("@/lib/api/client", () => ({
  api: {
    adminMerchants: vi.fn(),
    decideMerchantApproval: vi.fn(),
  },
}));

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("Admin Merchant Approvals UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders pending merchants and approves with Store + POS provisioning feedback", async () => {
    vi.mocked(api.adminMerchants).mockResolvedValue([
      {
        user_id: "USR-STORE-PENDING-1",
        name: "Sunrise Groceries",
        email: "sunrise@facepay.local",
        workspace: "Sunrise Groceries's Workspace",
        status: "pending",
        store_id: null,
        device_id: null,
        wallet_status: "active",
        created_at: "2026-11-28T10:00:00Z",
      },
    ]);

    vi.mocked(api.decideMerchantApproval).mockResolvedValueOnce({
      user_id: "USR-STORE-PENDING-1",
      name: "Sunrise Groceries",
      email: "sunrise@facepay.local",
      status: "active",
      store_id: "STR-1234ABCD",
      store_name: "Sunrise Groceries",
      store_status: "Active",
      device_id: "DEV-5678EFGH",
      device_name: "Sunrise Groceries - POS Terminal #01",
      device_status: "Active",
      wallet_id: "WLT-1",
      store_provisioned: true,
      device_provisioned: true,
      idempotent: false,
    });

    renderWithQuery(<MerchantApprovalsFeature />);

    expect(await screen.findByText("Sunrise Groceries")).toBeInTheDocument();
    expect(screen.getByText("sunrise@facepay.local")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("approve-merchant-USR-STORE-PENDING-1"));

    await waitFor(() => {
      expect(api.decideMerchantApproval).toHaveBeenCalledWith("USR-STORE-PENDING-1", {
        decision: "approve",
        notes: undefined,
      });
    });

    expect(await screen.findByTestId("merchant-approval-feedback")).toHaveTextContent(
      /STR-1234ABCD.*DEV-5678EFGH/,
    );
  });

  it("displays API error without showing empty-state message when fetch fails", async () => {
    vi.mocked(api.adminMerchants).mockRejectedValueOnce(new Error("Endpoint unavailable."));

    renderWithQuery(<MerchantApprovalsFeature />);

    expect(await screen.findByText("Endpoint unavailable.")).toBeInTheDocument();
    expect(
      screen.queryByText(/No pending merchant registrations found\./i),
    ).not.toBeInTheDocument();
  });
});
