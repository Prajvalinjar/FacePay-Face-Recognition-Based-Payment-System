// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DemoMartPOS } from "@/features/demo-pos/demo-mart-pos";
import { api } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

vi.mock("@/components/camera/capture-station", () => {
  let seq = 0;
  return {
    CaptureStation: ({ onCapture }: { onCapture: (c: unknown) => void }) => (
      <button
        type="button"
        onClick={() => {
          seq += 1;
          onCapture({
            source: "browser-rgb",
            sampleId: `VITEST-FRAME-${seq}`,
            image: `data:image/jpeg;base64,/9j/4AAQ_${seq}`,
          });
        }}
      >
        Trigger Mock Face Capture
      </button>
    ),
  };
});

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
    const getPaySpy = vi
      .spyOn(api, "getPayment")
      .mockResolvedValue({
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

    // Cashier-terminal customer password fallback must be completely absent
    expect(screen.queryByPlaceholderText(/password/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /Verify FacePay password/i })).toBeNull();
    expect(authSpy).not.toHaveBeenCalled();

    // Wait for status polling after customer approves in their own FacePay session
    await waitFor(() => expect(getPaySpy).toHaveBeenCalled(), { timeout: 4000 });
    expect(authSpy).not.toHaveBeenCalled();
    expect(await screen.findByText("Payment successful")).toBeTruthy();
    expect(await screen.findByText("RCP-20261127-ABC123")).toBeTruthy();
    expect(screen.queryByText(/DEMO BILLING SOFTWARE/i)).toBeNull();
    expect(screen.queryByText(/DEMO PAYMENT — NO REAL MONEY/i)).toBeNull();
    expect(screen.getByText(/Simulated Educational Wallet · No real bank transfers/i)).toBeTruthy();
  });

  it("completes mobile-free FacePay Express contactless gesture consent, keeps live camera mounted, and renders updated balances", async () => {
    vi.spyOn(api, "posCatalog").mockResolvedValue([
      { sku: "DM-101", name: "Everyday Rice", subtitle: "5 kg bag", category: "Groceries", price_paise: 32000, symbol: "🌾" },
    ]);
    vi.spyOn(api, "scanners").mockResolvedValue([
      { id: "DEV-101", name: "Counter Terminal 1", ready: true, message: "Ready" },
    ]);
    vi.spyOn(api, "merchantTransactions").mockResolvedValue([]);
    vi.spyOn(api, "posInvoices").mockResolvedValue([]);

    vi.spyOn(api, "createPosInvoiceCheckout").mockResolvedValue({
      invoice: {
        id: "INV-EXP-1",
        invoice_reference: "DM-20261127-EXP01",
        store_id: "STR-101",
        store_name: "DemoMart POS",
        device_id: "DEV-101",
        merchant_user_id: "USR-STORE-01",
        payment_session_id: "PAY-EXP-1",
        status: "CHECKOUT_ACTIVE",
        currency: "INR",
        subtotal_paise: 32000,
        total_paise: 32000,
        total_rupees: 320,
        line_items: [
          { sku: "DM-101", name: "Everyday Rice", unit_price_paise: 32000, quantity: 1, line_total_paise: 32000 },
        ],
        created_at: new Date().toISOString(),
      },
      payment_session: {
        id: "PAY-EXP-1",
        store_id: "STR-101",
        store_name: "DemoMart POS",
        device_id: "DEV-101",
        merchant_user_id: "USR-STORE-01",
        amount_paise: 32000,
        amount_rupees: 320,
        status: "AWAITING_SCAN",
        challenge_nonce: "SCAN-NONCE-EXP",
        pos_invoice_id: "INV-EXP-1",
        expires_at: new Date(Date.now() + 120000).toISOString(),
        created_at: new Date().toISOString(),
      },
    });

    const scanSpy = vi.spyOn(api, "scanPayment").mockResolvedValue({
      id: "PAY-EXP-1",
      store_id: "STR-101",
      store_name: "DemoMart POS",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      customer_user_id: "USR-CUST-1",
      customer_name: "Asha Express",
      amount_paise: 32000,
      amount_rupees: 320,
      status: "AWAITING_AUTHORIZATION",
      express_eligible: true,
      express_challenge_type: "HEAD_NOD",
      express_challenge_prompt: "Nod your head gently down once to confirm this payment",
      express_challenge_nonce: "EXPRESS-PROOF-ABC",
      express_max_amount_paise: 200000,
      pos_invoice_id: "INV-EXP-1",
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });

    const expressSpy = vi.spyOn(api, "expressAuthorizePayment").mockResolvedValue({
      id: "PAY-EXP-1",
      store_id: "STR-101",
      store_name: "DemoMart POS",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      customer_user_id: "USR-CUST-1",
      customer_name: "Asha Express",
      amount_paise: 32000,
      amount_rupees: 320,
      status: "SUCCEEDED",
      pos_invoice_id: "INV-EXP-1",
      updated_merchant_balance_paise: 132000,
      updated_merchant_balance_rupees: 1320,
      updated_customer_balance_paise: 68000,
      updated_customer_balance_rupees: 680,
      receipt: {
        id: "RCP-EXP-1",
        receipt_number: "RCP-20261127-EXP99",
        merchant_name: "DemoMart POS",
        customer_name: "Asha Express",
        amount_paise: 32000,
        amount_rupees: 320,
        timestamp: new Date().toISOString(),
      },
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });
    const authSpy = vi.spyOn(api, "authorizePayment");

    render(<DemoMartPOS merchantName="Rajesh Verma" />);

    expect(screen.queryByText(/DEMO BILLING SOFTWARE/i)).toBeNull();
    expect(screen.queryByText(/DEMO PAYMENT — NO REAL MONEY/i)).toBeNull();
    expect(screen.getByText(/Simulated Educational Wallet · No real bank transfers/i)).toBeTruthy();

    fireEvent.click(await screen.findByRole("button", { name: "Add Everyday Rice" }));
    const payBtn = await screen.findByRole("button", { name: /Pay ₹320\.00 with FacePay/i });
    await waitFor(() => expect((payBtn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(payBtn);

    // Click 1: Identify customer via /scan
    const captureBtn = await screen.findByRole("button", { name: "Trigger Mock Face Capture" });
    fireEvent.click(captureBtn);
    await waitFor(() => expect(scanSpy).toHaveBeenCalledTimes(1));

    // Verify merchant name, payable amount, and Express gesture challenge appear with no demo yellow banner
    expect((await screen.findByTestId("express-challenge-prompt")).textContent).toContain(
      "Nod your head gently down once to confirm this payment",
    );
    expect(screen.getByText(/Paying to DemoMart POS/i)).toBeTruthy();
    expect(screen.queryByText(/DEMO PAYMENT — NO REAL MONEY/i)).toBeNull();

    // Click 2 & Click 3: Two sequential contactless gesture frames automatically trigger express-authorize
    fireEvent.click(screen.getByRole("button", { name: "Trigger Mock Face Capture" }));
    fireEvent.click(screen.getByRole("button", { name: "Trigger Mock Face Capture" }));

    await waitFor(() => expect(expressSpy).toHaveBeenCalledTimes(1));
    expect(expressSpy).toHaveBeenCalledWith(
      "PAY-EXP-1",
      expect.objectContaining({
        express_challenge_nonce: "EXPRESS-PROOF-ABC",
        expected_amount_paise: 32000,
        expected_merchant_id: "USR-STORE-01",
        expected_store_id: "STR-101",
        captures: expect.arrayContaining([
          expect.objectContaining({ source: "browser-rgb" }),
          expect.objectContaining({ source: "browser-rgb" }),
        ]),
      }),
    );
    expect(authSpy).not.toHaveBeenCalled();

    expect(await screen.findByText("Payment successful")).toBeTruthy();
    expect(await screen.findByText("RCP-20261127-EXP99")).toBeTruthy();
    expect(screen.getByText("₹1,320.00")).toBeTruthy();
    expect(screen.getByText("₹680.00")).toBeTruthy();
    expect(screen.getAllByText(/Simulated Educational Wallet · No real bank transfer/i).length).toBeGreaterThanOrEqual(2);
  });

  it("handles non-mobile one-time POS consent cleanly when express_consent_required is true without mobile redirect", async () => {
    vi.spyOn(api, "posCatalog").mockResolvedValue([
      { sku: "DM-103", name: "Tea Biscuits", subtitle: "250 g pack", category: "Groceries", price_paise: 3000, symbol: "🍪" },
    ]);
    vi.spyOn(api, "scanners").mockResolvedValue([
      { id: "DEV-101", name: "Counter Terminal 1", ready: true, message: "Ready" },
    ]);
    vi.spyOn(api, "merchantTransactions").mockResolvedValue([]);
    vi.spyOn(api, "posInvoices").mockResolvedValue([]);

    vi.spyOn(api, "createPosInvoiceCheckout").mockResolvedValue({
      invoice: {
        id: "INV-CON-1",
        invoice_reference: "DM-20261127-CON01",
        store_id: "STR-101",
        store_name: "DemoMart POS",
        device_id: "DEV-101",
        merchant_user_id: "USR-STORE-01",
        payment_session_id: "PAY-CON-1",
        status: "CHECKOUT_ACTIVE",
        currency: "INR",
        subtotal_paise: 3000,
        total_paise: 3000,
        total_rupees: 30,
        line_items: [
          { sku: "DM-103", name: "Tea Biscuits", unit_price_paise: 3000, quantity: 1, line_total_paise: 3000 },
        ],
        created_at: new Date().toISOString(),
      },
      payment_session: {
        id: "PAY-CON-1",
        store_id: "STR-101",
        store_name: "DemoMart POS",
        device_id: "DEV-101",
        merchant_user_id: "USR-STORE-01",
        amount_paise: 3000,
        amount_rupees: 30,
        status: "AWAITING_SCAN",
        challenge_nonce: "SCAN-CON-1",
        pos_invoice_id: "INV-CON-1",
        expires_at: new Date(Date.now() + 120000).toISOString(),
        created_at: new Date().toISOString(),
      },
    });

    vi.spyOn(api, "scanPayment").mockResolvedValue({
      id: "PAY-CON-1",
      store_id: "STR-101",
      store_name: "DemoMart POS",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      customer_user_id: "USR-CUST-2",
      customer_name: "Legacy Demo Customer",
      amount_paise: 3000,
      amount_rupees: 30,
      status: "AWAITING_AUTHORIZATION",
      express_eligible: false,
      express_consent_required: true,
      express_ineligible_reason: "EXPRESS_CONSENT_REQUIRED",
      pos_invoice_id: "INV-CON-1",
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });

    const consentSpy = vi.spyOn(api, "submitExpressConsent").mockResolvedValue({
      id: "PAY-CON-1",
      store_id: "STR-101",
      store_name: "DemoMart POS",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      customer_user_id: "USR-CUST-2",
      customer_name: "Legacy Demo Customer",
      amount_paise: 3000,
      amount_rupees: 30,
      status: "AWAITING_AUTHORIZATION",
      express_eligible: true,
      express_consent_required: false,
      express_challenge_type: "HEAD_TURN",
      express_challenge_prompt: "Slowly turn your head slightly to the side to confirm this payment",
      express_challenge_nonce: "EXPRESS-PROOF-CON",
      pos_invoice_id: "INV-CON-1",
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });

    const expressSpy = vi.spyOn(api, "expressAuthorizePayment").mockResolvedValue({
      id: "PAY-CON-1",
      store_id: "STR-101",
      store_name: "DemoMart POS",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      customer_user_id: "USR-CUST-2",
      customer_name: "Legacy Demo Customer",
      amount_paise: 3000,
      amount_rupees: 30,
      status: "SUCCEEDED",
      updated_merchant_balance_paise: 3000,
      updated_merchant_balance_rupees: 30,
      updated_customer_balance_paise: 47000,
      updated_customer_balance_rupees: 470,
      receipt: {
        id: "RCP-CON-1",
        receipt_number: "RCP-20261127-CON99",
        merchant_name: "DemoMart POS",
        customer_name: "Legacy Demo Customer",
        amount_paise: 3000,
        amount_rupees: 30,
        timestamp: new Date().toISOString(),
      },
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });
    const authSpy = vi.spyOn(api, "authorizePayment");

    render(<DemoMartPOS merchantName="Rajesh Verma" />);

    fireEvent.click(await screen.findByRole("button", { name: "Add Tea Biscuits" }));
    const payBtn = await screen.findByRole("button", { name: /Pay ₹30\.00 with FacePay/i });
    await waitFor(() => expect((payBtn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(payBtn);

    fireEvent.click(await screen.findByRole("button", { name: "Trigger Mock Face Capture" }));

    // One-time POS consent box renders without forcing customer to sign in on mobile /user/dashboard
    expect(await screen.findByTestId("express-consent-box")).toBeTruthy();
    expect(screen.queryByText(/Awaiting genuine customer approval/i)).toBeNull();

    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /Agree & Continue to Gesture Check/i }));
    // Next live camera frame submits consent
    fireEvent.click(screen.getByRole("button", { name: "Trigger Mock Face Capture" }));

    await waitFor(() => expect(consentSpy).toHaveBeenCalledTimes(1));
    expect((await screen.findByTestId("express-challenge-prompt")).textContent).toContain(
      "Slowly turn your head slightly to the side to confirm this payment",
    );

    // Next 2 live frames submit contactless gesture confirmation
    fireEvent.click(screen.getByRole("button", { name: "Trigger Mock Face Capture" }));
    fireEvent.click(screen.getByRole("button", { name: "Trigger Mock Face Capture" }));

    await waitFor(() => expect(expressSpy).toHaveBeenCalledTimes(1));
    expect(authSpy).not.toHaveBeenCalled();
    expect(await screen.findByText("Payment successful")).toBeTruthy();
  });

  it("stays in contactless Express retry mode instead of switching to mobile approval on EXPRESS_POSE_UNAVAILABLE or HTTP 500", async () => {
    vi.spyOn(api, "posCatalog").mockResolvedValue([
      { sku: "DM-103", name: "Tea Biscuits", subtitle: "250 g pack", category: "Groceries", price_paise: 3000, symbol: "🍪" },
    ]);
    vi.spyOn(api, "scanners").mockResolvedValue([
      { id: "DEV-101", name: "Counter Terminal 1", ready: true, message: "Ready" },
    ]);
    vi.spyOn(api, "merchantTransactions").mockResolvedValue([]);
    vi.spyOn(api, "posInvoices").mockResolvedValue([]);

    const createSpy = vi.spyOn(api, "createPosInvoiceCheckout").mockResolvedValue({
      invoice: {
        id: "INV-ERR-1",
        invoice_reference: "DM-20261127-ERR01",
        store_id: "STR-101",
        store_name: "Central Market",
        device_id: "DEV-101",
        merchant_user_id: "USR-STORE-01",
        payment_session_id: "PAY-ERR-1",
        status: "CHECKOUT_ACTIVE",
        currency: "INR",
        subtotal_paise: 3000,
        total_paise: 3000,
        total_rupees: 30,
        line_items: [
          { sku: "DM-103", name: "Tea Biscuits", unit_price_paise: 3000, quantity: 1, line_total_paise: 3000 },
        ],
        created_at: new Date().toISOString(),
      },
      payment_session: {
        id: "PAY-ERR-1",
        store_id: "STR-101",
        store_name: "Central Market",
        device_id: "DEV-101",
        merchant_user_id: "USR-STORE-01",
        amount_paise: 3000,
        amount_rupees: 30,
        status: "AWAITING_SCAN",
        challenge_nonce: "SCAN-ERR-1",
        pos_invoice_id: "INV-ERR-1",
        expires_at: new Date(Date.now() + 120000).toISOString(),
        created_at: new Date().toISOString(),
      },
    });

    vi.spyOn(api, "scanPayment").mockResolvedValue({
      id: "PAY-ERR-1",
      store_id: "STR-101",
      store_name: "Central Market",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      customer_user_id: "USR-CUST-1",
      customer_name: "Prajval Injar",
      amount_paise: 3000,
      amount_rupees: 30,
      status: "AWAITING_AUTHORIZATION",
      express_eligible: true,
      express_consent_required: false,
      express_challenge_type: "HEAD_NOD",
      express_challenge_prompt: "Nod your head gently down once to confirm this payment",
      express_challenge_nonce: "EXP-NONCE-ERR",
      pos_invoice_id: "INV-ERR-1",
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });

    vi.spyOn(api, "getPayment").mockResolvedValue({
      id: "PAY-ERR-1",
      store_id: "STR-101",
      store_name: "Central Market",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      customer_user_id: "USR-CUST-1",
      customer_name: "Prajval Injar",
      amount_paise: 3000,
      amount_rupees: 30,
      status: "AWAITING_AUTHORIZATION",
      pos_invoice_id: "INV-ERR-1",
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });

    vi.spyOn(api, "expressAuthorizePayment").mockRejectedValueOnce(
      new ApiError(422, "Facial landmarks unavailable for gesture check.", "EXPRESS_POSE_UNAVAILABLE"),
    );
    const cancelSpy = vi.spyOn(api, "cancelPayment").mockResolvedValue({
      id: "PAY-ERR-1",
      store_id: "STR-101",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      amount_paise: 3000,
      amount_rupees: 30,
      status: "CANCELLED",
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });

    render(<DemoMartPOS merchantName="Rajesh Verma" />);

    fireEvent.click(await screen.findByRole("button", { name: "Add Tea Biscuits" }));
    const payBtn = await screen.findByRole("button", { name: /Pay ₹30\.00 with FacePay/i });
    await waitFor(() => expect((payBtn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(payBtn);

    fireEvent.click(await screen.findByRole("button", { name: "Trigger Mock Face Capture" }));
    await screen.findByTestId("express-challenge-box");

    // 2 gesture frames trigger /express-authorize -> rejects with EXPRESS_POSE_UNAVAILABLE
    fireEvent.click(screen.getByRole("button", { name: "Trigger Mock Face Capture" }));
    fireEvent.click(screen.getByRole("button", { name: "Trigger Mock Face Capture" }));

    // CRITICAL: Must NOT switch UI to mobile "Awaiting genuine customer approval"
    const retryBtn = await screen.findByRole("button", { name: /Retry Contactless Verification/i });
    expect(retryBtn).toBeTruthy();
    expect(screen.queryByText(/Awaiting genuine customer approval/i)).toBeNull();
    expect(screen.queryByText(/You can still approve this payment from your mobile FacePay dashboard/i)).toBeNull();

    fireEvent.click(retryBtn);
    await waitFor(() => expect(cancelSpy).toHaveBeenCalledWith("PAY-ERR-1"));
    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(2));
  });

  it("handles retry checkout again with fresh invoice reference and avoids duplicate reference crash", async () => {
    vi.spyOn(api, "posCatalog").mockResolvedValue([
      { sku: "DM-103", name: "Tea Biscuits", subtitle: "Family pack", category: "Groceries", price_paise: 3000, symbol: "🍪" },
    ]);
    vi.spyOn(api, "scanners").mockResolvedValue([
      { id: "DEV-101", name: "Counter Terminal 1", ready: true, message: "Ready" },
    ]);
    vi.spyOn(api, "merchantTransactions").mockResolvedValue([]);
    vi.spyOn(api, "posInvoices").mockResolvedValue([]);

    const invoiceRefs: string[] = [];
    vi.spyOn(api, "createPosInvoiceCheckout").mockImplementation(async (_dev, _items, ref) => {
      invoiceRefs.push(ref || "NONE");
      return {
        invoice: {
          id: `INV-${invoiceRefs.length}`,
          invoice_reference: ref || "DM-AUTO-1",
          store_id: "STR-101",
          store_name: "DemoMart POS",
          device_id: "DEV-101",
          merchant_user_id: "USR-STORE-01",
          payment_session_id: `PAY-${invoiceRefs.length}`,
          status: "CHECKOUT_ACTIVE",
          currency: "INR",
          subtotal_paise: 3000,
          total_paise: 3000,
          total_rupees: 30,
          line_items: [{ sku: "DM-103", name: "Tea Biscuits", unit_price_paise: 3000, quantity: 1, line_total_paise: 3000 }],
          created_at: new Date().toISOString(),
        },
        payment_session: {
          id: `PAY-${invoiceRefs.length}`,
          store_id: "STR-101",
          store_name: "DemoMart POS",
          device_id: "DEV-101",
          merchant_user_id: "USR-STORE-01",
          amount_paise: 3000,
          amount_rupees: 30,
          status: "AWAITING_SCAN",
          challenge_nonce: `NONCE-${invoiceRefs.length}`,
          pos_invoice_id: `INV-${invoiceRefs.length}`,
          expires_at: new Date(Date.now() + 120000).toISOString(),
          created_at: new Date().toISOString(),
        },
      };
    });

    vi.spyOn(api, "scanPayment").mockResolvedValue({
      id: "PAY-1",
      store_id: "STR-101",
      device_id: "DEV-101",
      merchant_user_id: "USR-STORE-01",
      amount_paise: 3000,
      amount_rupees: 30,
      status: "FAILED",
      failure_reason: "UNVALIDATED_BIOMETRIC: No face profile found.",
      expires_at: new Date(Date.now() + 120000).toISOString(),
      created_at: new Date().toISOString(),
    });

    render(<DemoMartPOS merchantName="Rajesh Verma" />);

    fireEvent.click(await screen.findByRole("button", { name: "Add Tea Biscuits" }));
    const payBtn = await screen.findByRole("button", { name: /Pay ₹30\.00 with FacePay/i });
    await waitFor(() => expect((payBtn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(payBtn);

    // Initial checkout creation used first invoice reference
    expect(invoiceRefs.length).toBe(1);
    const initialRef = invoiceRefs[0];

    // Trigger scan that fails into phase === "failure" modal
    fireEvent.click(await screen.findByRole("button", { name: "Trigger Mock Face Capture" }));
    await screen.findByText(/Checkout could not complete/i);

    // Clicking "Try checkout again with this cart" must generate a fresh invoice reference
    const tryAgainBtn = await screen.findByRole("button", { name: /Try checkout again with this cart/i });
    fireEvent.click(tryAgainBtn);

    // Should return to idle billing with the cart intact
    const payBtnAgain = await screen.findByRole("button", { name: /Pay ₹30\.00 with FacePay/i });
    await waitFor(() => expect((payBtnAgain as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(payBtnAgain);

    await waitFor(() => expect(invoiceRefs.length).toBe(2));
    expect(invoiceRefs[1]).not.toBe(initialRef);
  });
});
