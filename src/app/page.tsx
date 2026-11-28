import { redirect } from "next/navigation";
import { sessionResult } from "@/lib/auth/server";
import { mockMode } from "@/lib/api/server";
import { AdminLayout } from "@/components/layout/portals";
import { Overview } from "@/components/dashboard/overview";
import { createFixtures } from "@/mocks/fixtures";
import { overview } from "@/mocks/metrics";
export const dynamic = "force-dynamic";
export default async function Home() {
  const { user: me, backendUnavailable } = await sessionResult();
  if (me) redirect("/" + me.role + "/dashboard");
  if (backendUnavailable) redirect("/login?unavailable=1");
  if (!mockMode()) redirect("/login");
  return (
    <AdminLayout section="dashboard" me={null} mock>
      <Overview role="admin" preview initial={overview(createFixtures(), 7)} />
    </AdminLayout>
  );
}
