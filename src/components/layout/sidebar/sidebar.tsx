"use client";
import { SidebarHeader } from "./sidebar-header";
import { SidebarContextCard } from "./sidebar-context-card";
import { SidebarNavigation } from "./sidebar-navigation";
import { SidebarFooter } from "./sidebar-footer";
import type { NavGroup } from "../navigation";
import type { Person, Role } from "@/types";

export interface SidebarProps {
  role: Role;
  section: string;
  groups: NavGroup[];
  me: Person | null;
  mock: boolean;
  sidebarWallet?: {
    isLoading: boolean;
    isError: boolean;
    data?: { balance_rupees: number };
  };
  sidebarBio?: {
    data?: { canonical_status?: string | null };
  };
  onClose: () => void;
  onLogout: () => void;
}

export function Sidebar({
  role,
  section,
  groups,
  me,
  mock,
  sidebarWallet,
  sidebarBio,
  onClose,
  onLogout,
}: SidebarProps) {
  return (
    <aside className="sidebar" id="workspace-navigation" aria-label="Sidebar Navigation">
      {/* 1. Portal Branding & Mobile Close */}
      <SidebarHeader role={role} me={me} onClose={onClose} />

      {/* 2. Portal Context Summary Card */}
      <SidebarContextCard
        role={role}
        me={me}
        mock={mock}
        sidebarWallet={sidebarWallet}
        sidebarBio={sidebarBio}
      />

      {/* 3. Flexible, Independently Scrollable Navigation */}
      <SidebarNavigation
        role={role}
        groups={groups}
        currentSection={section}
        me={me}
        onNavigate={onClose}
      />

      {/* 4. Fixed Profile & Sign Out Footer */}
      <SidebarFooter role={role} me={me} onLogout={onLogout} />
    </aside>
  );
}
