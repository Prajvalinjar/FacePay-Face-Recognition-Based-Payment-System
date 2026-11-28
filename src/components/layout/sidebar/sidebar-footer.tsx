"use client";
import Link from "next/link";
import { LogOut, LogIn } from "lucide-react";
import { roleTitles } from "@/lib/config";
import type { Person, Role } from "@/types";

export function SidebarFooter({
  role,
  me,
  onLogout,
}: {
  role: Role;
  me: Person | null;
  onLogout: () => void;
}) {
  const initials =
    role === "store"
      ? "DM"
      : (me?.name || "User")
          .split(" ")
          .filter(Boolean)
          .slice(0, 2)
          .map((x) => x[0]?.toUpperCase())
          .join("") || "FP";

  const displayName =
    role === "store"
      ? "D-Mart - Store 001"
      : me?.name || (role === "admin" ? "Platform Administrator" : "Customer");

  const roleSubtitle =
    role === "user"
      ? "Customer Portal"
      : role === "store"
        ? "Store Owner"
        : me
          ? roleTitles[role]
          : "Read-only preview";

  return (
    <div className="sidebar-footer" role="contentinfo" aria-label="Account status">
      <div className="avatar" aria-hidden="true">
        {initials}
      </div>
      <div className="sidebar-footer-info">
        <strong className="sidebar-footer-name" title={displayName}>
          {displayName}
        </strong>
        <small className="sidebar-footer-role">
          {roleSubtitle}
        </small>
      </div>
      {me ? (
        <button
          type="button"
          className="sidebar-logout-btn"
          aria-label="Sign out"
          title="Sign out of FacePay"
          onClick={onLogout}
        >
          <LogOut size={16} />
        </button>
      ) : (
        <Link
          href="/login"
          className="sidebar-login-link"
          aria-label="Sign in"
          title="Sign into FacePay"
        >
          <LogIn size={16} />
        </Link>
      )}
    </div>
  );
}

// Named alias matching requested architecture
export { SidebarFooter as SidebarProfile };

