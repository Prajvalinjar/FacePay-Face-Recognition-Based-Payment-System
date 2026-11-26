import Link from "next/link";
import { sessionResult } from "@/lib/auth/server";
import { Brand } from "@/components/ui/common";
export default async function Page() {
  const { user: me } = await sessionResult();
  return (
    <main id="main" className="standalone">
      <Brand />
      <h1>Access restricted</h1>
      <p>This page requires a different workspace role.</p>
      <Link
        className="btn primary"
        href={me ? "/" + me.role + "/dashboard" : "/login"}
      >
        Return to my workspace
      </Link>
    </main>
  );
}
