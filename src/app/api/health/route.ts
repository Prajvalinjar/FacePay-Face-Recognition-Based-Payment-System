import { NextRequest, NextResponse } from "next/server";
import { getBackendBaseUrl } from "@/lib/api/backend-url";
import { mockMode } from "@/lib/api/server";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

export async function GET(req: NextRequest) {
  const backendUrl = getBackendBaseUrl();
  const isMock = mockMode();
  const deepCheck = req.nextUrl.searchParams.get("deep") !== "false";

  if (!isMock && !backendUrl) {
    return NextResponse.json(
      {
        status: "misconfigured",
        service: "facepay-frontend",
        mock_mode: false,
        backend_configured: false,
        backend_reachable: false,
        timestamp: new Date().toISOString(),
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  let backendReachable: boolean | null = null;
  let backendStatus = "not_checked";

  if (!isMock && backendUrl && deepCheck) {
    try {
      const upstream = await fetch(`${backendUrl}/health`, {
        method: "GET",
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      backendReachable = upstream.ok;
      if (upstream.ok) {
        const data = await upstream.json().catch(() => ({}));
        backendStatus = typeof data?.status === "string" ? data.status : "healthy";
      } else {
        backendStatus = `http_${upstream.status}`;
      }
    } catch {
      backendReachable = false;
      backendStatus = "unreachable";
    }
  }

  return NextResponse.json(
    {
      status: backendReachable === false ? "degraded" : "ok",
      service: "facepay-frontend",
      mock_mode: isMock,
      backend_configured: Boolean(backendUrl),
      backend_reachable: backendReachable,
      backend_status: backendStatus,
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
