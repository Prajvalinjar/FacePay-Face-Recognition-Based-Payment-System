// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PaymentAudioProvider } from "@/context/payment-audio-context";
import { PaymentTerminalFeature } from "@/features/payment/payment-terminal";
import {
  PrintablePaymentReceipt,
  canPrintPaymentReceipt,
} from "@/features/payment/printable-payment-receipt";
import { api } from "@/lib/api/client";
import type { Capture, PaymentSession } from "@/types";

vi.mock("@/components/camera/biometric-camera-scanner", () => ({
  BiometricCameraScanner: ({
    onCaptureFrame,
  }: {
    onCaptureFrame: (cap: Capture) => void;
  }) => (
    <button
      type="button"
      data-testid="mock-face-capture"
      onClick={() =>
        onCaptureFrame({
          source: "browser-rgb",
          sampleId: "sample-receipt-test",
          image: "data:image/jpeg;base64,ZmFrZQ==",
        })
      }
    >
      Trigger Mock Capture
    </button>
  ),
}));

const BASE_RECEIPT = {
  id: "rcp-1",
  receipt_number: "RCP-20261204-AUTH01",
  merchant_name: "Central Market",
  customer_name: "Prajval Injar",
  amount_paise: 50000,
  amount_rupees: 500,
  timestamp: "2026-12-04T13:33:00.000Z",
};

const SUCCEEDED_SESSION: PaymentSession = {
  id: "pay-sess-auth-001",
  store_id: "STR-1",
  device_id: "DEV-101",
  merchant_user_id: "merchant-1",
  customer_user_id: "cust-1",
  customer_name: "Prajval Injar",
  amount_paise: 50000,
  amount_rupees: 500,
  status: "SUCCEEDED",
  receipt: BASE_RECEIPT,
  created_at: "2026-12-04T13:32:00.000Z",
  expires_at: "2026-12-04T13:35:00.000Z",
};

function renderTerminal() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PaymentAudioProvider>
        <div className="shell">
          <aside className="sidebar">Store Management Sidebar</aside>
          <main className="main-content">
            <PaymentTerminalFeature mock={false} />
          </main>
        </div>
      </PaymentAudioProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  document.body.classList.remove("facepay-printing-receipt");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.classList.remove("facepay-printing-receipt");
});

describe("Payment receipt print isolation", () => {
  it("allows printing only when session status is SUCCEEDED with an authentic server receipt", () => {
    expect(canPrintPaymentReceipt(null)).toBe(false);
    expect(canPrintPaymentReceipt(undefined)).toBe(false);
    for (const status of [
      "CREATED",
      "AWAITING_SCAN",
      "AWAITING_AUTHORIZATION",
      "FAILED",
      "EXPIRED",
      "CANCELLED",
    ] as const) {
      expect(
        canPrintPaymentReceipt({
          ...SUCCEEDED_SESSION,
          status,
        }),
      ).toBe(false);
    }

    expect(
      canPrintPaymentReceipt({
        ...SUCCEEDED_SESSION,
        receipt: undefined,
      }),
    ).toBe(false);

    expect(
      canPrintPaymentReceipt({
        ...SUCCEEDED_SESSION,
        receipt: { ...BASE_RECEIPT, receipt_number: "   " },
      }),
    ).toBe(false);

    expect(canPrintPaymentReceipt(SUCCEEDED_SESSION)).toBe(true);
  });

  it("renders a standalone print-only portal with authentic receipt fields and no dashboard UI", async () => {
    render(
      <div className="shell">
        <aside>Store Management Navigation</aside>
        <div>Create Contactless Payment Request</div>
        <PrintablePaymentReceipt
          session={SUCCEEDED_SESSION}
          orderRef="FP-2026-00999"
          terminalId="DEV-101"
          storeName="Central Market"
        />
      </div>,
    );

    const portal = await screen.findByTestId("printable-payment-receipt");
    expect(portal.parentElement).toBe(document.body);
    expect(portal.className).toContain("facepay-print-receipt-root");

    const text = portal.textContent ?? "";
    expect(text).toContain("Payment Successful");
    expect(text).toContain("₹500.00");
    expect(text).toContain("Central Market");
    expect(text).toContain("Prajval Injar");
    expect(text).toContain("RCP-20261204-AUTH01");
    expect(text).toContain("pay-sess-auth-001");
    expect(text).toContain("FP-2026-00999");
    expect(text).toContain("DEV-101");

    // Must not leak Store sidebar, payment form, camera, or action buttons
    expect(text).not.toContain("Store Management Navigation");
    expect(text).not.toContain("Create Contactless Payment Request");
    expect(text).not.toContain("Print Receipt");
    expect(text).not.toContain("New Checkout");
  });

  it("shows neutral customer fallback instead of generic 'Customer' when customer name is absent", async () => {
    render(
      <PrintablePaymentReceipt
        session={{
          ...SUCCEEDED_SESSION,
          customer_name: "Customer",
          receipt: { ...BASE_RECEIPT, customer_name: "Customer" },
        }}
        orderRef="FP-2026-00123"
      />,
    );

    const portal = await screen.findByTestId("printable-payment-receipt");
    expect(portal.textContent).toContain("Customer unavailable");
  });

  it("prints only after backend SUCCEEDED authorization, adds print body class, and cleans up on afterprint", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});

    vi.spyOn(api, "merchantDevices").mockResolvedValue({
      stores: [{ id: "STR-1", name: "Central Market", status: "Active" }],
      devices: [
        {
          id: "DEV-101",
          store_id: "STR-1",
          store_name: "Central Market",
          name: "POS Terminal Alpha",
          device_type: "browser-rgb",
          status: "Active",
          ready: true,
          message: "Online",
        },
      ],
    });

    vi.spyOn(api, "createPayment").mockResolvedValue({
      ...SUCCEEDED_SESSION,
      status: "AWAITING_SCAN",
      customer_user_id: undefined,
      customer_name: undefined,
      receipt: undefined,
    });

    vi.spyOn(api, "scanPayment").mockResolvedValue({
      ...SUCCEEDED_SESSION,
      status: "AWAITING_AUTHORIZATION",
      capture_auth_token: "cap-auth-1",
      receipt: undefined,
    });

    vi.spyOn(api, "authorizePayment").mockResolvedValue(SUCCEEDED_SESSION);

    renderTerminal();

    // No printable portal exists before payment succeeds
    expect(screen.queryByTestId("printable-payment-receipt")).toBeNull();

    const submitBtn = (await screen.findByRole("button", {
      name: /Request Contactless Payment/i,
    })) as HTMLButtonElement;
    await waitFor(() => expect(submitBtn.disabled).toBe(false));
    fireEvent.click(submitBtn);

    const mockCapture = await screen.findByTestId("mock-face-capture");
    fireEvent.click(mockCapture);

    const authBtn = await screen.findByRole("button", {
      name: /Authorize & Pay/i,
    });
    fireEvent.click(authBtn);

    const printBtn = (await screen.findByRole("button", {
      name: /Print Receipt/i,
    })) as HTMLButtonElement;
    expect(printBtn.disabled).toBe(false);

    const portal = await screen.findByTestId("printable-payment-receipt");
    expect(portal.textContent).toContain("Payment Successful");
    expect(portal.textContent).toContain("RCP-20261204-AUTH01");
    expect(portal.textContent).not.toContain("Store Management Sidebar");
    expect(portal.textContent).not.toContain("Create Contactless Payment Request");

    fireEvent.click(printBtn);
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(document.body.classList.contains("facepay-printing-receipt")).toBe(true);

    fireEvent(window, new Event("afterprint"));
    expect(document.body.classList.contains("facepay-printing-receipt")).toBe(false);
  });

  it("keeps Print Receipt disabled if SUCCEEDED response lacks an authentic receipt", async () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});

    vi.spyOn(api, "merchantDevices").mockResolvedValue({
      stores: [{ id: "STR-1", name: "Central Market", status: "Active" }],
      devices: [
        {
          id: "DEV-101",
          store_id: "STR-1",
          store_name: "Central Market",
          name: "POS Terminal Alpha",
          device_type: "browser-rgb",
          status: "Active",
          ready: true,
          message: "Online",
        },
      ],
    });

    vi.spyOn(api, "createPayment").mockResolvedValue({
      ...SUCCEEDED_SESSION,
      status: "AWAITING_SCAN",
      receipt: undefined,
    });

    vi.spyOn(api, "scanPayment").mockResolvedValue({
      ...SUCCEEDED_SESSION,
      status: "AWAITING_AUTHORIZATION",
      capture_auth_token: "cap-auth-1",
      receipt: undefined,
    });

    vi.spyOn(api, "authorizePayment").mockResolvedValue({
      ...SUCCEEDED_SESSION,
      receipt: undefined,
    });

    renderTerminal();

    const submitBtn = (await screen.findByRole("button", {
      name: /Request Contactless Payment/i,
    })) as HTMLButtonElement;
    await waitFor(() => expect(submitBtn.disabled).toBe(false));
    fireEvent.click(submitBtn);

    fireEvent.click(await screen.findByTestId("mock-face-capture"));
    fireEvent.click(await screen.findByRole("button", { name: /Authorize & Pay/i }));

    const printBtn = (await screen.findByRole("button", {
      name: /Print Receipt/i,
    })) as HTMLButtonElement;
    expect(printBtn.disabled).toBe(true);
    expect(screen.queryByTestId("printable-payment-receipt")).toBeNull();
    fireEvent.click(printBtn);
    expect(printSpy).not.toHaveBeenCalled();
  });

  it("includes @media print isolation rules in globals.css hiding non-receipt page chrome", () => {
    const css = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/globals.css"),
      "utf8",
    );
    expect(css).toMatch(/\.facepay-print-receipt-root\s*\{\s*display:\s*none;/);
    expect(css).toContain("@media print");
    expect(css).toContain(
      "body.facepay-printing-receipt > *:not(.facepay-print-receipt-root)",
    );
    expect(css).toContain("max-width: 78mm;");
  });
});
