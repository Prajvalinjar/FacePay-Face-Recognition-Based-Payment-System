"use client";
import * as nextLinkModule from "next/link";
import Link from "next/link";
import type { NavGroup, NavItem } from "../navigation";
import type { Person, Role } from "@/types";

const useOptionalLinkStatus: () => { pending: boolean } =
  "useLinkStatus" in nextLinkModule &&
  typeof nextLinkModule.useLinkStatus === "function"
    ? (nextLinkModule.useLinkStatus as () => { pending: boolean })
    : () => ({ pending: false });

function SidebarNavPendingIndicator() {
  const { pending } = useOptionalLinkStatus();
  return (
    <span
      aria-hidden="true"
      data-nav-pending={pending ? "true" : "false"}
      className={`sidebar-nav-pending-dot ${pending ? "is-pending" : ""}`}
    />
  );
}

export function SidebarNavigationItem({
  role,
  item,
  isCurrent,
  me,
  onNavigate,
}: {
  role: Role;
  item: NavItem;
  isCurrent: boolean;
  me: Person | null;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const href = !me && item.slug === "dashboard" ? "/" : `/${role}/${item.slug}`;

  return (
    <Link
      href={href}
      aria-current={isCurrent ? "page" : undefined}
      className={`sidebar-nav-item ${isCurrent ? "active" : ""}`}
      onClick={onNavigate}
    >
      <Icon size={17} className="sidebar-nav-icon" />
      <span className="sidebar-nav-label">{item.label}</span>
      <SidebarNavPendingIndicator />
      {item.badge && (
        <span
          className={
            "nav-badge " +
            (item.badge === "POS"
              ? "nav-badge-pos"
              : item.badge === "SCAN"
                ? "nav-badge-scan"
                : item.badge === "REVIEW"
                  ? "nav-badge-review"
                  : "nav-badge-radar")
          }
        >
          {item.badge}
        </span>
      )}
    </Link>
  );
}

export function SidebarNavigation({
  role,
  groups,
  currentSection,
  me,
  onNavigate,
}: {
  role: Role;
  groups: NavGroup[];
  currentSection: string;
  me: Person | null;
  onNavigate?: () => void;
}) {
  return (
    <nav className="sidebar-navigation" aria-label="Workspace navigation">
      {groups.map((group) => (
        <div className="nav-group" key={group.title}>
          <h2 className="nav-group-title">{group.title}</h2>
          <div className="nav-group-items">
            {group.items.map((item) => (
              <SidebarNavigationItem
                key={item.slug}
                role={role}
                item={item}
                isCurrent={currentSection === item.slug}
                me={me}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}
