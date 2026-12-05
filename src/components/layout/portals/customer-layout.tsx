"use client";
import React from "react";
import { Shell } from "../shell";
import type { Person } from "@/types";

export interface CustomerLayoutProps {
  section?: string;
  me: Person | null;
  mock: boolean;
  children: React.ReactNode;
}

/**
 * Customer / User Portal Layout
 * Supplies customer branding, wallet and biometric ledger summary, customer navigation, and profile.
 */
export function CustomerLayout({
  section,
  me,
  mock,
  children,
}: CustomerLayoutProps) {
  return (
    <Shell role="user" section={section} me={me} mock={mock}>
      {children}
    </Shell>
  );
}
