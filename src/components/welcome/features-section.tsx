"use client";

import React from "react";
import Link from "next/link";
import {
  ScanFace,
  ShieldCheck,
  Lock,
  FileSpreadsheet,
  CreditCard,
  Wallet,
  Store,
  History,
  ArrowRight,
} from "lucide-react";

interface FeatureItem {
  title: string;
  description: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  href?: string;
  isExternalRoute?: boolean;
}

const FEATURES: FeatureItem[] = [
  {
    title: "Face Recognition",
    description:
      "High-speed 1:N Euclidean cosine similarity matching against enrolled customer templates at POS terminals.",
    icon: ScanFace,
    href: "#identification",
  },
  {
    title: "Live Liveness Detection",
    description:
      "Real-time optical frequency and specular highlight analysis rejecting printed photos, masks, and video replays.",
    icon: ShieldCheck,
    href: "#security",
  },
  {
    title: "Secure Biometric Identity",
    description:
      "Irreversible 512-dimensional ArcFace unit vectors stored with AES-256 encryption. Raw face images are never kept.",
    icon: Lock,
    href: "#face-enrollment",
  },
  {
    title: "Double-Entry Ledger",
    description:
      "Strict ACID financial accounting guaranteeing debit-and-credit parity with zero discrepancy across accounts.",
    icon: FileSpreadsheet,
    href: "#security",
  },
  {
    title: "Contactless Payments",
    description:
      "100% hands-free point-of-sale checkout without requiring physical cards, plastic keyfobs, PIN pads, or phones.",
    icon: CreditCard,
    href: "#how-it-works",
  },
  {
    title: "Customer Wallet",
    description:
      "Real-time wallet balance management, fund transfers, and biometric payment authorization settings.",
    icon: Wallet,
    href: "/user/dashboard",
    isExternalRoute: true,
  },
  {
    title: "Merchant Dashboard",
    description:
      "Dedicated terminal configuration, live customer identification, instant settlement chimes, and transaction monitoring.",
    icon: Store,
    href: "/store/payments",
    isExternalRoute: true,
  },
  {
    title: "Transaction History",
    description:
      "Comprehensive timestamped financial ledger audit logs with downloadable receipts for every confirmed transaction.",
    icon: History,
    href: "/user/dashboard",
    isExternalRoute: true,
  },
];

export function FeaturesSection() {
  function handleAnchorClick(e: React.MouseEvent<HTMLAnchorElement>, href: string) {
    if (href.startsWith("#")) {
      e.preventDefault();
      const target = document.querySelector(href);
      if (target) {
        target.scrollIntoView({ behavior: "smooth" });
      }
    }
  }

  return (
    <section id="features" className="py-24 bg-[#F8FAFC] relative overflow-hidden border-b border-[#E2E8F0]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-[760px] mx-auto mb-16">
          <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#0F766E] bg-[#E6F7F5] border border-[#0D9488]/30 px-4 py-1.5 rounded-full mb-4">
            Platform Capabilities
          </span>
          <h2 className="text-[32px] sm:text-[40px] font-extrabold text-[#111827] tracking-tight leading-tight mb-4">
            Everything You Need for Smarter Payments
          </h2>
          <p className="text-[16px] sm:text-[18px] text-[#64748B] leading-relaxed">
            From browser-based facial enrollment to instant point-of-sale settlement, FacePay delivers a complete biometric financial ecosystem.
          </p>
        </div>

        {/* 8 Feature Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {FEATURES.map((feature, idx) => {
            const Icon = feature.icon;
            const CardContent = (
              <div className="h-full flex flex-col justify-between">
                <div>
                  <div className="w-12 h-12 rounded-xl bg-[#E6F7F5] text-[#0D9488] border border-[#0D9488]/20 flex items-center justify-center mb-5 shadow-sm group-hover:scale-105 transition-transform duration-200">
                    <Icon size={22} />
                  </div>
                  <h3 className="text-[17px] font-bold text-[#111827] mb-2 leading-snug group-hover:text-[#0D9488] transition-colors">
                    {feature.title}
                  </h3>
                  <p className="text-[13px] text-[#64748B] leading-relaxed">
                    {feature.description}
                  </p>
                </div>

                {feature.href && (
                  <div className="pt-4 mt-4 border-t border-[#E2E8F0] flex items-center gap-1.5 text-[12px] font-bold text-[#0D9488] group-hover:text-[#0F766E] transition-colors">
                    <span>{feature.isExternalRoute ? "Open portal" : "Learn more"}</span>
                    <ArrowRight size={13} className="transition-transform group-hover:translate-x-1" />
                  </div>
                )}
              </div>
            );

            if (feature.href) {
              if (feature.isExternalRoute) {
                return (
                  <Link
                    key={idx}
                    href={feature.href}
                    className="bg-white rounded-2xl p-6 border border-[#E2E8F0] shadow-sm hover:shadow-md hover:border-[#0D9488]/40 hover:-translate-y-1 transition-all duration-200 group flex flex-col justify-between"
                  >
                    {CardContent}
                  </Link>
                );
              }
              return (
                <a
                  key={idx}
                  href={feature.href}
                  onClick={(e) => handleAnchorClick(e, feature.href!)}
                  className="bg-white rounded-2xl p-6 border border-[#E2E8F0] shadow-sm hover:shadow-md hover:border-[#0D9488]/40 hover:-translate-y-1 transition-all duration-200 group flex flex-col justify-between"
                >
                  {CardContent}
                </a>
              );
            }

            return (
              <div
                key={idx}
                className="bg-white rounded-2xl p-6 border border-[#E2E8F0] shadow-sm flex flex-col justify-between"
              >
                {CardContent}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
