"use client";
import React from "react";
import { Failure } from "@/components/ui/common";

export interface MainContentProps {
  error?: string;
  children: React.ReactNode;
}

export function MainContent({ error, children }: MainContentProps) {
  return (
    <main id="main" className="main" tabIndex={-1}>
      {error && <Failure error={error} />}
      {children}
    </main>
  );
}
