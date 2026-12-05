"use client";
import React from "react";
import { Shell } from "../shell";
import type { Person } from "@/types";

export interface StoreOwnerLayoutProps {
  section?: string;
  me: Person | null;
  mock: boolean;
  children: React.ReactNode;
}

/**
 * Store Owner / Merchant Portal Layout
 * Supplies merchant branding, active POS terminal status, merchant navigation, soundbox, and profile.
 */
export function StoreOwnerLayout({
  section,
  me,
  mock,
  children,
}: StoreOwnerLayoutProps) {
  return (
    <Shell role="store" section={section} me={me} mock={mock}>
      {children}
    </Shell>
  );
}
