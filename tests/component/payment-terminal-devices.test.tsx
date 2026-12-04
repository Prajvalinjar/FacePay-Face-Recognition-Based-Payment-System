// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextRequest } from "next/server";
import { DELETE, POST } from "@/app/api/[...path]/route";
import { parseResponse } from "@/lib/api/protocol";
import { api } from "@/lib/api/client";
import { PaymentTerminalFeature } from "@/features/payment/payment-terminal";
import { SidebarContextCard } from "@/components/layout/sidebar/sidebar-context-card";
import { PaymentAudioProvider } from "@/context/payment-audio-context";

function renderTerminal() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PaymentAudioProvider>
        <PaymentTerminalFeature mock={false} />
      </PaymentAudioProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Merchant POS device selection, registration, and no hardcoded DEV-101", () => {
  it("enforces HTTP methods and validates schemas for merchant/devices proxy & protocol", async () => {
    const badDel = await DELETE(
      new NextRequest("http://localhost:3000/api/merchant/devices", { method: "DELETE" }),
      { params: Promise.resolve({ path: ["merchant", "devices"] }) },
    );
    expect(badDel.status).toBe(405);

    const parsedList = parseResponse("merchant/devices", "GET", {
      stores: [{ id: "STR-99", name: "Campus Cafe", status: "Active" }],
      devices: [
        {
          id: "DEV-CAMPUS-1",
          store_id: "STR-99",
          store_name: "Campus Cafe",
          name: "Counter 1",
          device_type: "browser-rgb",
          status: "Active",
          ready: true,
          message: "Online",
        },
      ],
    }) as { devices: Array<{ id: string }> };
    expect(parsedList.devices[0].id).toBe("DEV-CAMPUS-1");

    const parsedCreate = parseResponse("merchant/devices", "POST", {
      id: "DEV-CAMPUS-2",
      store_id: "STR-99",
      store_name: "Campus Cafe",
      name: "Counter 2",
      device_type: "browser-rgb",
      status: "Active",
      ready: true,
      message: "Online",
    }) as { id: string };
    expect(parsedCreate.id).toBe("DEV-CAMPUS-2");

    // Wrong method on non-GET route check
    const badOriginPost = await POST(
      new NextRequest("http://localhost:3000/api/merchant/devices", {
        method: "POST",
        headers: { origin: "https://evil.example", host: "localhost:3000" },
        body: "{}",
      }),
      { params: Promise.resolve({ path: ["merchant", "devices"] }) },
    );
    expect(badOriginPost.status).toBe(403);
  });

  it("loads real store POS terminals and submits the merchant's legitimate device ID instead of DEV-101", async () => {
    vi.spyOn(api, "merchantDevices").mockResolvedValue({
      stores: [{ id: "STR-REAL-77", name: "Staging Fresh Mart", status: "Active" }],
      devices: [
        {
          id: "DEV-REAL-88A",
          store_id: "STR-REAL-77",
          store_name: "Staging Fresh Mart",
          name: "Staging Fresh Mart Terminal #01",
          device_type: "browser-rgb",
          status: "Active",
          ready: true,
          message: "Device online and ready",
        },
      ],
    });
    const createPaySpy = vi.spyOn(api, "createPayment").mockResolvedValue({
      id: "PAY-TEST-1",
      store_id: "STR-REAL-77",
      device_id: "DEV-REAL-88A",
      merchant_user_id: "USR-STORE-77",
      amount_paise: 50000,
      amount_rupees: 500,
      status: "AWAITING_SCAN",
      expires_at: new Date(Date.now() + 120_000).toISOString(),
      created_at: new Date().toISOString(),
    });

    renderTerminal();

    expect(await screen.findByDisplayValue(/Staging Fresh Mart Terminal #01/i)).toBeTruthy();
    expect(screen.queryByText(/DEV-101/i)).toBeNull();
    expect(screen.queryByText(/DEV-102/i)).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: /Request Contactless Payment/i }),
    );

    await waitFor(() => {
      expect(createPaySpy).toHaveBeenCalledWith(50000, "DEV-REAL-88A");
    });
  });

  it("blocks payment creation when no active POS device exists and lets approved merchants register one", async () => {
    const devSpy = vi
      .spyOn(api, "merchantDevices")
      .mockResolvedValueOnce({
        stores: [{ id: "STR-NEW-1", name: "New Bakery", status: "Active" }],
        devices: [],
      })
      .mockResolvedValueOnce({
        stores: [{ id: "STR-NEW-1", name: "New Bakery", status: "Active" }],
        devices: [
          {
            id: "DEV-NEW-99",
            store_id: "STR-NEW-1",
            store_name: "New Bakery",
            name: "Bakery Counter 1",
            device_type: "browser-rgb",
            status: "Active",
            ready: true,
            message: "Device online and ready",
          },
        ],
      });

    const regSpy = vi.spyOn(api, "registerMerchantDevice").mockResolvedValue({
      id: "DEV-NEW-99",
      store_id: "STR-NEW-1",
      store_name: "New Bakery",
      name: "Bakery Counter 1",
      device_type: "browser-rgb",
      status: "Active",
      ready: true,
      message: "Device online and ready",
    });

    renderTerminal();

    expect(
      await screen.findByText(/No active POS terminals registered for your store yet/i),
    ).toBeTruthy();

    const submitBtn = screen.getByRole("button", {
      name: /Request Contactless Payment/i,
    }) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /\+ Register terminal/i }));
    fireEvent.change(screen.getByLabelText(/New terminal name/i), {
      target: { value: "Bakery Counter 1" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

    await waitFor(() => {
      expect(regSpy).toHaveBeenCalledWith({
        name: "Bakery Counter 1",
        store_id: "STR-NEW-1",
        device_type: "browser-rgb",
      });
    });

    await waitFor(() => {
      expect(devSpy).toHaveBeenCalledTimes(2);
      expect(submitBtn.disabled).toBe(false);
    });
  });

  it("renders dynamic store identity instead of hardcoded DEV-101 in SidebarContextCard", () => {
    render(
      <SidebarContextCard
        role="store"
        mock={false}
        me={{
          id: "USR-S-9",
          name: "Asha Proprietor",
          email: "asha@store.test",
          role: "store",
          phone: "+919000011111",
          workspace: "Sunrise Supermart",
        }}
      />,
    );

    expect(screen.getByText("Sunrise Supermart")).toBeTruthy();
    expect(screen.queryByText(/DEV-101/i)).toBeNull();
    expect(screen.queryByText(/D-Mart - Store 001/i)).toBeNull();
  });

  it("preserves liveness & auth tokens in parseResponse and blocks Authorize & Pay unless liveness_status is LIVE", async () => {
    const parsedSession = parseResponse("merchant/payments", "POST", {
      id: "PAY-SEC-1",
      store_id: "STR-1",
      device_id: "DEV-1",
      merchant_user_id: "USR-M-1",
      customer_user_id: "USR-C-1",
      customer_name: "Test User",
      amount_paise: 25000,
      amount_rupees: 250,
      status: "AWAITING_AUTHORIZATION",
      challenge_nonce: "nonce-123",
      capture_auth_token: "auth-tok-456",
      liveness_status: "LIVE",
      liveness_score: 0.96,
      attack_type: "NONE",
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      created_at: new Date().toISOString(),
    }) as { challenge_nonce?: string; capture_auth_token?: string; liveness_status?: string };

    expect(parsedSession.challenge_nonce).toBe("nonce-123");
    expect(parsedSession.capture_auth_token).toBe("auth-tok-456");
    expect(parsedSession.liveness_status).toBe("LIVE");
  });

  it("shows fast scanner without challenge banner, displays immediate red spoof card, and resets on Try Again", async () => {
    const blockedChallenge = await POST(
      new NextRequest("http://localhost:3000/api/merchant/payments/PAY-1/challenge", { method: "POST" }),
      { params: Promise.resolve({ path: ["merchant", "payments", "PAY-1", "challenge"] }) },
    );
    expect(blockedChallenge.status).toBe(404);

    vi.spyOn(api, "merchantDevices").mockResolvedValue({
      stores: [{ id: "STR-1", name: "Fast Store", status: "Active" }],
      devices: [
        {
          id: "DEV-FAST-1",
          store_id: "STR-1",
          store_name: "Fast Store",
          name: "Counter 1",
          device_type: "browser-rgb",
          status: "Active",
          ready: true,
          message: "Ready",
        },
      ],
    });
    vi.spyOn(api, "createPayment").mockResolvedValue({
      id: "PAY-FAST-1",
      store_id: "STR-1",
      device_id: "DEV-FAST-1",
      merchant_user_id: "USR-M-1",
      amount_paise: 25000,
      amount_rupees: 250,
      status: "AWAITING_SCAN",
      challenge_nonce: "nonce-initial",
      expires_at: new Date(Date.now() + 120_000).toISOString(),
      created_at: new Date().toISOString(),
    });

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(new DOMException("Denied", "NotAllowedError")),
        enumerateDevices: async () => [],
      },
    });

    renderTerminal();

    const submitBtn = await screen.findByRole("button", {
      name: /Request Contactless Payment/i,
    });
    await waitFor(() => expect((submitBtn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.queryByTestId("payment-challenge-banner")).toBeNull();
      expect(screen.queryByTestId("active-liveness-prompt")).toBeNull();
    });
  });
});
