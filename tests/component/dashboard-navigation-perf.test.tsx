// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PaymentAudioProvider } from "@/context/payment-audio-context";
import { Shell } from "@/components/layout/shell";
import { WorkspaceSessionSync } from "@/components/layout/workspace-session-context";
import { WorkspaceLoadingSkeleton } from "@/components/ui/skeletons";
import { Directory } from "@/features/admin/directory";
import { Enrollment } from "@/features/enrollment/enrollment";
import { nav } from "@/components/layout/navigation";
import { api } from "@/lib/api/client";
import type { Person } from "@/types";

let mockPathname = "/user/dashboard";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => mockPathname,
}));

const baseUser: Person = {
  id: "USR-PERF-1",
  name: "Perf Customer",
  email: "perf@facepay.local",
  role: "user",
  phone: "+919876543210",
  email_verified: true,
  identity_verified: true,
  privacy_notice_accepted: true,
  payment_eligible: true,
  has_active_biometric: false,
  biometric_canonical_status: "NOT_ENROLLED",
  biometric_label: "Enroll Your Face",
};

function renderWithQuery(ui: React.ReactNode, client?: QueryClient) {
  const qc =
    client ??
    new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  return {
    qc,
    ...render(
      <QueryClientProvider client={qc}>
        <PaymentAudioProvider>{ui}</PaymentAudioProvider>
      </QueryClientProvider>,
    ),
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  mockPathname = "/user/dashboard";
});

describe("Authenticated dashboard navigation performance optimizations", () => {
  it("keeps Shell SSE EventSource open without reconnects across sibling section changes and updates active link from pathname", async () => {
    let esConstructed = 0;
    let esClosed = 0;
    const origES = globalThis.EventSource;
    class MockES {
      close = () => {
        esClosed += 1;
      };
      onmessage: ((ev: MessageEvent) => void) | null = null;
      constructor() {
        esConstructed += 1;
      }
    }
    vi.stubGlobal("EventSource", MockES as unknown as typeof EventSource);

    vi.spyOn(api, "wallet").mockResolvedValue({
      id: "WLT-1",
      user_id: baseUser.id,
      balance_paise: 10000,
      balance_rupees: 100,
      currency: "INR",
      wallet_type: "customer",
      status: "active",
      daily_spent_paise: 0,
      daily_limit_paise: 2500000,
    });
    vi.spyOn(api, "biometricStatus").mockResolvedValue({
      canonical_status: "NOT_ENROLLED",
      display_label: "Enroll Your Face",
      payment_eligible: false,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mockPathname = "/user/dashboard";
    const { rerender } = renderWithQuery(
      <Shell role="user" me={{ ...baseUser }} mock={false}>
        <WorkspaceSessionSync me={{ ...baseUser }} />
        <div>Dashboard Child</div>
      </Shell>,
      qc,
    );

    expect(esConstructed).toBe(1);
    expect(esClosed).toBe(0);

    // Navigate to Wallet with a fresh object reference for `me` (simulating RSC sync)
    mockPathname = "/user/wallet";
    rerender(
      <QueryClientProvider client={qc}>
        <PaymentAudioProvider>
          <Shell role="user" me={{ ...baseUser }} mock={false}>
            <WorkspaceSessionSync me={{ ...baseUser }} />
            <div>Wallet Child</div>
          </Shell>
        </PaymentAudioProvider>
      </QueryClientProvider>,
    );

    const walletLink = screen.getByRole("link", { name: /Wallet & Ledger/i });
    expect(walletLink.getAttribute("aria-current")).toBe("page");
    expect(esConstructed).toBe(1);
    expect(esClosed).toBe(0);

    // Header sets prefetch={false} on Public Site link to avoid preloading /welcome inside dashboards
    const publicLink = screen.getByRole("link", { name: /Public Site/i });
    expect(publicLink.getAttribute("href")).toBe("/welcome");

    if (origES) vi.stubGlobal("EventSource", origES);
  });

  it("eliminates the Directory settings->records waterfall when backend default pageSize is active", async () => {
    vi.spyOn(api, "settings").mockResolvedValue({
      workspace: "FacePay Operations Console",
      pageSize: 10,
    });
    const recordsSpy = vi.spyOn(api, "records").mockResolvedValue({
      items: [
        {
          id: "USR-1",
          name: "Asha Rao",
          detail: "asha@facepay.local",
          status: "Active",
          created: "2026-12-04T10:00:00Z",
        },
      ],
      total: 1,
      page: 1,
      pages: 1,
    });

    renderWithQuery(<Directory role="admin" resource="users" />);

    expect(await screen.findByText("Asha Rao")).toBeTruthy();
    expect(recordsSpy).toHaveBeenCalledTimes(1);
  });

  it("does not fire a duplicate GET /auth/session on Enrollment mount when server me prop is already supplied", async () => {
    const sessionSpy = vi.spyOn(api, "session").mockResolvedValue(baseUser);
    vi.spyOn(api, "biometricStatus").mockResolvedValue({
      canonical_status: "NOT_ENROLLED",
      display_label: "Enroll Your Face",
      payment_eligible: false,
    });

    renderWithQuery(<Enrollment mock={false} me={baseUser} />);

    await waitFor(() => {
      expect(screen.getByTestId("enrollment-state-badge")).toBeTruthy();
    });
    expect(sessionSpy).not.toHaveBeenCalled();
  });

  it("renders accessible workspace loading skeleton, deduplicates sessionResult via React cache, and preserves all role routes", () => {
    render(<WorkspaceLoadingSkeleton />);
    expect(screen.getByTestId("workspace-loading-skeleton").getAttribute("role")).toBe("status");

    const authServerSrc = readFileSync(resolve(process.cwd(), "src/lib/auth/server.ts"), "utf8");
    expect(authServerSrc).toContain('import { cache } from "react"');
    expect(authServerSrc).toContain("sessionResult = cache(");

    const loadingSrc = readFileSync(
      resolve(process.cwd(), "src/app/[role]/[section]/loading.tsx"),
      "utf8",
    );
    expect(loadingSrc).toContain("WorkspaceLoadingSkeleton");

    const appHeaderSrc = readFileSync(
      resolve(process.cwd(), "src/components/layout/app-header.tsx"),
      "utf8",
    );
    expect(appHeaderSrc).toMatch(/href="\/welcome"[\s\S]*prefetch=\{false\}/);

    // Ensure all core sidebar navigation routes remain intact across roles
    expect(nav.admin.flatMap((g) => g.items).map((i) => i.slug)).toEqual([
      "dashboard",
      "enrollment-reviews",
      "users",
      "stores",
      "transactions",
      "biometric-training",
      "audit",
      "settings",
    ]);
    expect(nav.store.flatMap((g) => g.items).map((i) => i.slug)).toEqual([
      "dashboard",
      "payments",
      "transactions",
      "devices",
      "refunds",
      "reports",
      "identify",
      "settings",
    ]);
    expect(nav.user.flatMap((g) => g.items).map((i) => i.slug)).toEqual([
      "dashboard",
      "wallet",
      "transactions",
      "send-money",
      "biometric-id",
      "enroll",
      "settings",
    ]);
  });
});
