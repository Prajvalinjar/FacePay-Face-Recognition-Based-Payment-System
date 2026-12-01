// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthForm } from "@/features/auth/auth-form";
import { api } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { Person, Role } from "@/types";

function renderForm(props?: Partial<React.ComponentProps<typeof AuthForm>>) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <AuthForm
        flow="login"
        mock={false}
        token=""
        next=""
        expired={false}
        unavailable={false}
        {...props}
      />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AuthForm login UX, error handling, and 4-role routing", () => {
  it("toggles password visibility on desktop and mobile cleanly", () => {
    renderForm();
    const pwd = screen.getByLabelText("Password") as HTMLInputElement;
    expect(pwd.type).toBe("password");

    const toggle = screen.getByRole("button", { name: "Show password" });
    fireEvent.click(toggle);
    expect(pwd.type).toBe("text");
    expect(screen.getByRole("button", { name: "Hide password" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(pwd.type).toBe("password");
  });

  it("renders differentiated messages for invalid credentials, pending approval, disabled account, service unavailable, and network failure with retry", async () => {
    renderForm();
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "merchant@facepay.test" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "SomePassword123!" },
    });

    const loginSpy = vi.spyOn(api, "login");

    // 1. 401 invalid credentials
    loginSpy.mockRejectedValueOnce(new ApiError(401, "Invalid email or password", "INVALID_CREDENTIALS"));
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    const err1 = await screen.findByRole("alert");
    expect(err1.textContent).toContain("Invalid email or password.");
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();

    // 2. 403 pending approval
    loginSpy.mockRejectedValueOnce(new ApiError(403, "Account is pending administrative approval", "ACCOUNT_PENDING"));
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    const err2 = await screen.findByRole("alert");
    expect(err2.textContent).toContain("pending administrator approval");

    // 3. 403 disabled account
    loginSpy.mockRejectedValueOnce(new ApiError(403, "Account is suspended", "ACCOUNT_DISABLED"));
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    const err3 = await screen.findByRole("alert");
    expect(err3.textContent).toContain("Account is suspended");

    // 4. 503 service unavailable includes Retry button
    loginSpy.mockRejectedValueOnce(new ApiError(503, "Backend unreachable", "BACKEND_UNREACHABLE"));
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    const err4 = await screen.findByRole("alert");
    expect(err4.textContent).toMatch(/Backend unreachable|temporarily unavailable/i);
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();

    // 5. Network failure + clicking Retry succeeds and calls login again
    loginSpy.mockRejectedValueOnce(new ApiError(0, "Network error", "NETWORK_ERROR"));
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    const err5 = await screen.findByRole("alert");
    expect(err5.textContent).toContain("Network connection failed");

    const assignMock = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign: assignMock });
    loginSpy.mockResolvedValueOnce({
      id: "USR-STORE-01",
      name: "Merchant",
      email: "merchant@facepay.test",
      role: "store",
      phone: "",
    });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(assignMock).toHaveBeenCalledWith("/store/dashboard"));
  });

  it("prevents duplicate submissions while sign-in request is in flight", async () => {
    let resolveLogin!: (val: Person) => void;
    const loginSpy = vi.spyOn(api, "login").mockImplementation(
      () =>
        new Promise<Person>((resolve) => {
          resolveLogin = resolve;
        }),
    );

    const assignMock = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign: assignMock });

    renderForm();
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "admin@facepay.test" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "AdminStrong#2026" },
    });

    const submit = screen.getByRole("button", { name: "Sign in" });
    fireEvent.click(submit);

    await waitFor(() => {
      const pendingBtn = screen.getByRole("button", { name: "Signing in…" }) as HTMLButtonElement;
      expect(pendingBtn.disabled).toBe(true);
    });
    fireEvent.click(screen.getByRole("button", { name: "Signing in…" }));
    expect(loginSpy).toHaveBeenCalledTimes(1);

    resolveLogin({
      id: "USR-ADMIN-01",
      name: "Admin",
      email: "admin@facepay.test",
      role: "admin",
      phone: "",
    });
    await waitFor(() => expect(assignMock).toHaveBeenCalledWith("/admin/dashboard"));
  });

  it.each<[Role, string, string]>([
    ["admin", "/admin/dashboard", "/admin/users"],
    ["store", "/store/dashboard", "/store/payments"],
    ["user", "/user/dashboard", "/user/wallet"],
    ["agent", "/agent/dashboard", "/agent/home-visits"],
  ])("redirects %s role cleanly and blocks cross-role next target", async (role, defaultDash, sameRoleNext) => {
    const assignMock = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign: assignMock });

    vi.spyOn(api, "login").mockResolvedValue({
      id: `USR-${role.toUpperCase()}`,
      name: `${role} User`,
      email: `${role}@facepay.test`,
      role,
      phone: "",
    });

    const { unmount } = renderForm({ next: role === "admin" ? "/user/wallet" : "/admin/users" });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: `${role}@facepay.test` } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "ValidPassword123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(assignMock).toHaveBeenCalledWith(defaultDash));
    unmount();

    assignMock.mockClear();
    renderForm({ next: sameRoleNext });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: `${role}@facepay.test` } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "ValidPassword123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(assignMock).toHaveBeenCalledWith(sameRoleNext));
  });

  it("shows expired and backend-unavailable notices and renders Forgot Password link", () => {
    renderForm({ expired: true, unavailable: true });
    expect(screen.getByRole("status").textContent).toContain("session expired");
    expect(screen.getByRole("alert").textContent).toContain("temporarily unavailable");
    expect(screen.getByRole("link", { name: "Forgot password?" }).getAttribute("href")).toBe("/forgot-password");
  });
});
