"use client";

import React from "react";
import { ScanFace, Cpu, ShieldCheck, Activity } from "lucide-react";

interface FeatureStripItem {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  description: string;
}

const STRIP_ITEMS: FeatureStripItem[] = [
  {
    icon: ScanFace,
    title: "Facial Biometric Authentication",
    description: "SCRFD face detection & facial landmark normalization from standard webcams.",
  },
  {
    icon: Cpu,
    title: "512-Dimensional Face Embeddings",
    description: "ArcFace normalized vector representations encrypted with AES-256-GCM at rest.",
  },
  {
    icon: ShieldCheck,
    title: "Passive Liveness Screening",
    description: "MiniFASNet passive optical liveness checks before biometric comparison.",
  },
  {
    icon: Activity,
    title: "Simulated Double-Entry Ledger",
    description: "Double-entry ACID accounting with timestamped audit entries and receipts.",
  },
];

export function HeroInfoStrip() {
  return (
    <section className="py-8 bg-white border-y border-[#E2E8F0] relative z-20">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8">
          {STRIP_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex items-start gap-4 p-4 rounded-xl transition-colors duration-200 hover:bg-[#F8FAFC]"
              >
                <div className="w-11 h-11 rounded-xl bg-[#F5F3FF] text-[#7C3AED] flex items-center justify-center shrink-0 border border-[#DDD6FE] shadow-xs">
                  <Icon size={20} />
                </div>
                <div className="flex flex-col">
                  <h3 className="text-[14px] sm:text-[15px] font-bold text-[#0F172A] leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-[12px] sm:text-[13px] text-[#475569] leading-relaxed mt-1">
                    {item.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
