"use client";
import Link from "next/link";
import { Brand } from "@/components/ui/common";
import type { Person, Role } from "@/types";

export function SidebarBrand({
  role,
  me,
}: {
  role: Role;
  me: Person | null;
}) {
  return (
    <Link
      href={me ? "/" + role + "/dashboard" : "/"}
      className="brand-link"
      aria-label="FacePay Home"
    >
      <Brand />
    </Link>
  );
}
