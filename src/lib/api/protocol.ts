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
  status: z.enum(["capturing", "processing", "completed", "failed"]),
  required: z.number().int().positive(),
  count: z.number().int().nonnegative(),
  message: z.string().optional(),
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
  entry_type: z.string(),
  amount_paise: z.number(),
  amount_rupees: z.number(),
  balance_after_rupees: z.number(),
  created_at: z.string(),
});
const transactionSchema = z.object({
  id: z.string(),
  transaction_type: z.string(),
  amount_paise: z.number(),
  amount_rupees: z.number(),
  description: z.string(),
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
  device_id: z.string(),
  merchant_user_id: z.string(),
  customer_user_id: z.string().nullish(),
  customer_name: z.string().nullish(),
  amount_paise: z.number(),
  amount_rupees: z.number(),
  status: z.string(),
  failure_reason: z.string().nullish(),
  receipt: receiptSchema.nullish(),
  expires_at: z.string(),
  created_at: z.string(),
});
export function parseResponse(path: string, method: string, data: unknown) {
  let schema: z.ZodType | undefined;
  if (["auth/login", "auth/session", "profile"].includes(path)) schema = person;
  else if (path === "auth/register")
    schema = z.object({ pending: z.boolean() });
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
  else if (path === "scanners") schema = z.array(scanner);
  else if (path.startsWith("scanners/")) schema = received;
  else if (path === "wallet") schema = walletSchema;
  else if (path === "wallet/topups" || path === "wallet/transfers") schema = transactionSchema;
  else if (path === "wallet/transactions") schema = walletHistorySchema;
  else if (path.startsWith("merchant/payments")) schema = paymentSessionSchema;
  else if (path === "merchant/transactions") schema = z.array(z.any());
  else if (path === "merchant/analytics" || path === "merchant/refunds") schema = z.record(z.string(), z.any());
  else if (path === "registration/centers") schema = z.array(z.any());
  else if (path.startsWith("registration/appointments")) schema = z.union([z.array(z.any()), z.record(z.string(), z.any())]);
  else if (path === "agent/overview") schema = z.record(z.string(), z.any());
  else if (path.startsWith("agent/assignments")) schema = z.union([z.array(z.any()), z.record(z.string(), z.any())]);
  else if (path === "admin/overview") schema = z.record(z.string(), z.any());
  else if (path === "admin/transactions" || path === "admin/security-events") schema = z.array(z.any());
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
