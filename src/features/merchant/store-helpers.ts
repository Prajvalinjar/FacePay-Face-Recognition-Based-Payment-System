import type { MerchantTransactionRecord } from "@/types";

export const COMPLETED_PAYMENT_STATUSES = new Set(["SUCCEEDED"]);
export const PENDING_PAYMENT_STATUSES = new Set([
  "CREATED",
  "AWAITING_SCAN",
  "IDENTIFIED",
  "AWAITING_AUTHORIZATION",
]);
export const FAILED_PAYMENT_STATUSES = new Set(["FAILED", "CANCELLED", "EXPIRED"]);
export const REFUNDED_PAYMENT_STATUSES = new Set(["REFUNDED"]);

export function normalizePaymentStatus(status?: string | null): string {
  return (status || "").trim().toUpperCase();
}

export function isCompletedPayment(tx: Pick<MerchantTransactionRecord, "status">): boolean {
  return COMPLETED_PAYMENT_STATUSES.has(normalizePaymentStatus(tx.status));
}

export function isPendingPayment(tx: Pick<MerchantTransactionRecord, "status">): boolean {
  return PENDING_PAYMENT_STATUSES.has(normalizePaymentStatus(tx.status));
}

export function isFailedPayment(tx: Pick<MerchantTransactionRecord, "status">): boolean {
  return FAILED_PAYMENT_STATUSES.has(normalizePaymentStatus(tx.status));
}

export function isRefundedPayment(tx: Pick<MerchantTransactionRecord, "status">): boolean {
  return REFUNDED_PAYMENT_STATUSES.has(normalizePaymentStatus(tx.status));
}

export function getFriendlyStatusLabel(status?: string | null): string {
  const norm = normalizePaymentStatus(status);
  switch (norm) {
    case "SUCCEEDED":
      return "Succeeded";
    case "CREATED":
      return "Created";
    case "AWAITING_SCAN":
      return "Awaiting Scan";
    case "IDENTIFIED":
      return "Identified";
    case "AWAITING_AUTHORIZATION":
      return "Awaiting Authorization";
    case "FAILED":
      return "Failed";
    case "CANCELLED":
      return "Cancelled";
    case "EXPIRED":
      return "Expired";
    case "REFUNDED":
      return "Refunded";
    default:
      return norm || "Unknown";
  }
}

export function formatCustomerDisplayName(rawName?: string | null): string {
  const cleaned = (rawName || "").trim();
  if (
    !cleaned ||
    cleaned === "Customer" ||
    cleaned === "Enrolled Customer" ||
    cleaned === "Unknown"
  ) {
    return "Customer unavailable";
  }
  return cleaned;
}

export function formatTerminalDisplayId(
  tx: Pick<MerchantTransactionRecord, "device_id" | "terminal_id">,
): string {
  const id = (tx.device_id || tx.terminal_id || "").trim();
  return id || "Unassigned";
}

export function formatPaymentReference(
  tx: Pick<MerchantTransactionRecord, "id" | "session_id">,
): string {
  return (tx.session_id || tx.id || "").trim();
}

export function getISTDateKey(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function isTodayIST(isoString: string): boolean {
  const txKey = getISTDateKey(isoString);
  if (!txKey) return false;
  const todayKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return txKey === todayKey;
}

export function formatDateTimeIST(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export function formatTimeIST(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export interface ComputedStoreMetrics {
  todayCompletedCount: number;
  todayCompletedValue: number;
  completedCount: number;
  completedValue: number;
  averageCompletedValue: number | null;
  pendingCount: number;
  failedCount: number;
  cancelledCount: number;
  expiredCount: number;
  failedTotalCount: number;
  refundedCount: number;
  refundedValue: number;
  authorizationRatePct: number | null;
  totalLoaded: number;
}

export function computeStoreMetrics(
  transactions: MerchantTransactionRecord[],
): ComputedStoreMetrics {
  const completed = transactions.filter(isCompletedPayment);
  const todayCompleted = completed.filter((t) => isTodayIST(t.created_at));
  const pending = transactions.filter(isPendingPayment);
  const failed = transactions.filter((t) => normalizePaymentStatus(t.status) === "FAILED");
  const cancelled = transactions.filter((t) => normalizePaymentStatus(t.status) === "CANCELLED");
  const expired = transactions.filter((t) => normalizePaymentStatus(t.status) === "EXPIRED");
  const refunded = transactions.filter(isRefundedPayment);

  const completedValue = completed.reduce((sum, t) => sum + (Number(t.amount_rupees) || 0), 0);
  const todayCompletedValue = todayCompleted.reduce(
    (sum, t) => sum + (Number(t.amount_rupees) || 0),
    0,
  );
  const refundedValue = refunded.reduce((sum, t) => sum + (Number(t.amount_rupees) || 0), 0);

  const failedTotalCount = failed.length + cancelled.length + expired.length;
  const resolvedOutcomes = completed.length + failedTotalCount;
  const authorizationRatePct =
    resolvedOutcomes > 0
      ? Number(((completed.length / resolvedOutcomes) * 100).toFixed(1))
      : null;

  return {
    todayCompletedCount: todayCompleted.length,
    todayCompletedValue,
    completedCount: completed.length,
    completedValue,
    averageCompletedValue: completed.length > 0 ? completedValue / completed.length : null,
    pendingCount: pending.length,
    failedCount: failed.length,
    cancelledCount: cancelled.length,
    expiredCount: expired.length,
    failedTotalCount,
    refundedCount: refunded.length,
    refundedValue,
    authorizationRatePct,
    totalLoaded: transactions.length,
  };
}

let orderCounter = 0;

/**
 * Generates a collision-resistant local POS Order Reference (distinct from the
 * authoritative backend PaymentSession ID created upon submission).
 */
export function generateOrderReference(): string {
  orderCounter = (orderCounter + 1) % 4096;
  const year = new Date().getFullYear();
  const tsPart = Math.floor(Date.now() / 1000)
    .toString(36)
    .toUpperCase()
    .slice(-5);

  let randPart = "";
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(3);
    crypto.getRandomValues(bytes);
    randPart = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
  } else {
    randPart = (Math.floor(Math.random() * 0xffffff) ^ orderCounter)
      .toString(16)
      .padStart(6, "0")
      .toUpperCase()
      .slice(-6);
  }
  const seqHex = orderCounter.toString(16).padStart(3, "0").toUpperCase();
  return `FP-${year}-${tsPart}${seqHex}-${randPart.slice(0, 4)}`;
}

export type BrowserCameraState =
  | "Available"
  | "Permission Required"
  | "Permission Denied"
  | "Unavailable";

export interface BrowserCameraCheckResult {
  state: BrowserCameraState;
  detail: string;
  deviceCount: number | null;
}

export async function checkBrowserCameraStatus(): Promise<BrowserCameraCheckResult> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== "function"
  ) {
    return {
      state: "Unavailable",
      detail: "Browser MediaDevices API unavailable in this environment.",
      deviceCount: null,
    };
  }

  let permissionState: PermissionState | null = null;
  try {
    if (navigator.permissions && typeof navigator.permissions.query === "function") {
      const status = await navigator.permissions.query({
        name: "camera" as PermissionName,
      });
      permissionState = status.state;
    }
  } catch {
    // Permissions API for camera is unsupported on some browsers (e.g. Safari/jsdom)
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoInputs = devices.filter((d) => d.kind === "videoinput");
    if (videoInputs.length === 0) {
      return {
        state: "Unavailable",
        detail: "No camera input device detected.",
        deviceCount: 0,
      };
    }

    if (permissionState === "denied") {
      return {
        state: "Permission Denied",
        detail: "Camera access blocked in browser settings.",
        deviceCount: videoInputs.length,
      };
    }

    const hasReadableLabel = videoInputs.some((d) => Boolean(d.label));
    if (permissionState === "prompt" && !hasReadableLabel) {
      return {
        state: "Permission Required",
        detail: `${videoInputs.length} camera(s) found; grant permission when opening POS scan.`,
        deviceCount: videoInputs.length,
      };
    }

    return {
      state: "Available",
      detail: `${videoInputs.length} video input(s) detected via WebRTC.`,
      deviceCount: videoInputs.length,
    };
  } catch {
    return {
      state: permissionState === "denied" ? "Permission Denied" : "Unavailable",
      detail: "Unable to query browser camera devices.",
      deviceCount: null,
    };
  }
}

function escapeCsvCell(value: unknown): string {
  let str = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildTransactionsCsv(rows: MerchantTransactionRecord[]): string {
  const headers = [
    "Payment Session ID",
    "Date & Time (IST)",
    "Customer",
    "POS Terminal",
    "Amount (INR)",
    "Status",
    "Receipt Number",
  ];
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(
      [
        formatPaymentReference(row),
        formatDateTimeIST(row.created_at),
        formatCustomerDisplayName(row.customer_name),
        formatTerminalDisplayId(row),
        Number(row.amount_rupees || 0).toFixed(2),
        normalizePaymentStatus(row.status) || "UNKNOWN",
        row.receipt_number || "",
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }
  return lines.join("\n");
}
