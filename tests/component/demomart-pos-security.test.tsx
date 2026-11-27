// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DemoMartPOS } from "@/features/demo-pos/demo-mart-pos";
import { api } from "@/lib/api/client";

vi.mock("@/components/camera/capture-station", () => ({
  CaptureStation: ({ onCapture }: { onCapture: (c: unknown) => void }) => (
    <button
      type="button"
      onClick={() =>
        onCapture({
          source: "browser-rgb",
          sampleId: "VITEST-FRAME-1",
          image: "data:image/jpeg;base64,/9j/4AAQ",
        })
      }
    >
      Trigger Mock Face Capture
    </button>
  ),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("DemoMartPOS security & server-validated checkout", () => {
  it("loads server catalog, uses server-validated invoice checkout, and never calls merchant self-authorize", async () => {
    vi.spyOn(api, "posCatalog").mockResolvedValue([
      { sku: "DM-101", name: "Everyday Rice", subtitle: "5 kg bag", category: "Groceries", price_paise: 32000, symbol: "🌾" },
      { sku: "DM-102", name: "Sunflower Oil", subtitle: "1 litre", category: "Groceries", price_paise: 15000, symbol: "🫗" },
    ]);
    vi.spyOn(api, "scanners").mockResolvedValue([
      { id: "DEV-101", name: "Counter Terminal 1", ready: true, message: "Ready" },
    ]);
    vi.spyOn(api, "merchantTransactions").mockResolvedValue([]);
    vi.spyOn(api, "posInvoices").mockResolvedValue([]);

    const createInvSpy = vi.spyOn(api, "createPosInvoiceCheckout").mockResolvedValue({
      invoice: {
        id: "INV-001",
        invoice_reference: "DM-20261127-TEST",
        store_id: "STR-101",
        store_name: "DemoMart POS",
        device_id: "DEV-101",
        merchant_user_id: "USR-STORE-01",
        payment_session_id: "PAY-001",
        status: "CHECKOUT_ACTIVE",
        currency: "INR",
        subtotal_paise: 47000,
        total_paise: 47000,
        total_rupees: 470,
        line_items: [
          { sku: "DM-101", name: "Everyday Rice", unit_price_paise: 32000, quantity: 1, line_total_paise: 32000 },
          { sku: "DM-102", name: "Sunflower Oil", unit_price_paise: 15000, quantity: 1, line_total_paise: 15000 },
        ],
        created_at: new Date().toISOString(),
      },
      payment_session: {
        id: "PAY-001",
        store_id: "STR-101",
        store_name: "DemoMart POS",
        device_id: "DEV-101",
        merchant_user_id: "USR-STORE-01",
        amount_paise: 47000,
        amount_rupees: 470,
        status: "AWAITING_SCAN",
        challenge_nonce: "NONCE-1",
        pos_invoice_id: "INV-001",
        expires_at: new Date(Date.now() + 120000).toISOString(),
        created_at: new Date().toISOString(),
      },
    });

    const scanSpy = vi.spyOn(api, "scanPayment").mockResolvedValue({
      id: "PAY-001",
      store_id: "STR-101",
      store_name: "DemoMart POS",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      customer_user_id: "USR-CUST-1",
      customer_name: "Prajval Customer",
      amount_paise: 47000,
      amount_rupees: 470,
      status: "AWAITING_AUTHORIZATION",
      pos_invoice_id: "INV-001",
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });

    const authSpy = vi.spyOn(api, "authorizePayment");
    const consentSpy = vi.spyOn(api, "customerConsent").mockResolvedValue({
      id: "PAY-001",
      store_id: "STR-101",
      store_name: "DemoMart POS",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      customer_user_id: "USR-CUST-1",
      customer_name: "Prajval Customer",
      amount_paise: 47000,
      amount_rupees: 470,
      status: "SUCCEEDED",
      pos_invoice_id: "INV-001",
      receipt: {
        id: "RCP-1",
        receipt_number: "RCP-20261127-ABC123",
        merchant_name: "DemoMart POS",
        customer_name: "Prajval Customer",
        amount_paise: 47000,
        amount_rupees: 470,
        timestamp: new Date().toISOString(),
      },
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });

    render(<DemoMartPOS merchantName="Rajesh Verma" />);

    const addRice = await screen.findByRole("button", { name: "Add Everyday Rice" });
    const addOil = await screen.findByRole("button", { name: "Add Sunflower Oil" });
    fireEvent.click(addRice);
    fireEvent.click(addOil);

    const payBtn = await screen.findByRole("button", { name: /Pay ₹470\.00 with FacePay/i });
    await waitFor(() => expect((payBtn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(payBtn);

    await waitFor(() => expect(createInvSpy).toHaveBeenCalledTimes(1));
    const captureBtn = await screen.findByRole("button", { name: "Trigger Mock Face Capture" });
    fireEvent.click(captureBtn);

    await waitFor(() => expect(scanSpy).toHaveBeenCalledWith("PAY-001", expect.any(Object), "NONCE-1"));
    expect(await screen.findByText(/Awaiting genuine customer approval/i)).toBeTruthy();
    expect(authSpy).not.toHaveBeenCalled();

    // Open single-device password consent panel
    fireEvent.click(screen.getByRole("button", { name: /Verify FacePay password here/i }));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByPlaceholderText(/Enter customer FacePay password/i), {
      target: { value: "CustomerSecret123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Customer approves ₹470\.00/i }));

    await waitFor(() => expect(consentSpy).toHaveBeenCalledTimes(1));
    expect(authSpy).not.toHaveBeenCalled();
    expect(await screen.findByText("Payment successful")).toBeTruthy();
    expect(await screen.findByText("RCP-20261127-ABC123")).toBeTruthy();
  });
});
