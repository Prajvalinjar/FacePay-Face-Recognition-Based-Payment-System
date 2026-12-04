"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CreditCard,
  History,
  Lock,
  ScanFace,
  ShieldCheck,
  Store,
  UserCheck,
  Wallet,
} from "lucide-react";
import { Reveal } from "./motion-primitives";

interface FeatureCardSpec {
  title: string;
  eyebrow: string;
  description: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  href: string;
  accent: "purple" | "emerald" | "navy";
  wide?: boolean;
}

const FEATURES: FeatureCardSpec[] = [
  {
    title: "Facial Identity Verification",
    eyebrow: "Biometric Recognition",
    description:
      "Detects single faces from standard browser cameras, runs passive presentation checks, and matches embeddings against encrypted customer templates.",
    icon: ScanFace,
    href: "#identification",
    accent: "purple",
    wide: true,
  },
  {
    title: "Contactless Checkout",
    eyebrow: "Store POS Flow",
    description:
      "Merchants initiate payment requests and verify the customer right at the counter without physical cards, PIN pads, or QR scanning.",
    icon: CreditCard,
    href: "#demo-checkout",
    accent: "emerald",
    wide: true,
  },
  {
    title: "Digital Wallet",
    eyebrow: "Customer Funds",
    description:
      "Manage simulated wallet balances, top ups via test gateways, peer-to-peer transfers, and daily spending limits.",
    icon: Wallet,
    href: "/register?role=user",
    accent: "purple",
  },
  {
    title: "Merchant POS Experience",
    eyebrow: "Retail Counter",
    description:
      "Register browser-camera POS terminals, dispatch payment requests, play soundbox alerts, and print isolated thermal or A4 receipts.",
    icon: Store,
    href: "/register?role=store",
    accent: "emerald",
  },
  {
    title: "Customer Portal",
    eyebrow: "Self-Service Workspace",
    description:
      "Dedicated overview, Digital Biometric ID credential inspection, guided enrollment, and balance controls.",
    icon: UserCheck,
    href: "/login",
    accent: "navy",
  },
  {
    title: "Payment Activity & Receipts",
    eyebrow: "Ledger & Search",
    description:
      "Separate accounting ledger statement and searchable Transaction History feed with CSV export and official receipt printing.",
    icon: History,
    href: "#showcase",
    accent: "emerald",
  },
  {
    title: "Encrypted Biometric Templates",
    eyebrow: "AES-256-GCM",
    description:
      "Mathematical facial vectors are encrypted at rest with zero raw camera image retention and user-triggered deletion.",
    icon: Lock,
    href: "#security",
    accent: "purple",
  },
  {
    title: "Role-Based Access",
    eyebrow: "Platform Governance",
    description:
      "Separate scoped portals and server-enforced authorization for Customers, Store Owners, Enrollment Agents, and Administrators.",
    icon: ShieldCheck,
    href: "#security",
    accent: "navy",
  },
];

export function FeaturesSection() {
  return (
    <section id="features" className="py-20 sm:py-24 bg-[#F8FAFC] border-b border-[#E2E8F0]">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-[740px] mb-14">
            <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#5B21B6] bg-white border border-[#DDD6FE] px-3.5 py-1 rounded-full mb-3.5">
              Capabilities
            </span>
            <h2 className="text-[30px] sm:text-[38px] font-extrabold text-[#0F172A] tracking-[-0.025em] leading-[1.15] mb-3.5">
              Built End-to-End Around Real FacePay Workflows
            </h2>
            <p className="text-[15.5px] sm:text-[17px] text-[#475569] leading-[1.65]">
              Every capability listed reflects active modules inside the FacePay application—from encrypted enrollment and POS recognition to simulated double-entry accounting.
            </p>
          </div>
        </Reveal>

        {/* Varied Bento Grid: 2 Featured Wide Cards + 6 Focused Capability Cards */}
        <div className="grid grid-cols-1 md:grid-cols-6 gap-5">
          {FEATURES.map((feat, idx) => {
            const Icon = feat.icon;
            const spanClass = feat.wide ? "md:col-span-3" : "md:col-span-2";
            const badgeStyle =
              feat.accent === "purple"
                ? "bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]"
                : feat.accent === "emerald"
                  ? "bg-[#F0FAF8] text-[#0F766E] border-[#B7E4DC]"
                  : "bg-[#F1F5F9] text-[#0F172A] border-[#CBD5E1]";
            const iconBoxStyle =
              feat.accent === "purple"
                ? "bg-[#6D28D9] text-white"
                : feat.accent === "emerald"
                  ? "bg-[#0F766E] text-white"
                  : "bg-[#0F172A] text-white";

            const isAnchor = feat.href.startsWith("#");
            const inner = (
              <div className="h-full rounded-2xl bg-white border border-[#E2E8F0] p-6 hover:border-[#6D28D9]/55 hover:shadow-[0_10px_28px_rgba(15,23,42,0.06)] hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between gap-5">
                <div>
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${iconBoxStyle}`}>
                      <Icon size={19} />
                    </div>
                    <span className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${badgeStyle}`}>
                      {feat.eyebrow}
                    </span>
                  </div>
                  <h3 className="text-[17.5px] font-bold text-[#0F172A] mb-2">
                    {feat.title}
                  </h3>
                  <p className="text-[13.5px] text-[#475569] leading-relaxed">
                    {feat.description}
                  </p>
                </div>

                <div className="pt-3 border-t border-[#F1F5F9] flex items-center justify-between text-[13px] font-semibold text-[#5B21B6]">
                  <span>{isAnchor ? "Inspect section" : "Open FacePay flow"}</span>
                  <ArrowUpRight size={15} />
                </div>
              </div>
            );

            return (
              <Reveal key={feat.title} delay={Math.min(idx * 0.04, 0.24)} className={spanClass}>
                {isAnchor ? (
                  <a href={feat.href} className="block h-full">
                    {inner}
                  </a>
                ) : (
                  <Link href={feat.href} className="block h-full">
                    {inner}
                  </Link>
                )}
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
