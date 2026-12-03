// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { nav } from "@/components/layout/navigation";
import { api } from "@/lib/api/client";
import { AdminOverviewFeature } from "@/features/admin/admin-overview";
import { BiometricTrainingFeature } from "@/features/admin/biometric-training";
import { Settings } from "@/features/admin/settings";
import { AdminTransactionsFeature } from "@/features/admin/admin-transactions";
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

describe("Admin Dashboard Cleanup & Real Data Integration", () => {
  it("removes Device Fleet and Fraud Radar from admin sidebar while keeping core routes", () => {
    const adminPaths = nav.admin.flatMap((g) => g.items).map((n) => n.slug);
    expect(adminPaths).not.toContain("devices");
    expect(adminPaths).not.toContain("fraud-radar");
    expect(adminPaths).toEqual([
      "dashboard",
      "enrollment-reviews",
      "users",
      "stores",
      "transactions",
      "biometric-training",
      "audit",
      "settings",
    ]);
  });

  it("renders genuine zero/empty metrics without fake defaults and handles API errors via Failure", async () => {
    const spy = vi
      .spyOn(api, "adminOverview")
      .mockRejectedValueOnce(new Error("Telemetry backend offline"))
      .mockResolvedValueOnce({
        total_registered_users: 4,
        active_users: 3,
        pending_users: 1,
        active_merchants: 0,
        active_merchant_names: [],
        pending_store_approvals: 1,
        transactions_today: 0,
        transactions_cleared: 0,
        transactions_volume_paise: 0,
        transactions_volume_rupees: 0,
        total_settled_volume_rupees: 0,
        biometric_match_rate_pct: null,
        total_identification_attempts: 0,
        matched_identifications: 0,
        active_pos_devices: 0,
        online_pos_devices: 0,
        selected_date: "2026-12-03",
        peak_hour_label: null,
        has_hourly_transactions: false,
        hourly_volume: [],
        system_health: {
          api_status: "healthy",
          database_status: "connected",
          scrfd_available: true,
          arcface_available: true,
          minifasnet_v2_available: true,
          minifasnet_v1se_available: true,
          pad_ensemble_ready: true,
          pending_biometric_reviews: 0,
          pending_store_approvals: 1,
          checked_at: "2026-12-03T10:00:00Z",
          environment: "staging",
        },
        recent_activity: [],
      });

    renderWithQuery(<AdminOverviewFeature />);

    expect(await screen.findByText(/Telemetry backend offline/i)).toBeTruthy();
    expect(screen.queryByText(/99\.98% API UPTIME/i)).toBeNull();
    expect(screen.queryByText(/Bengaluru/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Retry|Try again/i }));

    expect(await screen.findByText(/API HEALTHY · DB CONNECTED/i)).toBeTruthy();
    expect(screen.getByText(/No data available/i)).toBeTruthy();
    expect(screen.getByText(/No transactions recorded for 2026-12-03/i)).toBeTruthy();
    expect(screen.getByText(/System Health & Readiness/i)).toBeTruthy();
    expect(screen.queryByText(/D-Mart, Starbucks/i)).toBeNull();
    expect(screen.queryByText(/Geographic Density/i)).toBeNull();
    expect(screen.queryByText(/9,38,220/i)).toBeNull();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("renders Biometric Models & Audit diagnostics without duplicating EnrollmentReviewQueue", async () => {
    vi.spyOn(api, "adminBiometricDiagnostics").mockResolvedValue({
      engine_status: [
        {
          key: "scrfd",
          name: "SCRFD Face Detector",
          stage: "Detection & Alignment",
          checkpoint: "buffalo_l/det_10g.onnx",
          available: true,
          protection: "5-point keypoint alignment",
          detail: "Active",
        },
      ],
      pad_ensemble_ready: true,
      recognition_diagnostics: {
        total_attempts: 0,
        matched: 0,
        unknown_user: 0,
        rejected: 0,
        liveness_rejections: 0,
        quality_rejections: 0,
        model_failures: 0,
        match_rate_pct: null,
      },
      model_info: {
        model_version: "arcface-r100-v1",
        preprocessing_version: "v2",
        embedding_dim: 512,
        similarity_threshold: 0.65,
        candidate_separation_margin: 0.08,
        duplicate_threshold: 0.85,
        pad_threshold: 0.55,
        thresholds_editable: false,
      },
      enrollment_status_counts: { active: 2 },
      pending_reviews_count: 3,
      recent_outcomes: [],
      recent_security_events: [],
      checked_at: "2026-12-03T10:00:00Z",
    });

    renderWithQuery(<BiometricTrainingFeature />);

    expect(await screen.findByText(/SCRFD Face Detector/i)).toBeTruthy();
    expect(screen.getByText(/3 remote biometric enrollment\(s\) awaiting review/i)).toBeTruthy();
    expect(screen.getByText(/No scans recorded/i)).toBeTruthy();
    expect(screen.getAllByText(/Read-Only/i).length).toBeGreaterThan(0);
    expect(screen.queryByTestId("admin-enrollment-review-queue")).toBeNull();
    expect(screen.queryByText(/Enrollment Review & Biometric Authorization Queue/i)).toBeNull();
  });

  it("renders useful Admin Settings sections, saves preferences, and toggles theme without destructive actions", async () => {
    vi.spyOn(api, "settings").mockResolvedValue({
      workspace: "FacePay Operations Console",
      pageSize: 10,
    });
    const saveSpy = vi.spyOn(api, "saveSettings").mockResolvedValue({
      workspace: "FacePay Staging Ops",
      pageSize: 25,
    });
    vi.spyOn(api, "adminSystemInfo").mockResolvedValue({
      environment: "staging",
      backend_version: "1.0.0",
      api_status: "healthy",
      database_status: "connected",
      payment_mode: "academic_demo_simulation",
      demo_mode: true,
      real_money_payments_enabled: false,
      automatic_wallet_settlement_enabled: false,
      biometric_recognition_ready: true,
      cookie_secure: true,
      session_max_age_seconds: 86400,
      admin_account: {
        id: "USR-ADM-1",
        name: "Super Admin",
        email: "admin@facepay.local",
        role: "admin",
        status: "active",
      },
      checked_at: "2026-12-03T10:00:00Z",
    });

    renderWithQuery(
      <Settings
        me={{
          id: "USR-ADM-1",
          name: "Super Admin",
          email: "admin@facepay.local",
          role: "admin",
          phone: "+919999999999",
        }}
      />,
    );

    expect(await screen.findByDisplayValue("FacePay Operations Console")).toBeTruthy();
    expect(await screen.findByText(/academic_demo_simulation/i)).toBeTruthy();
    expect(screen.getByText(/Disabled \(Academic Demo\)/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Workspace name/i), {
      target: { value: "FacePay Staging Ops" },
    });
    fireEvent.change(screen.getByLabelText(/Records per page/i), {
      target: { value: "25" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save settings/i }));

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith({
        workspace: "FacePay Staging Ops",
        pageSize: 25,
      });
    });

    fireEvent.click(screen.getByRole("button", { name: /Dark Mode/i }));
    expect(document.documentElement.dataset.theme).toBe("dark");

    // Ensure zero dangerous/destructive actions exist
    expect(screen.queryByText(/reset database/i)).toBeNull();
    expect(screen.queryByText(/delete all users/i)).toBeNull();
  });

  it("removes hardcoded merchant/customer/device fallbacks in AdminTransactionsFeature", async () => {
    vi.spyOn(api, "adminTransactions").mockResolvedValue([
      {
        id: "TXN-1",
        session_id: "SES-987654",
        receipt_number: "RCP-1001",
        amount_paise: 15000,
        amount_rupees: 150,
        status: "SUCCEEDED",
        customer_name: "Asha Rao",
        customer_email: null,
        store_name: null,
        device_id: null,
        created_at: "2026-12-03T10:00:00Z",
      },
    ]);

    renderWithQuery(<AdminTransactionsFeature />);

    expect(await screen.findByText("RCP-1001")).toBeTruthy();
    expect(screen.queryByText("D-Mart Retail")).toBeNull();
    expect(screen.queryByText("customer@facepay.local")).toBeNull();
    expect(screen.queryByText("FACEPAY-TERM-001")).toBeNull();
    expect(screen.queryByText(/PP-TXN-/i)).toBeNull();
  });

  it("displays Merchant POS Terminals inside Admin Merchant Network directory", async () => {
    vi.spyOn(api, "settings").mockResolvedValue({
      workspace: "FacePay",
      pageSize: 10,
    });
    vi.spyOn(api, "pendingStores").mockResolvedValue([]);
    vi.spyOn(api, "records").mockImplementation(async (resource) => {
      if (resource === "devices") {
        return {
          items: [
            {
              id: "DEV-POS-1",
              name: "Counter Terminal 1",
              detail: "browser-rgb • Gate A",
              storeId: "STR-1",
              status: "Active",
              created: "2026-12-03T10:00:00Z",
            },
          ],
          total: 1,
          page: 1,
          pages: 1,
        };
      }
      if (resource === "stores") {
        return {
          items: [
            {
              id: "STR-1",
              name: "Fresh Mart",
              detail: "Campus Road",
              status: "Active",
              created: "2026-12-03T10:00:00Z",
            },
          ],
          total: 1,
          page: 1,
          pages: 1,
        };
      }
      return { items: [], total: 0, page: 1, pages: 1 };
    });

    renderWithQuery(<Directory role="admin" resource="stores" />);

    expect(await screen.findByText("Merchant POS Terminals")).toBeTruthy();
    expect(await screen.findByText("Counter Terminal 1")).toBeTruthy();
  });
});
