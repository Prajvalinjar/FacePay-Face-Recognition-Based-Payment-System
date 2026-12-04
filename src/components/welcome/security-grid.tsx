"use client";

import React from "react";
import {
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Shield,
  ShieldCheck,
} from "lucide-react";
import { Reveal } from "./motion-primitives";

interface SecurityPillar {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  tag: string;
  description: string;
}

const SECURITY_PILLARS: SecurityPillar[] = [
  {
    icon: Lock,
    title: "Biometric Template Encryption",
    tag: "AES-256-GCM",
    description:
      "512-dimensional vector embeddings are encrypted at rest with AES-256-GCM and a 96-bit nonce. Raw camera captures are processed in memory and not retained.",
  },
  {
    icon: Eye,
    title: "Face Verification & Fail-Closed Matching",
    tag: "SCRFD + ArcFace",
    description:
      "Probe vectors extracted during checkout are compared against active enrolled templates. Unmatched or ambiguous scans fail closed without debiting funds.",
  },
  {
    icon: ShieldCheck,
    title: "Presentation Attack Detection",
    tag: "Browser RGB PAD",
    description:
      "MiniFASNet passive optical liveness helps screen out static images on standard browser RGB webcams. Because standard webcams lack hardware depth or IR sensors, software liveness works alongside payment confirmation rather than claiming absolute spoof immunity.",
  },
  {
    icon: KeyRound,
    title: "Authentication & Access Controls",
    tag: "RBAC + OTP",
    description:
      "HttpOnly cookie-backed sessions, salted password hashing, email OTP verification, rate limiting, and server-side role enforcement isolate Customer, Store, Admin, and Agent portals.",
  },
  {
    icon: FileSpreadsheet,
    title: "Payment Auditability",
    tag: "Double-Entry Ledger",
    description:
      "Simulated wallet debits and store credits commit with double-entry parity, per-transaction caps, daily customer spend limits, and timestamped audit records.",
  },
  {
    icon: Shield,
    title: "Data Handling & Consent Separation",
    tag: "User Controls",
    description:
      "Biometric consent and contact verification are tracked independently from template approval, and customers can permanently delete their stored biometric credential anytime.",
  },
];

export function SecurityGrid() {
  return (
    <section
      id="security"
      className="py-20 sm:py-24 bg-[#0B1120] text-white relative overflow-hidden border-b border-[#1E293B]"
    >
      {/* Subtle architectural lattice grid background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.16]"
        style={{
          backgroundImage:
            "radial-gradient(rgba(167,139,250,0.45) 1px, transparent 1px)",
          backgroundSize: "28px 28px",
        }}
      />

      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <Reveal>
          <div className="max-w-[760px] mb-14">
            <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#34D399] bg-[#10B981]/12 border border-[#10B981]/30 px-3.5 py-1 rounded-full mb-3.5">
              Security &amp; Privacy
            </span>
            <h2 className="text-[30px] sm:text-[38px] font-extrabold text-white tracking-[-0.025em] leading-[1.15] mb-3.5">
              Honest Safeguards Built Into the Application Stack
            </h2>
            <p className="text-[15.5px] sm:text-[17px] text-[#CBD5E1] leading-[1.65]">
              FacePay operates as an educational payment simulator using standard browser RGB cameras. Every safeguard below reflects controls implemented in the FastAPI backend and frontend portals.
            </p>
          </div>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Architecture Summary */}
          <Reveal className="lg:col-span-5">
            <div className="rounded-2xl bg-[#111827] border border-[#1F2937] p-6 sm:p-8 grid gap-6">
              <div>
                <div className="w-11 h-11 rounded-xl bg-[#7C3AED]/20 border border-[#7C3AED]/40 text-[#A78BFA] flex items-center justify-center mb-5">
                  <Shield size={22} />
                </div>
                <h3 className="text-[21px] font-bold text-white mb-2.5">
                  Transparent Prototype Scope
                </h3>
                <p className="text-[14px] text-[#CBD5E1] leading-relaxed">
                  Unlike production bank networks requiring dedicated infrared/ToF hardware, FacePay explores contactless checkout UX and server-enforced accounting using standard webcams and a simulated wallet ledger.
                </p>
              </div>

              <div className="space-y-3.5 pt-5 border-t border-[#1F2937] text-[13.5px] text-[#E2E8F0]">
                <div className="flex items-start gap-3">
                  <CheckCircle2 size={16} className="text-[#34D399] shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-white">No Hardware IR/Depth Claims:</strong> Operates solely on standard 2D RGB webcam streams with software-side liveness checks.
                  </span>
                </div>
                <div className="flex items-start gap-3">
                  <CheckCircle2 size={16} className="text-[#34D399] shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-white">Explicit Customer Confirmation:</strong> Matched checkout sessions pause for authorization rather than silently debiting balances.
                  </span>
                </div>
                <div className="flex items-start gap-3">
                  <CheckCircle2 size={16} className="text-[#34D399] shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-white">Simulated Funds Only:</strong> Wallet balances, top-ups, and store settlements run on internal ledger tables with zero live card rails.
                  </span>
                </div>
              </div>
            </div>
          </Reveal>

          {/* Right 6 Security Pillars */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {SECURITY_PILLARS.map((pillar, idx) => {
              const Icon = pillar.icon;
              return (
                <Reveal key={pillar.title} delay={Math.min(idx * 0.04, 0.2)}>
                  <div className="h-full rounded-2xl bg-[#111827] border border-[#1F2937] hover:border-[#7C3AED]/55 p-5 transition-colors flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3.5">
                        <div className="w-9 h-9 rounded-lg bg-white/8 text-[#34D399] flex items-center justify-center">
                          <Icon size={18} />
                        </div>
                        <span className="text-[10.5px] font-mono font-bold text-[#A78BFA] bg-[#7C3AED]/15 border border-[#7C3AED]/30 px-2.5 py-0.5 rounded-full">
                          {pillar.tag}
                        </span>
                      </div>
                      <h4 className="text-[15.5px] font-bold text-white mb-1.5">
                        {pillar.title}
                      </h4>
                      <p className="text-[13px] text-[#CBD5E1] leading-relaxed">
                        {pillar.description}
                      </p>
                    </div>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
