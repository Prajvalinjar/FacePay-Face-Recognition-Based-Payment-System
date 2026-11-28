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
    description: "Lightweight YuNet edge face detection & affine landmark normalization.",
  },
  {
    icon: Cpu,
    title: "512-Dimensional Face Embeddings",
    description: "ArcFace hyperspherical unit vector representations for instant 1:N matching.",
  },
  {
    icon: ShieldCheck,
    title: "Liveness Verification",
    description: "Optical FFT frequency & presentation attack defense to prevent spoofing.",
  },
  {
    icon: Activity,
    title: "Secure Transaction Ledger",
    description: "Double-entry ACID financial accounting with permanent cryptographic audit logs.",
  },
];

export function HeroInfoStrip() {
  return (
    <section className="py-8 bg-[#FFFFFF] border-y border-[#E2E8F0] relative z-20">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8">
          {STRIP_ITEMS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={idx}
                className="flex items-start gap-4 p-4 rounded-xl transition-colors duration-200 hover:bg-[#F7FAFC]"
              >
                <div className="w-11 h-11 rounded-xl bg-[#E8F8F5] text-[#08B6A5] flex items-center justify-center shrink-0 border border-[#08B6A5]/25 shadow-sm">
                  <Icon size={20} />
                </div>
                <div className="flex flex-col">
                  <h3 className="text-[14px] sm:text-[15px] font-bold text-[#101828] leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-[12px] sm:text-[13px] text-[#64748B] leading-relaxed mt-1">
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
