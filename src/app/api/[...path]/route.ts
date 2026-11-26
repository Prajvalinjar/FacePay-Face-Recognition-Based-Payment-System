import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { callService, cookieName, mockMode } from "@/lib/api/server";
import { ApiError } from "@/lib/api/errors";
import { createFixtures } from "@/mocks/fixtures";
import { overview } from "@/mocks/metrics";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
const allowed =
  /^(auth\/(login|register|logout|session|reset|forgot|demo|send-verification|verify-contact|consent|identity-verify)|scanners(\/[a-zA-Z0-9-]+\/capture)?|dashboard|profile|settings|preview\/dashboard|records\/(users|owners|stores|devices|identifications|enrollments|audit|templates)(\/[a-zA-Z0-9-]+)?|enrollment\/(start|capture|batch|cancel|status\/[a-zA-Z0-9-]+)|biometrics\/(status|my-data)|identification|wallet(\/(topups|transactions|transfers|gateway\/(config|orders(\/[a-zA-Z0-9_-]+(\/(attempt|authorize|confirm|retry|outcome))?)?)|cashfree\/(config|orders(\/[a-zA-Z0-9_-]+\/verify)?)))?|merchant(\/(payments(\/[a-zA-Z0-9-]+(\/(scan|authorize))?)?|transactions|analytics|refunds))?|registration\/(centers|appointments(\/[a-zA-Z0-9-]+|\/me)?)|agent\/(overview|assignments(\/[a-zA-Z0-9-]+)?)|admin\/(overview|transactions|security-events|reviews(\/[a-zA-Z0-9-]+\/decision)?)|events)$/;
async function handle(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> },
) {
  try {
    const path = (await ctx.params).path.join("/");
    if (!allowed.test(path)) throw new ApiError(404, "Endpoint unavailable.");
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
        { headers: { "Cache-Control": "no-store" } },
      );
    const reply = await callService({
      path,
      params,
      method: req.method,
      body,
      token: req.cookies.get(cookieName)?.value || "",
    });
    const res = NextResponse.json(reply.data, {
      status: reply.status || 200,
      headers: { "Cache-Control": "no-store" },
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
    const message =
      e instanceof ApiError
        ? e.message
        : e instanceof ZodError
          ? e.issues[0]?.message
          : "The service is unavailable. Please retry.";
    return NextResponse.json(
      { message },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
