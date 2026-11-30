import { z } from "zod";
import { roles } from "@/types";
import { ApiError } from "./errors";
// Parse trusted-service responses before they reach UI branches that display a biometric result.
const person = z.object({
  id: z.coerce.string(),
  name: z.string().nullish().transform((v) => v ?? "User"),
  email: z.string().nullish().transform((v) => v ?? ""),
  phone: z.string().nullish().transform((v) => v ?? ""),
  role: z.enum(roles),
  workspace: z.string().optional(),
  email_verified: z.boolean().optional(),
  phone_verified: z.boolean().optional(),
  identity_verified: z.boolean().optional(),
  identity_verification_level: z.string().optional(),
  privacy_notice_accepted: z.boolean().optional(),
  payment_eligible: z.boolean().optional(),
  express_checkout_enabled: z.boolean().optional(),
  express_max_amount_paise: z.number().optional(),
  has_active_biometric: z.boolean().optional(),
  biometric_status: z.string().nullish(),
  biometric_canonical_status: z.string().nullish(),
  biometric_label: z.string().nullish(),
});
const item = z.object({
  id: z.coerce.string(),
  name: z.string().nullish().transform((v) => v ?? "Unknown"),
  detail: z.string().nullish().transform((v) => v ?? ""),
  status: z.string().nullish().transform((v) => v ?? "Active"),
  created: z
    .string()
    .nullish()
    .transform((s) => (s ? (s.includes("Z") || s.includes("+") ? s : s + "Z") : new Date().toISOString())),
  storeId: z
    .coerce
    .string()
    .nullish()
    .transform((v) => v || undefined),
  deviceId: z
    .coerce
    .string()
    .nullish()
    .transform((v) => v || undefined),
  userId: z
    .coerce
    .string()
    .nullish()
    .transform((v) => v || undefined),
  score: z
    .coerce
    .number()
    .nullish()
    .transform((v) => v ?? undefined),
  version: z
    .coerce
    .number()
    .nullish()
    .transform((v) => v ?? undefined),
});
const job = z.object({
  id: z.string(),
  status: z.enum(["capturing", "processing", "completed", "failed", "cancelled", "expired"]),
  required: z.number().int().positive(),
  count: z.number().int().nonnegative(),
  message: z.string().optional(),
  challenge_nonce: z.string().nullish(),
  expires_at: z.string().nullish(),
  template_status: z.string().nullish(),
  payment_eligible: z.boolean().nullish(),
  liveness_status: z.string().nullish(),
  accepted_in_batch: z.number().int().nonnegative().nullish(),
  rejected_in_batch: z.number().int().nonnegative().nullish(),
  last_rejection: z.string().nullish(),
});
const identified = item
  .extend({
    status: z.enum(["Matched", "Unknown", "Rejected"]),
    storeId: z.string(),
    deviceId: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.status === "Matched" ? !v.userId : !!v.userId)
      ctx.addIssue({
        code: "custom",
        message: "Result and identity disagree.",
      });
  });
const point = z.object({
  label: z.string(),
  matched: z.number(),
  unknown: z.number(),
});
const dashboard = z.object({
  date: z.string(),
  checks: z.number(),
  matched: z.number(),
  users: z.number(),
  active: z.number(),
  devices: z.number(),
  enrolled: z.number(),
  previousChecks: z.number(),
  series: z.array(point),
  recent: z.array(item),
  fleet: z.array(item),
});
const page = z.object({
  items: z.array(item).default([]),
  page: z.coerce.number().int().nonnegative().default(1),
  pages: z.coerce.number().int().nonnegative().default(1),
  total: z.coerce.number().int().nonnegative().default(0),
});
const scanner = z.object({
  id: z.string(),
  name: z.string(),
  ready: z.boolean(),
  message: z.string(),
});
const received = z.object({
  source: z.literal("nir-device"),
  captureId: z.string().min(1),
  sampleId: z.string(),
});
const walletSchema = z.object({
  id: z.string(),
  user_id: z.string(),
  balance_paise: z.number(),
  balance_rupees: z.number(),
  currency: z.string(),
  wallet_type: z.string(),
  status: z.string(),
  daily_spent_paise: z.number(),
  daily_limit_paise: z.number(),
});
const ledgerEntrySchema = z.object({
  id: z.string(),
  entry_type: z.enum(["debit", "credit"]).or(z.string()),
  amount_paise: z.number(),
  amount_rupees: z.number(),
  balance_after_paise: z.number().optional(),
  balance_after_rupees: z.number(),
  created_at: z.string(),
});
const transactionSchema = z.object({
  id: z.string(),
  transaction_type: z.string(),
  direction: z.enum(["debit", "credit"]).optional(),
  amount_paise: z.number(),
  amount_rupees: z.number(),
  signed_amount_paise: z.number().optional(),
  signed_amount_rupees: z.number().optional(),
  description: z.string(),
  display_description: z.string().optional(),
  reference: z.string().optional(),
  counterparty: z.string().optional(),
  payment_session_id: z.string().nullish(),
  receipt_number: z.string().nullish(),
  biometric_verified: z.boolean().optional(),
  status: z.string(),
  created_at: z.string(),
  entries: z.array(ledgerEntrySchema).optional(),
});
const walletHistorySchema = z.object({
  balance_paise: z.number(),
  balance_rupees: z.number(),
  transactions: z.array(transactionSchema),
});
const receiptSchema = z.object({
  id: z.string(),
  receipt_number: z.string(),
  merchant_name: z.string(),
  customer_name: z.string(),
  amount_paise: z.number(),
  amount_rupees: z.number(),
  timestamp: z.string(),
});
const paymentSessionSchema = z.object({
  id: z.string(),
  store_id: z.string(),
  store_name: z.string().nullish(),
  device_id: z.string(),
  merchant_user_id: z.string(),
  customer_user_id: z.string().nullish(),
  customer_name: z.string().nullish(),
  amount_paise: z.number(),
  amount_rupees: z.number(),
  status: z.string(),
  failure_reason: z.string().nullish(),
  receipt: receiptSchema.nullish(),
  challenge_nonce: z.string().nullish(),
  liveness_status: z.string().nullish(),
  liveness_score: z.number().nullish(),
  attack_type: z.string().nullish(),
  liveness_challenge_type: z.string().nullish(),
  liveness_challenge_prompt: z.string().nullish(),
  liveness_challenge_nonce: z.string().nullish(),
  liveness_challenge_expires_at: z.string().nullish(),
  capture_auth_token: z.string().nullish(),
  pos_invoice_id: z.string().nullish(),
  authorized_at: z.string().nullish(),
  express_eligible: z.boolean().optional(),
  express_consent_required: z.boolean().optional(),
  express_ineligible_reason: z.string().nullish(),
  express_challenge_type: z.string().nullish(),
  express_challenge_prompt: z.string().nullish(),
  express_challenge_nonce: z.string().nullish(),
  express_challenge_expires_at: z.string().nullish(),
  express_max_amount_paise: z.number().nullish(),
  updated_customer_balance_paise: z.number().nullish(),
  updated_customer_balance_rupees: z.number().nullish(),
  updated_merchant_balance_paise: z.number().nullish(),
  updated_merchant_balance_rupees: z.number().nullish(),
  expires_at: z.string(),
  created_at: z.string(),
});
const adminMerchantApprovalItemSchema = z.object({
  user_id: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullish(),
  workspace: z.string().nullish(),
  status: z.string(),
  email_verified: z.boolean().optional(),
  store_id: z.string().nullish(),
  store_name: z.string().nullish(),
  store_status: z.string().nullish(),
  device_id: z.string().nullish(),
  device_name: z.string().nullish(),
  device_status: z.string().nullish(),
  device_count: z.number().optional(),
  wallet_id: z.string().nullish(),
  wallet_status: z.string().nullish(),
  wallet_balance_paise: z.number().optional(),
  created_at: z.string().nullish(),
});
const merchantApprovalDecisionResultSchema = z.object({
  user_id: z.string(),
  name: z.string(),
  email: z.string(),
  status: z.string(),
  store_id: z.string().nullish(),
  store_name: z.string().nullish(),
  store_status: z.string().nullish(),
  device_id: z.string().nullish(),
  device_name: z.string().nullish(),
  device_status: z.string().nullish(),
  wallet_id: z.string().nullish(),
  store_provisioned: z.boolean(),
  device_provisioned: z.boolean(),
  idempotent: z.boolean(),
});
export function parseResponse(path: string, method: string, data: unknown) {
  let schema: z.ZodType | undefined;
  if (["auth/login", "auth/session", "profile", "auth/verify-contact", "auth/consent", "auth/identity-verify"].includes(path)) schema = person;
  else if (path === "auth/register")
    schema = z.object({ pending: z.boolean(), verification_required: z.boolean().optional(), payment_eligible: z.boolean().optional() });
  else if (path === "auth/send-verification")
    schema = z.object({ sent: z.boolean(), channel: z.string(), destination_masked: z.string(), expires_in_seconds: z.number(), dev_otp_preview: z.string().nullish() });
  else if (
    path === "auth/forgot" ||
    path === "auth/reset" ||
    path === "auth/logout"
  )
    schema = z.object({});
  else if (path.startsWith("records/")) schema = method === "GET" ? page : item;
  else if (path === "settings")
    schema = z.object({ workspace: z.string(), pageSize: z.number() });
  else if (path === "dashboard") schema = dashboard;
  else if (path === "identification") schema = identified;
  else if (path.startsWith("enrollment/")) schema = job;
  else if (path === "biometrics/status" || path === "biometrics/my-data" || path === "biometrics/express-preferences") schema = z.record(z.string(), z.any());
  else if (path === "scanners") schema = z.array(scanner);
  else if (path.startsWith("scanners/")) schema = received;
  else if (path === "wallet") schema = walletSchema;
  else if (path === "wallet/pending-approvals") schema = z.array(z.any());
  else if (path === "wallet/topups" || path === "wallet/transfers") schema = transactionSchema;
  else if (path === "wallet/transactions") schema = walletHistorySchema;
  else if (
    path === "wallet/gateway/config" ||
    path === "wallet/gateway/orders" ||
    path.startsWith("wallet/gateway/orders/") ||
    path === "wallet/cashfree/config" ||
    path === "wallet/cashfree/orders" ||
    path.startsWith("wallet/cashfree/orders/")
  )
    schema = z.union([z.record(z.string(), z.any()), z.array(z.any())]);
  else if (path === "merchant/pos/catalog") schema = z.array(z.any());
  else if (path === "merchant/pos/invoices")
    schema = method === "GET" ? z.array(z.any()) : z.record(z.string(), z.any());
  else if (path.startsWith("merchant/pos/invoices/")) schema = z.record(z.string(), z.any());
  else if (path.startsWith("merchant/payments/") && path.endsWith("/approval-challenge"))
    schema = z.record(z.string(), z.any());
  else if (path.startsWith("merchant/payments")) schema = paymentSessionSchema;
  else if (path === "merchant/transactions") schema = z.array(z.any());
  else if (path === "merchant/analytics" || path === "merchant/refunds") schema = z.record(z.string(), z.any());
  else if (path === "registration/centers") schema = z.array(z.any());
  else if (path.startsWith("registration/appointments")) schema = z.union([z.array(z.any()), z.record(z.string(), z.any())]);
  else if (path === "agent/overview") schema = z.record(z.string(), z.any());
  else if (path.startsWith("agent/assignments")) schema = z.union([z.array(z.any()), z.record(z.string(), z.any())]);
  else if (path === "admin/overview") schema = z.record(z.string(), z.any());
  else if (path === "admin/transactions" || path === "admin/security-events" || path === "admin/reviews") schema = z.array(z.any());
  else if (path.startsWith("admin/reviews/")) schema = z.record(z.string(), z.any());
  else if (path === "admin/merchants" && method === "GET")
    schema = z.array(adminMerchantApprovalItemSchema);
  else if (/^admin\/merchants\/[a-zA-Z0-9_-]+\/decision$/.test(path) && method === "POST")
    schema = merchantApprovalDecisionResultSchema;
  else if (path === "events") schema = z.any();
  if (!schema) throw new ApiError(502, "Unrecognized service contract.");
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    console.error(
      `[PARSE CONTRACT ERROR] path=${path} method=${method}:`,
      JSON.stringify(parsed.error.format()),
      "Received data:",
      JSON.stringify(data),
    );
    if (schema === page) {
      console.warn(`[PARSE CONTRACT RECOVERY] Recovering page for ${path}`);
      const rawData = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
      const rawItems = Array.isArray(rawData.items) ? rawData.items : [];
      return {
        items: rawItems.map((x: unknown) => {
          const rec = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
          return {
            id: String(rec.id || crypto.randomUUID()),
            name: String(rec.name || "Unknown"),
            detail: String(rec.detail || ""),
            status: String(rec.status || "Active"),
            created: String(rec.created || new Date().toISOString()),
            storeId: rec.storeId ? String(rec.storeId) : undefined,
            deviceId: rec.deviceId ? String(rec.deviceId) : undefined,
            userId: rec.userId ? String(rec.userId) : undefined,
            score: rec.score != null ? Number(rec.score) : undefined,
            version: rec.version != null ? Number(rec.version) : undefined,
          };
        }),
        page: Number(rawData.page) || 1,
        pages: Number(rawData.pages) || 1,
        total: Number(rawData.total) || rawItems.length,
      };
    }
    throw new ApiError(
      502,
      "The service returned an unexpected response. Check the API contract.",
    );
  }
  return parsed.data;
}
