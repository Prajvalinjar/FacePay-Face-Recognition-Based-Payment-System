import { parseResponse } from "./protocol";
import { ApiError } from "./errors";
import type { Call, Reply } from "@/mocks/service";
export const cookieName = "facepay_session";
export function mockMode() {
  if (process.env.VITEST) {
    return process.env.PALMPASS_MODE !== "fastapi";
  }
  return (
    process.env.PALMPASS_MODE === "mock" ||
    process.env.FACEPAY_MODE === "mock" ||
    process.env.NEXT_PUBLIC_MOCK_MODE === "true"
  );
}
export async function callService(call: Call): Promise<Reply> {
  const isMock = mockMode();
  console.log(
    `[FACEPAY-ROUTER] ${new Date().toISOString()} ${call.method} /${call.path} | Mode: ${
      isMock ? "MOCK (Simulated)" : "REAL (FastAPI Backend)"
    }`
  );
  if (isMock) {
    const { mockCall } = await import("@/mocks/service");
    return mockCall(call);
  }
  if (call.path === "auth/demo" || call.path.startsWith("preview/"))
    throw new ApiError(404, "Demo mode is disabled.");
  const hasBatchFixture =
    call.body &&
    typeof call.body === "object" &&
    "captures" in call.body &&
    Array.isArray(call.body.captures) &&
    call.body.captures.some(
      (c: unknown) =>
        c !== null &&
        typeof c === "object" &&
        "source" in c &&
        (c as { source?: unknown }).source === "fixture",
    );
  if (
    call.body &&
    typeof call.body === "object" &&
    ("scenario" in call.body ||
      hasBatchFixture ||
      ("capture" in call.body &&
        call.body.capture &&
        typeof call.body.capture === "object" &&
        "source" in call.body.capture &&
        call.body.capture.source === "fixture"))
  )
    throw new ApiError(
      422,
      "Simulated captures and outcomes are disabled in integrated mode.",
    );
  const { getBackendBaseUrl } = await import("@/lib/api/backend-url");
  const fastapiBase = getBackendBaseUrl();
  if (!fastapiBase)
    throw new ApiError(503, "FastAPI connection has not been configured.");
  const url = new URL(fastapiBase + "/" + call.path);
  url.search = call.params.toString();
  const headers = new Headers({ Accept: "application/json" });
  if (call.requestId) headers.set("X-Request-ID", call.requestId);
  if (call.token)
    headers.set("Cookie", cookieName + "=" + encodeURIComponent(call.token));
  if (call.body !== undefined) headers.set("Content-Type", "application/json");
  let res: Response;
  try {
    res = await fetch(url, {
      method: call.method,
      headers,
      body: call.body === undefined ? undefined : JSON.stringify(call.body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
  } catch (error) {
    console.error(`[FACEPAY-ROUTER ERROR] [request_id=${call.requestId ?? "none"}] Failed connecting to FastAPI at ${fastapiBase}:`, error);
    throw new ApiError(
      error instanceof Error && error.name === "TimeoutError" ? 504 : 502,
      process.env.NODE_ENV === "production"
        ? "Biometric backend service is temporarily unavailable. Please retry."
        : `FastAPI inference backend is unreachable at ${fastapiBase}. Real ML mode active; refusing to fall back silently to mock mode.`,
      "BACKEND_UNREACHABLE",
      call.requestId,
    );
  }
  const resRequestId = res.headers.get("x-request-id") || call.requestId;
  const data =
    res.status === 204
      ? {}
      : await res.json().catch(() => {
          throw new ApiError(
            502,
            "The service returned an unreadable response.",
            "INVALID_BACKEND_RESPONSE",
            resRequestId,
          );
        });
  if (!res.ok) {
    const detailObj =
      data.detail && typeof data.detail === "object"
        ? (data.detail as { code?: unknown; message?: unknown })
        : null;
    const errorCode =
      typeof data.code === "string"
        ? data.code
        : typeof detailObj?.code === "string"
          ? detailObj.code
          : undefined;
    const errorMessage =
      typeof data.message === "string"
        ? data.message
        : typeof detailObj?.message === "string"
          ? detailObj.message
          : typeof data.detail === "string"
            ? data.detail
            : "The service could not complete this action.";
    const errReqId =
      typeof data.request_id === "string" ? data.request_id : resRequestId;
    console.warn(
      `[FACEPAY-ROUTER] ${call.method} /${call.path} -> ${res.status} code=${errorCode ?? "NONE"} requestId=${errReqId ?? "none"}`,
    );
    throw new ApiError(res.status, errorMessage, errorCode, errReqId);
  }
  const cookie = res.headers
    .getSetCookie()
    .find((c) => c.startsWith(cookieName + "="));
  return {
    data: parseResponse(call.path, call.method, data),
    status: res.status === 204 ? 200 : res.status,
    requestId: resRequestId,
    ...(cookie
      ? {
          session:
            decodeURIComponent(
              cookie.split(";")[0].slice(cookieName.length + 1),
            ) || null,
        }
      : {}),
  };
}
