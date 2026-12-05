import { roles, type Role } from "@/types";
import { sessionResult } from "@/lib/auth/server";
import { mockMode } from "@/lib/api/server";
import { Shell } from "@/components/layout/shell";
import {
  AdminLayout,
  CustomerLayout,
  StoreOwnerLayout,
} from "@/components/layout/portals";

export default async function RoleLayout({
  params,
  children,
}: {
  params: Promise<{ role: string }>;
  children: React.ReactNode;
}) {
  const { role } = await params;

  // Auth routes (/login, /register, /forgot-password, /reset-password) render standalone without dashboard chrome.
  if (!roles.includes(role as Role)) {
    return <>{children}</>;
  }

  const typedRole = role as Role;
  const { user: me } = await sessionResult();

  // Only mount portal chrome when the authenticated session matches the target portal role;
  // unauthorized / unauthenticated requests are redirected safely inside [section]/page.tsx.
  if (!me || me.role !== typedRole) {
    return <>{children}</>;
  }

  const mock = mockMode();

  if (typedRole === "admin") {
    return (
      <AdminLayout me={me} mock={mock}>
        {children}
      </AdminLayout>
    );
  }

  if (typedRole === "user") {
    return (
      <CustomerLayout me={me} mock={mock}>
        {children}
      </CustomerLayout>
    );
  }

  if (typedRole === "store") {
    return (
      <StoreOwnerLayout me={me} mock={mock}>
        {children}
      </StoreOwnerLayout>
    );
  }

  return (
    <Shell role={typedRole} me={me} mock={mock}>
      {children}
    </Shell>
  );
}
