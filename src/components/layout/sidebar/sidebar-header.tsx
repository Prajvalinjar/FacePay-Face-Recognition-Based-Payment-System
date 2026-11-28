"use client";
import { X } from "lucide-react";
import { SidebarBrand } from "./sidebar-brand";
import type { Person, Role } from "@/types";

export function SidebarHeader({
  role,
  me,
  onClose,
}: {
  role: Role;
  me: Person | null;
  onClose: () => void;
}) {
  return (
    <div className="sidebar-header">
      <SidebarBrand role={role} me={me} />
      <button
        type="button"
        className="mobile-close"
        aria-label="Close navigation"
        onClick={onClose}
      >
        <X size={18} />
      </button>
    </div>
  );
}
