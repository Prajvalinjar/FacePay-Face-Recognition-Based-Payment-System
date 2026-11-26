import { NextRequest, NextResponse } from "next/server";
import { getBackendBaseUrl } from "@/lib/api/backend-url";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Forward untouched raw request bytes and Cashfree signature headers directly to FastAPI
 * so HMAC-SHA256 verification evaluates the exact payload signed by Cashfree.
 */
export async function POST(req: NextRequest) {
  const fastapiBase = getBackendBaseUrl();
  if (!fastapiBase) {
    return NextResponse.json(
      { message: "FastAPI connection has not been configured." },
      { status: 503 },
    );
  }

  try {
    const rawBytes = await req.arrayBuffer();
    const headers = new Headers({
      "Content-Type": req.headers.get("content-type") || "application/json",
    });
    const ts = req.headers.get("x-webhook-timestamp");
    const sig = req.headers.get("x-webhook-signature");
    if (ts) headers.set("x-webhook-timestamp", ts);
    if (sig) headers.set("x-webhook-signature", sig);

    const upstream = await fetch(`${fastapiBase}/webhooks/cashfree`, {
      method: "POST",
      headers,
      body: rawBytes,
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    const data = await upstream.json().catch(() => ({}));
    return NextResponse.json(data, {
      status: upstream.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { message: "Unable to forward Cashfree webhook to backend." },
      { status: 502 },
    );
  }
}
