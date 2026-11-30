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
  timeoutMs = 20000,
): Promise<T> {
  const requestId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `ui-${crypto.randomUUID().slice(0, 12)}`
      : `ui-${Date.now().toString(36)}`;
  let res: Response;
  try {
    const headers: Record<string, string> = { "X-Request-ID": requestId };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    res = await fetch("/api/" + path, {
      method,
      credentials: "same-origin",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new ApiError(
      0,
      e instanceof Error && e.name === "TimeoutError"
        ? "Request timed out. Please retry."
        : "Network unavailable. Check your connection and try again.",
      "NETWORK_ERROR",
      requestId,
    );
  }
  const respRequestId = res.headers.get("x-request-id") || requestId;
  const data = await res.json().catch(() => {
    throw new ApiError(502, "Unreadable server response.", "INVALID_RESPONSE", respRequestId);
  });
  if (!res.ok) {
    if (
      res.status === 401 &&
      (!path.startsWith("auth/") || path === "auth/session") &&
      typeof window !== "undefined"
    )
      window.dispatchEvent(new Event("facepay:expired"));
    throw new ApiError(
      res.status,
      data.message || "Request failed.",
      typeof data.code === "string" ? data.code : undefined,
      typeof data.request_id === "string" ? data.request_id : respRequestId,
    );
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
  start: (
    consent: boolean,
    scenario?: string,
    handDesignation?: string,
    captureChannel?: string,
    requiredSamples?: number,
  ) =>
    request<Job>(
      "enrollment/start",
      "POST",
      {
        consent,
        hand_designation: handDesignation || "Frontal",
        capture_channel: captureChannel || "mobile_browser",
        ...(typeof requiredSamples === "number" ? { required_samples: requiredSamples } : {}),
        ...(scenario ? { scenario } : {}),
      },
      30000,
    ),
  capture: (id: string, capture: Capture, challengeNonce?: string) =>
    request<Job>(
      "enrollment/capture",
      "POST",
      {
        id,
        capture,
        ...(challengeNonce ? { challenge_nonce: challengeNonce } : {}),
      },
      30000,
    ),
  cancelEnrollment: (id: string) =>
    request<Job>("enrollment/cancel", "POST", { id }),
  batchEnrollment: (id: string, captures: Capture[], challengeNonce?: string) =>
    request<Job>(
      "enrollment/batch",
      "POST",
      {
        id,
        captures,
        ...(challengeNonce ? { challenge_nonce: challengeNonce } : {}),
      },
      30000,
    ),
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
  gatewayConfig: () =>
    request<import("@/types").GatewayConfig>("wallet/gateway/config"),
  gatewayOrders: () =>
    request<import("@/types").CashfreeOrderStatusItem[]>("wallet/gateway/orders"),
  gatewayOrderStatus: (order_id: string) =>
    request<import("@/types").GatewayOrderResponse>(
      `wallet/gateway/orders/${encodeURIComponent(order_id)}`,
    ),
  createGatewayOrder: (body: {
    amount_paise: number;
    payment_method: import("@/types").DemoPaymentMethodId;
    provider_mode?: "demo_simulator" | "cashfree_sandbox";
    idempotency_key?: string;
    return_origin?: string;
  }) => request<import("@/types").GatewayOrderResponse>("wallet/gateway/orders", "POST", body),
  selectGatewayMethod: (
    order_id: string,
    body: {
      payment_method: import("@/types").DemoPaymentMethodId;
      sub_method: import("@/types").DemoSubMethodId;
      instrument_label?: string;
      demo_upi_id?: string;
      idempotency_key?: string;
    },
  ) =>
    request<import("@/types").GatewayOrderResponse>(
      `wallet/gateway/orders/${encodeURIComponent(order_id)}/attempt`,
      "POST",
      body,
    ),
  authorizeGatewayAttempt: (order_id: string, attempt_id?: string) =>
    request<import("@/types").GatewayOrderResponse>(
      `wallet/gateway/orders/${encodeURIComponent(order_id)}/authorize`,
      "POST",
      { attempt_id },
    ),
  confirmGatewayPayment: (
    order_id: string,
    action: "success" | "fail" | "timeout" | "cancel",
    attempt_id?: string,
  ) =>
    request<import("@/types").GatewayOutcomeResponse>(
      `wallet/gateway/orders/${encodeURIComponent(order_id)}/confirm`,
      "POST",
      { action, attempt_id },
    ),
  retryGatewayOrder: (
    order_id: string,
    body?: {
      payment_method?: import("@/types").DemoPaymentMethodId;
      sub_method?: import("@/types").DemoSubMethodId;
      instrument_label?: string;
      demo_upi_id?: string;
    },
  ) =>
    request<import("@/types").GatewayOrderResponse>(
      `wallet/gateway/orders/${encodeURIComponent(order_id)}/retry`,
      "POST",
      body || {},
    ),
  submitGatewayOutcome: (
    order_id: string,
    action: "success" | "fail" | "cancel" | "expire" | "timeout",
    attempt_id?: string,
  ) =>
    request<import("@/types").GatewayOutcomeResponse>(
      `wallet/gateway/orders/${encodeURIComponent(order_id)}/outcome`,
      "POST",
      { action, attempt_id },
    ),
  cashfreeConfig: () =>
    request<import("@/types").CashfreeConfig>("wallet/cashfree/config"),
  cashfreeOrders: () =>
    request<import("@/types").CashfreeOrderStatusItem[]>("wallet/cashfree/orders"),
  createCashfreeOrder: (amount_paise: number, return_origin?: string) =>
    request<import("@/types").CashfreeOrder>("wallet/cashfree/orders", "POST", {
      amount_paise,
      return_origin,
    }),
  verifyCashfreeOrder: (order_id: string) =>
    request<import("@/types").CashfreeVerifyResult>(
      `wallet/cashfree/orders/${encodeURIComponent(order_id)}/verify`,
      "POST",
      {},
    ),
  createPayment: (amount_paise: number, device_id: string, pos_invoice_id?: string) =>
    request<import("@/types").PaymentSession>("merchant/payments", "POST", {
      amount_paise,
      device_id,
      ...(pos_invoice_id ? { pos_invoice_id } : {}),
    }),
  scanPayment: (
    session_id: string,
    capture: Capture,
    challenge_nonce?: string,
    auxiliary_captures?: Capture[],
  ) =>
    request<import("@/types").PaymentSession>(
      `merchant/payments/${encodeURIComponent(session_id)}/scan`,
      "POST",
      {
        capture,
        challenge_nonce,
        ...(auxiliary_captures && auxiliary_captures.length > 0
          ? { auxiliary_captures }
          : {}),
      },
    ),
  verifyPaymentLiveness: (
    session_id: string,
    body: {
      liveness_challenge_nonce: string;
      captures: Capture[];
    },
  ) =>
    request<import("@/types").PaymentSession>(
      `merchant/payments/${encodeURIComponent(session_id)}/verify-liveness`,
      "POST",
      body,
    ),
  authorizePayment: (
    session_id: string,
    confirmed: boolean,
    pin?: string,
    capture_auth_token?: string,
    opts?: {
      expected_amount_paise?: number;
      expected_merchant_id?: string;
      expected_store_id?: string;
      idempotency_key?: string;
    },
  ) =>
    request<import("@/types").PaymentSession>(
      `merchant/payments/${encodeURIComponent(session_id)}/authorize`,
      "POST",
      {
        confirmed,
        ...(pin !== undefined ? { pin } : {}),
        ...(capture_auth_token !== undefined ? { capture_auth_token } : {}),
        ...(opts?.expected_amount_paise !== undefined
          ? { expected_amount_paise: opts.expected_amount_paise }
          : {}),
        ...(opts?.expected_merchant_id !== undefined
          ? { expected_merchant_id: opts.expected_merchant_id }
          : {}),
        ...(opts?.expected_store_id !== undefined
          ? { expected_store_id: opts.expected_store_id }
          : {}),
        ...(opts?.idempotency_key !== undefined
          ? { idempotency_key: opts.idempotency_key }
          : {}),
      },
    ),
  submitExpressConsent: (
    session_id: string,
    body: {
      consent_given: boolean;
      capture: Capture;
      privacy_notice_version?: string;
      consent_version?: string;
    },
  ) =>
    request<import("@/types").PaymentSession>(
      `merchant/payments/${encodeURIComponent(session_id)}/express-consent`,
      "POST",
      body,
    ),
  expressAuthorizePayment: (
    session_id: string,
    body: {
      express_challenge_nonce: string;
      captures: Capture[];
      expected_amount_paise?: number;
      expected_merchant_id?: string;
      expected_store_id?: string;
      idempotency_key?: string;
    },
  ) =>
    request<import("@/types").PaymentSession>(
      `merchant/payments/${encodeURIComponent(session_id)}/express-authorize`,
      "POST",
      body,
    ),
  updateExpressPreferences: (body: { enabled: boolean; max_amount_paise?: number }) =>
    request<{
      express_checkout_enabled: boolean;
      express_max_amount_paise: number;
      express_system_cap_paise: number;
      message: string;
    }>("biometrics/express-preferences", "PATCH", body),
  cancelPayment: (session_id: string) =>
    request<import("@/types").PaymentSession>(
      `merchant/payments/${encodeURIComponent(session_id)}/cancel`,
      "POST",
      {},
    ),
  pendingApprovals: () =>
    request<import("@/types").PendingPaymentApproval[]>("wallet/pending-approvals"),
  paymentApprovalChallenge: (session_id: string) =>
    request<import("@/types").PendingPaymentApproval>(
      `merchant/payments/${encodeURIComponent(session_id)}/approval-challenge`,
    ),
  posCatalog: () =>
    request<import("@/types").POSCatalogItem[]>("merchant/pos/catalog"),
  createPosInvoiceCheckout: (
    device_id: string,
    items: Array<{ sku: string; quantity: number }>,
    invoice_reference?: string,
  ) =>
    request<import("@/types").POSCheckoutResponse>("merchant/pos/invoices", "POST", {
      device_id,
      items,
      ...(invoice_reference ? { invoice_reference } : {}),
    }),
  posInvoices: () =>
    request<import("@/types").POSInvoice[]>("merchant/pos/invoices"),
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
    request<import("@/types").MerchantTransactionRecord[]>("merchant/transactions"),
  merchantAnalytics: () =>
    request<import("@/types").MerchantAnalytics>("merchant/analytics"),
  refundPayment: (payment_session_id: string, reason?: string) =>
    request<import("@/types").RefundResult>("merchant/refunds", "POST", {
      payment_session_id,
      reason,
    }),
  registrationCenters: () =>
    request<import("@/types").RegistrationCenter[]>("registration/centers"),
  myAppointments: () =>
    request<import("@/types").RegistrationAppointment[]>("registration/appointments/me"),
  bookAppointment: (body: import("@/types").BookAppointmentInput) =>
    request<import("@/types").RegistrationAppointment>("registration/appointments", "POST", body),
  agentOverview: () =>
    request<import("@/types").AgentOverview>("agent/overview"),
  agentAssignments: () =>
    request<import("@/types").RegistrationAppointment[]>("agent/assignments"),
  updateAssignment: (id: string, body: { status: string; notes?: string }) =>
    request<import("@/types").RegistrationAppointment>(`agent/assignments/${encodeURIComponent(id)}`, "PATCH", body),
  adminOverview: () =>
    request<import("@/types").AdminOverview>("admin/overview"),
  adminTransactions: () =>
    request<import("@/types").MerchantTransactionRecord[]>("admin/transactions"),
  sendVerification: (channel: "email" | "phone") =>
    request<{ sent: boolean; channel: string; destination_masked: string; expires_in_seconds: number; dev_otp_preview?: string | null; error_message?: string | null }>(
      "auth/send-verification",
      "POST",
      { channel },
    ),
  verifyContact: (channel: "email" | "phone", code: string) =>
    request<Person>("auth/verify-contact", "POST", { channel, code }),
  acceptConsent: (body: {
    consent_given: boolean;
    privacy_notice_version?: string;
    consent_version?: string;
    purpose?: string;
    client_channel?: string;
  }) => request<Person>("auth/consent", "POST", body),
  submitIdentityProofing: (body: {
    document_type: "aadhaar_ref" | "pan_ref" | "passport_ref" | "driving_license";
    document_last4: string;
    full_name_confirmed: string;
    attestation_accepted: boolean;
  }) => request<Person>("auth/identity-verify", "POST", body),
  biometricStatus: () => request<import("@/types").BiometricStatusResponse>("biometrics/status"),
  deleteBiometricData: () => request<import("@/types").BiometricDeleteResponse>("biometrics/my-data", "DELETE"),
  adminReviews: (statusFilter: "pending" | "all" = "pending") =>
    request<import("@/types").AdminReviewItem[]>(
      `admin/reviews?status_filter=${encodeURIComponent(statusFilter)}`,
    ),
  decideReview: (
    templateId: string,
    decision: import("@/types").AdminReviewDecisionAction,
    notes?: string,
  ) =>
    request<import("@/types").AdminReviewDecisionResult>(`admin/reviews/${encodeURIComponent(templateId)}/decision`, "POST", {
      decision,
      notes,
    }),
  adminMerchants: (statusFilter: "pending" | "active" | "rejected" | "all" = "pending") =>
    request<import("@/types").AdminMerchantApprovalItem[]>(
      `admin/merchants?status_filter=${encodeURIComponent(statusFilter)}`,
    ),
  decideMerchantApproval: (
    userId: string,
    body: {
      decision: import("@/types").MerchantApprovalDecisionAction;
      notes?: string;
      store_name?: string;
      store_address?: string;
    },
  ) =>
    request<import("@/types").MerchantApprovalDecisionResult>(
      `admin/merchants/${encodeURIComponent(userId)}/decision`,
      "POST",
      body,
    ),
};
