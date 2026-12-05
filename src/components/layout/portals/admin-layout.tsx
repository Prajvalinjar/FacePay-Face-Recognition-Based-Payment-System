"use client";
import React from "react";
import { Shell } from "../shell";
import type { Person } from "@/types";

export interface AdminLayoutProps {
  section?: string;
  me: Person | null;
  mock: boolean;
  children: React.ReactNode;
}

/**
 * Admin Panel Layout
 * Supplies admin-specific branding, navigation, profile data, and security audit hooks.
 */
export function AdminLayout({
  section,
  me,
  mock,
  children,
}: AdminLayoutProps) {
  return (
    <Shell role="admin" section={section} me={me} mock={mock}>
      {children}
    </Shell>
  );
}
