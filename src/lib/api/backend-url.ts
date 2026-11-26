/**
 * Resolves the upstream FastAPI backend URL for Next.js server-side routes and SSR calls.
 * Supports deployment environment variables without ever falling back to localhost in production.
 */
export function getBackendBaseUrl(): string {
  const candidates = [
    process.env.FASTAPI_BASE_URL,
    process.env.BACKEND_API_URL,
    process.env.NEXT_PUBLIC_API_URL,
  ];
  for (const candidate of candidates) {
    const cleaned = candidate?.trim().replace(/\/+$/, "");
    if (cleaned) return cleaned;
  }

  if (
    process.env.NODE_ENV !== "production" ||
    process.env.FACEPAY_ALLOW_LOCALHOST_FALLBACK === "true"
  ) {
    return "http://127.0.0.1:8000";
  }

  return "";
}
