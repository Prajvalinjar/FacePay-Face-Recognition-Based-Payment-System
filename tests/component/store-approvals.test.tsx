// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/[...path]/route";
import { parseResponse } from "@/lib/api/protocol";
import { api } from "@/lib/api/client";
import { PendingStoreApprovals } from "@/features/admin/pending-store-approvals";
import { Directory } from "@/features/admin/directory";

function renderWithQuery(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Admin store approval API proxy, protocol validation, and Merchant Network UI", () => {
  it("allows admin store approval routes with strict HTTP methods and rejects unauthorized paths", async () => {
    const badMethod = await POST(new NextRequest("http://localhost:3000/api/admin/stores/pending", { method: "POST", body: "{}" }), {
      params: Promise.resolve({ path: ["admin", "stores", "pending"] }),
    });
    expect(badMethod.status).toBe(405);

    const badGet = await GET(new NextRequest("http://localhost:3000/api/admin/stores/USR-1/approve"), {
      params: Promise.resolve({ path: ["admin", "stores", "USR-1", "approve"] }),
    });
    expect(badGet.status).toBe(405);

    const unknownPath = await GET(new NextRequest("http://localhost:3000/api/admin/stores/USR-1/hack"), {
      params: Promise.resolve({ path: ["admin", "stores", "USR-1", "hack"] }),
    });
    expect(unknownPath.status).toBe(404);
  });

  it("validates pending stores list and approve/reject responses in parseResponse", () => {
    const pendingParsed = parseResponse("admin/stores/pending", "GET", [
      {
        user_id: "USR-S1",
        name: "Demo Store",
        email: "store1@example.com",
        status: "pending",
        registered_at: "2026-12-03T10:00:00Z",
      },
    ]) as Array<{ user_id: string }>;
    expect(Array.isArray(pendingParsed)).toBe(true);
    expect(pendingParsed[0].user_id).toBe("USR-S1");

    const decisionParsed = parseResponse("admin/stores/USR-S1/approve", "POST", {
      user_id: "USR-S1",
      name: "Demo Store",
      email: "store1@example.com",
      status: "active",
      decision: "approve",
      store_id: "STR-123",
      audit_log_id: "AUD-1",
      message: "Approved",
    }) as { status: string };
    expect(decisionParsed.status).toBe("active");

    expect(() => parseResponse("admin/stores/pending", "GET", { invalid: true })).toThrow();
  });

  it("renders Pending Store Approvals inside Admin Merchant Network, requires confirmation/reason, and avoids empty state on error", async () => {
    const fetchSpy = vi
      .spyOn(api, "pendingStores")
      .mockRejectedValueOnce(new Error("Forbidden for role"))
      .mockResolvedValueOnce([
        {
          user_id: "USR-PEND-1",
          name: "Metro Fresh Mart",
          email: "metro@example.com",
          status: "pending",
          registered_at: "2026-12-03T10:00:00Z",
          store_id: null,
          store_name: null,
        },
      ])
      .mockResolvedValueOnce([]);

    vi.spyOn(api, "records").mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pages: 1,
    });

    const approveSpy = vi.spyOn(api, "approveStore").mockResolvedValue({
      user_id: "USR-PEND-1",
      name: "Metro Fresh Mart",
      email: "metro@example.com",
      status: "active",
      decision: "approve",
      store_id: "STR-NEW-1",
      store_name: "Metro Fresh Mart",
      store_status: "Active",
      device_id: "DEV-NEW-1",
      audit_log_id: "AUD-APP-1",
      message: "Store 'Metro Fresh Mart' approved and activated.",
    });

    renderWithQuery(<Directory role="admin" resource="stores" />);

    // Error state must NOT simultaneously show Empty state
    await waitFor(() => {
      expect(screen.getByText(/Forbidden for role/i)).toBeTruthy();
    });
    expect(screen.queryByText(/No pending store registrations right now/i)).toBeNull();

    // Retry loads pending store row
    const retryButtons = screen.getAllByRole("button", { name: /Retry/i });
    fireEvent.click(retryButtons[0]);

    await waitFor(() => {
      expect(screen.getByText("Metro Fresh Mart")).toBeTruthy();
      expect(screen.getByText("metro@example.com")).toBeTruthy();
    });

    // Click Approve -> opens confirmation dialog first
    fireEvent.click(screen.getByTestId("approve-store-USR-PEND-1"));
    expect(screen.getByText(/Confirm Store Approval/i)).toBeTruthy();
    expect(approveSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("confirm-approve-store"));
    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith("USR-PEND-1");
      expect(screen.getByTestId("store-approval-feedback").textContent).toContain("approved and activated");
    });

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      expect(screen.getByText(/No pending store registrations right now/i)).toBeTruthy();
    });
  });

  it("enforces mandatory rejection reason before submitting reject decision", async () => {
    vi.spyOn(api, "pendingStores")
      .mockResolvedValueOnce([
        {
          user_id: "USR-PEND-2",
          name: "City Electronics",
          email: "city@example.com",
          status: "pending",
          registered_at: "2026-12-03T11:00:00Z",
        },
      ])
      .mockResolvedValueOnce([]);

    const rejectSpy = vi.spyOn(api, "rejectStore").mockResolvedValue({
      user_id: "USR-PEND-2",
      name: "City Electronics",
      email: "city@example.com",
      status: "rejected",
      decision: "reject",
      reason: "Incomplete store verification",
      audit_log_id: "AUD-REJ-1",
      message: "Store 'City Electronics' registration rejected.",
    });

    renderWithQuery(<PendingStoreApprovals />);

    await waitFor(() => {
      expect(screen.getByText("City Electronics")).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId("reject-store-USR-PEND-2"));
    fireEvent.click(screen.getByTestId("confirm-reject-store"));

    expect(screen.getByText(/Please provide a rejection reason/i)).toBeTruthy();
    expect(rejectSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId("reject-store-reason"), {
      target: { value: "Incomplete store verification" },
    });
    fireEvent.click(screen.getByTestId("confirm-reject-store"));

    await waitFor(() => {
      expect(rejectSpy).toHaveBeenCalledWith("USR-PEND-2", "Incomplete store verification");
      expect(screen.getByTestId("store-approval-feedback").textContent).toContain("rejected");
    });
  });
});
