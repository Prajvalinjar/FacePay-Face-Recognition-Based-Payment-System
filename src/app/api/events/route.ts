import { NextRequest } from "next/server";
import { getBackendBaseUrl } from "@/lib/api/backend-url";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  try {
    const fastapiBase = getBackendBaseUrl();
    if (!fastapiBase) {
      return new Response('data: {"event": "unconfigured"}\n\n', {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache, no-transform",
        },
      });
    }
    const res = await fetch(`${fastapiBase}/events`, {
      headers: {
        Accept: "text/event-stream",
        "Cache-Control": "no-cache",
      },
      signal: req.signal,
    });

    if (!res.ok || !res.body) {
      return new Response('data: {"event": "connected"}\n\n', {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    return new Response(res.body, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch {
    return new Response('data: {"event": "error"}\n\n', {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
      },
    });
  }
}
