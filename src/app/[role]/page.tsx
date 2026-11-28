import { notFound } from "next/navigation";
import { mockMode } from "@/lib/api/server";
import { AuthForm, type Flow } from "@/features/auth/auth-form";
export const dynamic = "force-dynamic";
export default async function AuthPage({
  params,
  searchParams,
}: {
  params: Promise<{ role: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { role: flow } = await params;
  if (
    !["login", "register", "forgot-password", "reset-password"].includes(flow)
  )
    notFound();
  const q = await searchParams;
  return (
    <AuthForm
      flow={flow as Flow}
      mock={mockMode()}
      next={q.next || ""}
      token={q.token || ""}
      expired={q.expired === "1"}
      unavailable={q.unavailable === "1"}
      initialEmail={q.email || ""}
    />
  );
}
