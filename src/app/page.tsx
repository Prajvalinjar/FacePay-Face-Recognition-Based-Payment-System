import { redirect } from "next/navigation";
import { session } from "@/lib/auth/server";
import { mockMode } from "@/lib/api/server";
import { Shell } from "@/components/layout/shell";
import { Overview } from "@/components/dashboard/overview";
import { createFixtures } from "@/mocks/fixtures";
import { overview } from "@/mocks/metrics";
export const dynamic = "force-dynamic";
export default async function Home() {
  const me = await session();
  if (me) redirect("/" + me.role + "/dashboard");
  if (!mockMode()) redirect("/login");
  return (
    <Shell role="admin" section="dashboard" me={null} mock>
      <Overview role="admin" preview initial={overview(createFixtures(), 7)} />
    </Shell>
  );
}
