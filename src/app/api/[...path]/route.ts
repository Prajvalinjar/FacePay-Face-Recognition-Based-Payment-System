import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { callService, cookieName, mockMode } from "@/lib/api/server";
import { ApiError } from "@/lib/api/errors";
import { createFixtures } from "@/mocks/fixtures";
import { overview } from "@/mocks/metrics";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
const allowed =
  /^(auth\/(login|register|logout|session|reset|forgot|demo|send-verification|verify-contact|consent|identity-verify)|scanners(\/[a-zA-Z0-9-]+\/capture)?|dashboard|profile|settings|preview\/dashboard|records\/(users|owners|stores|devices|identifications|enrollments|audit|templates)(\/[a-zA-Z0-9-]+)?|enrollment\/(start|capture|batch|cancel|status\/[a-zA-Z0-9-]+)|biometrics\/(status|my-data)|identification|wallet(\/(topups|transactions|transfers|gateway\/(config|orders(\/[a-zA-Z0-9_-]+(\/(attempt|authorize|confirm|retry|outcome))?)?)|cashfree\/(config|orders(\/[a-zA-Z0-9_-]+\/verify)?)))?|merchant(\/(devices|payments(\/[a-zA-Z0-9-]+(\/(scan|authorize|challenge))?)?|transactions|analytics|refunds))?|registration\/(centers|appointments(\/[a-zA-Z0-9-]+|\/me)?)|agent\/(overview|assignments(\/[a-zA-Z0-9-]+)?)|admin\/(overview|transactions|security-events|system-info|biometrics\/diagnostics|reviews(\/[a-zA-Z0-9-]+\/decision)?|stores\/(pending|[a-zA-Z0-9_-]+\/(approve|reject)))|events)$/;
async function handle(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> },
) {
  const requestId =
    req.headers.get("x-request-id") || `fp-${crypto.randomUUID().slice(0, 12)}`;
  let resolvedPath = "";
  try {
    const path = (await ctx.params).path.join("/");
    resolvedPath = path;
    if (!allowed.test(path)) throw new ApiError(404, "Endpoint unavailable.");
    if (path === "admin/stores/pending" && req.method !== "GET")
      throw new ApiError(405, "Method not allowed.");
    if ((path === "admin/biometrics/diagnostics" || path === "admin/system-info") && req.method !== "GET")
      throw new ApiError(405, "Method not allowed.");
    if (path === "merchant/devices" && req.method !== "GET" && req.method !== "POST")
      throw new ApiError(405, "Method not allowed.");
    if (/^merchant\/payments\/[a-zA-Z0-9-]+\/challenge$/.test(path) && req.method !== "POST")
      throw new ApiError(405, "Method not allowed.");
    if (/^admin\/stores\/[a-zA-Z0-9_-]+\/(approve|reject)$/.test(path) && req.method !== "POST")
      throw new ApiError(405, "Method not allowed.");
    const params = req.nextUrl.searchParams;
    let body: unknown;
    if (req.method !== "GET" && req.method !== "DELETE") {
      const origin = req.headers.get("origin");
      if (
        origin &&
        origin !== req.nextUrl.origin &&
        new URL(origin).host !== req.headers.get("host")
      )
        throw new ApiError(403, "Cross-origin request rejected.");
      if (!req.headers.get("content-type")?.startsWith("application/json"))
        throw new ApiError(415, "JSON request required.");
      if (Number(req.headers.get("content-length")) > 5000000)
        throw new ApiError(413, "Image exceeds the capture limit.");
      const raw = await req.text();
      if (raw.length > 5000000)
        throw new ApiError(413, "Image exceeds the capture limit.");
      try {
        body = JSON.parse(raw);
      } catch {
        throw new ApiError(400, "Invalid JSON.");
      }
    }
    if (req.method === "DELETE") {
      const origin = req.headers.get("origin");
      if (
        origin &&
        origin !== req.nextUrl.origin &&
        new URL(origin).host !== req.headers.get("host")
      )
        throw new ApiError(403, "Cross-origin request rejected.");
    }
    if (path === "preview/dashboard" && mockMode() && req.method === "GET")
      return NextResponse.json(
        overview(createFixtures(), params.get("days") === "30" ? 30 : 7),
        { headers: { "Cache-Control": "no-store", "X-Request-ID": requestId } },
      );
    const reply = await callService({
      path,
      params,
      method: req.method,
      body,
      token: req.cookies.get(cookieName)?.value || "",
      requestId,
    });
    const outRequestId = reply.requestId || requestId;
    const res = NextResponse.json(reply.data, {
      status: reply.status || 200,
      headers: { "Cache-Control": "no-store", "X-Request-ID": outRequestId },
    });
    if (reply.session !== undefined) {
      const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
      const isHttps = req.nextUrl.protocol === "https:" || forwardedProto === "https";
      const secureCookie =
        process.env.COOKIE_SECURE !== undefined
          ? process.env.COOKIE_SECURE === "true"
          : isHttps;
      res.cookies.set(cookieName, reply.session || "", {
        httpOnly: true,
        sameSite: "lax",
        secure: secureCookie,
        path: "/",
        ...(reply.session ? {} : { maxAge: 0 }),
      });
    }
    return res;
  } catch (e) {
    const status =
      e instanceof ApiError ? e.status : e instanceof ZodError ? 422 : 500;
    const code = e instanceof ApiError ? e.code : e instanceof ZodError ? "VALIDATION_ERROR" : "INTERNAL_SERVER_ERROR";
    const errRequestId = e instanceof ApiError && e.requestId ? e.requestId : requestId;
    const message =
      e instanceof ApiError
        ? e.message
        : e instanceof ZodError
          ? e.issues[0]?.message
          : "The service is unavailable. Please retry.";
    console.error(
      `[FACEPAY-API] ${req.method} /api/${resolvedPath} -> ${status} code=${code ?? "NONE"} requestId=${errRequestId}: ${message}`,
    );
    return NextResponse.json(
      {
        message,
        ...(code ? { code } : {}),
        request_id: errRequestId,
      },
      {
        status,
        headers: {
          "Cache-Control": "no-store",
          "X-Request-ID": errRequestId,
        },
      },
    );
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
