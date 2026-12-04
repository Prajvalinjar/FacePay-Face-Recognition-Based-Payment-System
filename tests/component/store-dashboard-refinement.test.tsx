// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { nav } from "@/components/layout/navigation";
import { api } from "@/lib/api/client";
import { PaymentAudioProvider } from "@/context/payment-audio-context";
import { SoundboxTopbarPill } from "@/components/soundbox/SoundboxTopbarPill";
import { MerchantOverviewFeature } from "@/features/merchant/merchant-overview";
import { MerchantTransactionsFeature } from "@/features/merchant/merchant-transactions";
import { MerchantReportsFeature } from "@/features/merchant/merchant-reports";
import { MerchantTerminalsFeature } from "@/features/merchant/merchant-terminals";
import { PaymentTerminalFeature } from "@/features/payment/payment-terminal";
import { Identify } from "@/features/identification/identify";
import { generateOrderReference } from "@/features/merchant/store-helpers";
import * as audioEngine from "@/lib/audio/payment-audio";
import type { MerchantTransactionRecord } from "@/types";

// Recharts ResponsiveContainer needs ResizeObserver in jsdom
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { ResizeObserver: typeof ResizeObserverMock }).ResizeObserver = ResizeObserverMock;

function renderWithProviders(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PaymentAudioProvider>{ui}</PaymentAudioProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "ok",
        backend_reachable: true,
        backend_status: "healthy",
        mock_mode: false,
      }),
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Store Dashboard Final Refinement", () => {
  it("exposes clean Store sidebar navigation without Settlements or hardware terminology", () => {
    const storeItems = nav.store.flatMap((g) => g.items);
    expect(storeItems.map((i) => i.label)).toEqual([
      "Overview",
      "Payment Requests",
      "Transactions",
      "POS Terminals",
      "Refunds",
      "Reports & Analytics",
      "Identify Customer",
      "Settings",
    ]);
    expect(storeItems.some((i) => i.slug === "settlements")).toBe(false);
    expect(storeItems.some((i) => /hardware/i.test(i.label))).toBe(false);
  });

  it("excludes pending, failed, cancelled, and expired sessions from Recent Successful Payments and avoids fake hardware claims", async () => {
    const nowIso = new Date().toISOString();
    const txs: MerchantTransactionRecord[] = [
      {
        id: "PAY-WAIT-250",
        customer_name: "Customer",
        amount_rupees: 250,
        status: "AWAITING_SCAN",
        terminal_id: "DEV-POS-99",
        created_at: nowIso,
      },
      {
        id: "PAY-WAIT-500",
        customer_name: "Customer",
        amount_rupees: 500,
        status: "CREATED",
        terminal_id: "DEV-POS-99",
        created_at: nowIso,
      },
      {
        id: "PAY-CANCEL-500",
        customer_name: "Rohan Kulkarni",
        amount_rupees: 500,
        status: "CANCELLED",
        terminal_id: "DEV-POS-99",
        created_at: nowIso,
      },
      {
        id: "PAY-FAIL-500",
        customer_name: "Meera Nair",
        amount_rupees: 500,
        status: "FAILED",
        terminal_id: "DEV-POS-99",
        created_at: nowIso,
      },
      {
        id: "PAY-OK-750",
        customer_name: "Ananya Sharma",
        amount_rupees: 750,
        status: "SUCCEEDED",
        terminal_id: "DEV-POS-99",
        receipt_number: "RCP-20261204-OK750",
        created_at: nowIso,
      },
    ];

    vi.spyOn(api, "merchantTransactions").mockResolvedValue(txs);
    vi.spyOn(api, "merchantDevices").mockResolvedValue({
      stores: [{ id: "STR-STG-1", name: "Campus Bookshop", status: "Active" }],
      devices: [
        {
          id: "DEV-POS-99",
          store_id: "STR-STG-1",
          store_name: "Campus Bookshop",
          name: "Front Desk Web POS",
          device_type: "browser-rgb",
          status: "Active",
          ready: true,
          message: "Online",
        },
      ],
    });

    renderWithProviders(<MerchantOverviewFeature />);

    expect(await screen.findByText("Campus Bookshop")).toBeTruthy();
    expect(await screen.findByText("Ananya Sharma")).toBeTruthy();

    // Pending / failed / cancelled payments must NEVER appear in Recent Successful Payments
    expect(screen.queryByText("PAY-WAIT-250")).toBeNull();
    expect(screen.queryByText("PAY-WAIT-500")).toBeNull();
    expect(screen.queryByText("PAY-CANCEL-500")).toBeNull();
    expect(screen.queryByText("PAY-FAIL-500")).toBeNull();
    expect(screen.queryByText(/Customer: Customer/i)).toBeNull();

    // Fake hardware, fake figures, and duplicate hero CTAs must be absent
    expect(screen.queryByText(/Quick ₹850 Checkout/i)).toBeNull();
    expect(screen.queryByText(/Open Terminal POS/i)).toBeNull();
    expect(screen.queryByText(/ESP32/i)).toBeNull();
    expect(screen.queryByText(/COM4/i)).toBeNull();
    expect(screen.queryByText(/112mm/i)).toBeNull();
    expect(screen.queryByText(/30 FPS/i)).toBeNull();
    expect(screen.queryByText(/PALMPAY-TERM-001/i)).toBeNull();
    expect(screen.queryByText(/v3\.2\.1/i)).toBeNull();
    expect(screen.queryByText(/2,23,470/)).toBeNull();

    expect(screen.getAllByRole("link", { name: /Quick Checkout/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: /Check Service Status/i })).toBeTruthy();
  });

  it("filters Transactions accurately and never marks pending or failed rows as Biometric Verified", async () => {
    const nowIso = new Date().toISOString();
    vi.spyOn(api, "merchantTransactions").mockResolvedValue([
      {
        id: "PAY-SUCC-1",
        customer_name: "Ananya Sharma",
        amount_rupees: 250,
        status: "SUCCEEDED",
        terminal_id: "DEV-1",
        receipt_number: "RCP-101",
        created_at: nowIso,
      },
      {
        id: "PAY-PEND-1",
        customer_name: "Customer",
        amount_rupees: 500,
        status: "AWAITING_SCAN",
        terminal_id: "DEV-1",
        created_at: nowIso,
      },
      {
        id: "PAY-CANC-1",
        customer_name: "Customer",
        amount_rupees: 500,
        status: "CANCELLED",
        terminal_id: "DEV-1",
        created_at: nowIso,
      },
    ]);

    renderWithProviders(<MerchantTransactionsFeature />);

    expect(await screen.findByText("PAY-SUCC-1")).toBeTruthy();
    expect(screen.getByText(/1 SUCCEEDED settlement/i)).toBeTruthy();
    expect(screen.getAllByText("Customer unavailable").length).toBe(2);

    fireEvent.click(screen.getByRole("button", { name: /^Pending$/i }));
    expect(screen.queryByText("PAY-SUCC-1")).toBeNull();
    expect(screen.getByText("PAY-PEND-1")).toBeTruthy();
    expect(screen.queryByText(/Biometric Verified & Settled/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^Succeeded$/i }));
    expect(screen.getByText("PAY-SUCC-1")).toBeTruthy();
    expect(screen.queryByText("PAY-PEND-1")).toBeNull();
  });

  it("generates unique Order References across requests without hardcoded FP-2026-00128 or duplicate sound pills", async () => {
    const r1 = generateOrderReference();
    const r2 = generateOrderReference();
    expect(r1).not.toBe(r2);
    expect(r1).not.toBe("FP-2026-00128");
    expect(r1).toMatch(/^FP-\d{4}-[A-Z0-9-]+$/);

    vi.spyOn(api, "merchantDevices").mockResolvedValue({
      stores: [{ id: "STR-1", name: "Campus Cafe", status: "Active" }],
      devices: [
        {
          id: "DEV-CAFE-1",
          store_id: "STR-1",
          store_name: "Campus Cafe",
          name: "Counter 1",
          device_type: "browser-rgb",
          status: "Active",
          ready: true,
          message: "Online",
        },
      ],
    });
    vi.spyOn(api, "createPayment").mockResolvedValue({
      id: "PAY-CREATED-250",
      store_id: "STR-1",
      device_id: "DEV-CAFE-1",
      merchant_user_id: "USR-M-1",
      amount_paise: 25000,
      amount_rupees: 250,
      status: "AWAITING_SCAN",
      expires_at: new Date(Date.now() + 120_000).toISOString(),
      created_at: new Date().toISOString(),
    });

    renderWithProviders(<PaymentTerminalFeature mock={false} />);
    await screen.findByDisplayValue(/Counter 1/i);

    const orderInput = screen.getByLabelText(/Order Reference/i) as HTMLInputElement;
    const initialOrderId = orderInput.value;
    expect(initialOrderId).not.toBe("FP-2026-00128");

    fireEvent.click(screen.getByRole("button", { name: /Regenerate/i }));
    const regeneratedOrderId = orderInput.value;
    expect(regeneratedOrderId).not.toBe(initialOrderId);

    // No duplicate sound button inside payment-terminal page body
    expect(screen.queryByText(/Enable Payment Sound/i)).toBeNull();

    // Select ₹250 and submit; order ID stays locked while session active
    fireEvent.click(screen.getByRole("button", { name: /₹250/i }));
    fireEvent.click(screen.getByRole("button", { name: /Request Contactless Payment/i }));
    await screen.findByText(/PAY-CREATED-250/);
    expect(orderInput.disabled).toBe(true);

    // Cancel / Reset issues the next unique Order Reference while preserving ₹250
    fireEvent.click(screen.getByRole("button", { name: /Cancel \/ Reset Request/i }));
    expect(orderInput.disabled).toBe(false);
    expect(orderInput.value).not.toBe(regeneratedOrderId);
  });

  it("renders honest Soundbox autoplay state and persists mute/unmute toggles", async () => {
    const unlockSpy = vi.spyOn(audioEngine, "unlockAudioContext").mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    vi.spyOn(audioEngine, "playTestChime").mockResolvedValue();

    renderWithProviders(<SoundboxTopbarPill />);

    // Initially needs user interaction; must NOT claim Sound On
    const enableBtn = screen.getByRole("button", { name: /Enable Sound/i });
    fireEvent.click(enableBtn);

    await waitFor(() => expect(unlockSpy).toHaveBeenCalledTimes(1));
    // First unlock was blocked -> still must not claim active
    expect(screen.queryByRole("button", { name: /Mute payment sound/i })).toBeNull();

    // Second click succeeds -> switches to Sound On
    fireEvent.click(screen.getByRole("button", { name: /Enable Sound/i }));
    const activeBtn = await screen.findByRole("button", { name: /Mute payment sound/i });
    expect(activeBtn.textContent).toContain("Sound On");

    // Clicking toggles to Sound Off cleanly and persists to localStorage
    fireEvent.click(activeBtn);
    expect(await screen.findByRole("button", { name: /Turn payment sound on/i })).toBeTruthy();
    expect(localStorage.getItem("facepay_soundbox_enabled")).toBe("false");
  });

  it("renders distinct Reports & Analytics and POS Terminals pages with honest empty states", async () => {
    vi.spyOn(api, "merchantTransactions").mockResolvedValue([]);
    vi.spyOn(api, "merchantDevices").mockResolvedValue({
      stores: [{ id: "STR-1", name: "Campus Cafe", status: "Active" }],
      devices: [],
    });

    const { unmount } = renderWithProviders(<MerchantReportsFeature />);
    expect(await screen.findByText(/No transactions for this period\./i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Last 7 Days/i })).toBeTruthy();
    unmount();

    renderWithProviders(<MerchantTerminalsFeature />);
    expect(await screen.findByText(/No POS terminals registered yet/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Register POS Terminal/i })).toBeTruthy();
    expect(screen.queryByText(/Browser Camera Readiness/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /Recheck Camera Permissions/i })).toBeNull();
  });

  it("renders Identify Customer with live Browser Camera above POS Terminal and no Capture Method or Registered Face Scanner", async () => {
    vi.spyOn(api, "records").mockResolvedValue({
      items: [
        {
          id: "DEV-POS-1",
          name: "POS Terminal Alpha (Counter 1)",
          detail: "browser-rgb",
          status: "Active",
          created: new Date().toISOString(),
        },
      ],
      total: 1,
      page: 1,
      pages: 1,
    });

    const { container } = renderWithProviders(<Identify mock={false} />);
    const startCameraBtn = await screen.findByRole("button", { name: /Start camera/i });
    const terminalSelect = screen.getByLabelText(/POS Terminal/i);

    // Live camera section sits higher in DOM than the POS Terminal selector
    expect(startCameraBtn.compareDocumentPosition(terminalSelect) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(screen.queryByText(/Capture Method/i)).toBeNull();
    expect(screen.queryByText(/Registered Face Scanner/i)).toBeNull();
    expect(screen.queryByText(/Active scanner/i)).toBeNull();
    expect(container.textContent).toContain("POS Terminal");
  });
});
