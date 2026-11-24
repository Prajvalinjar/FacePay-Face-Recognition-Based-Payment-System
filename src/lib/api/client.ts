import { ApiError } from "./errors";
import type {
  Capture,
  Job,
  Item,
  Page,
  Person,
  Scanner,
  Role,
  Dashboard,
  Settings,
  Resource,
} from "@/types";
async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/" + path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    throw new ApiError(
      0,
      e instanceof Error && e.name === "TimeoutError"
        ? "Request timed out. Please retry."
        : "Network unavailable. Check your connection and try again.",
    );
  }
  const data = await res.json().catch(() => {
    throw new ApiError(502, "Unreadable server response.");
  });
  if (!res.ok) {
    if (
      res.status === 401 &&
      (!path.startsWith("auth/") || path === "auth/session") &&
      typeof window !== "undefined"
    )
      window.dispatchEvent(new Event("facepay:expired"));
    throw new ApiError(res.status, data.message || "Request failed.");
  }
  return data as T;
}
export const api = {
  session: () => request<Person>("auth/session"),
  scanners: () => request<Scanner[]>("scanners"),
  scan: (id: string) =>
    request<Capture>(
      "scanners/" + encodeURIComponent(id) + "/capture",
      "POST",
      {},
    ),
  login: (body: { email: string; password: string }) =>
    request<Person>("auth/login", "POST", body),
  demo: (role: Role) => request<Person>("auth/demo", "POST", { role }),
  register: (body: {
    name: string;
    email: string;
    password: string;
    phone: string;
    role: "user" | "store";
  }) => request<{ pending: boolean }>("auth/register", "POST", body),
  logout: () => request("auth/logout", "POST", {}),
  forgot: (email: string) =>
    request<{ demoResetToken?: string }>("auth/forgot", "POST", { email }),
  reset: (token: string, password: string) =>
    request("auth/reset", "POST", { token, password }),
  profile: (body: Pick<Person, "name" | "phone">) =>
    request<Person>("profile", "PATCH", body),
  dashboard: (days: number, preview = false) =>
    request<Dashboard>((preview ? "preview/" : "") + "dashboard?days=" + days),
  records: (resource: Resource, params: URLSearchParams) =>
    request<Page>("records/" + resource + "?" + params),
  saveRecord: (resource: Resource, body: Partial<Item>, id?: string) =>
    request<Item>(
      "records/" + resource + (id ? "/" + id : ""),
      id ? "PATCH" : "POST",
      body,
    ),
  start: (consent: boolean, scenario?: string, handDesignation?: string) =>
    request<Job>("enrollment/start", "POST", {
      consent,
      hand_designation: handDesignation || "Frontal",
      required_samples: 25,
      ...(scenario ? { scenario } : {}),
    }),
  capture: (id: string, capture: Capture) =>
    request<Job>("enrollment/capture", "POST", { id, capture }),
  cancelEnrollment: (id: string) =>
    request<Job>("enrollment/cancel", "POST", { id }),
  batchEnrollment: (id: string, captures: Capture[]) =>
    request<Job>("enrollment/batch", "POST", { id, captures }),
  status: (id: string) =>
    request<Job>("enrollment/status/" + encodeURIComponent(id)),
  identify: (deviceId: string, capture: Capture, scenario?: string) =>
    request<Item>("identification", "POST", {
      deviceId,
      capture,
      ...(scenario ? { scenario } : {}),
    }),
  settings: () => request<Settings>("settings"),
  saveSettings: (body: Settings) =>
    request<Settings>("settings", "PATCH", body),
  wallet: () => request<import("@/types").Wallet>("wallet"),
  topUp: (amount_paise: number, idempotency_key?: string) =>
    request<import("@/types").Transaction>("wallet/topups", "POST", {
      amount_paise,
      idempotency_key,
    }),
  walletHistory: () =>
    request<import("@/types").WalletHistory>("wallet/transactions"),
  createPayment: (amount_paise: number, device_id: string) =>
    request<import("@/types").PaymentSession>("merchant/payments", "POST", {
      amount_paise,
      device_id,
    }),
  scanPayment: (session_id: string, capture: Capture, challenge_nonce?: string) =>
    request<import("@/types").PaymentSession>(
      `merchant/payments/${encodeURIComponent(session_id)}/scan`,
      "POST",
      { capture, challenge_nonce },
    ),
  authorizePayment: (session_id: string, confirmed: boolean, pin?: string, capture_auth_token?: string) =>
    request<import("@/types").PaymentSession>(
      `merchant/payments/${encodeURIComponent(session_id)}/authorize`,
      "POST",
      { confirmed, pin, capture_auth_token },
    ),
  getPayment: (session_id: string) =>
    request<import("@/types").PaymentSession>(
      `merchant/payments/${encodeURIComponent(session_id)}`,
    ),
  transfer: (recipient_email: string, amount_paise: number, note?: string) =>
    request<import("@/types").Transaction>("wallet/transfers", "POST", {
      recipient_email,
      amount_paise,
      note,
    }),
  merchantTransactions: () =>
    request<any[]>("merchant/transactions"),
  merchantAnalytics: () =>
    request<any>("merchant/analytics"),
  refundPayment: (payment_session_id: string, reason?: string) =>
    request<any>("merchant/refunds", "POST", {
      payment_session_id,
      reason,
    }),
  registrationCenters: () =>
    request<any[]>("registration/centers"),
  myAppointments: () =>
    request<any[]>("registration/appointments/me"),
  bookAppointment: (body: any) =>
    request<any>("registration/appointments", "POST", body),
  agentOverview: () =>
    request<any>("agent/overview"),
  agentAssignments: () =>
    request<any[]>("agent/assignments"),
  updateAssignment: (id: string, body: any) =>
    request<any>(`agent/assignments/${encodeURIComponent(id)}`, "PATCH", body),
  adminOverview: () =>
    request<any>("admin/overview"),
  adminTransactions: () =>
    request<any[]>("admin/transactions"),
};
