"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Lock, Receipt, ShieldCheck, Store, UserCheck, X, Zap } from "lucide-react";
import { Reveal } from "./motion-primitives";

export function BenefitsComparison() {
  const [activeTab, setActiveTab] = useState<"customers" | "merchants">("customers");

  const customerBenefits = [
    {
      icon: Zap,
      title: "Card-Free Terminal Flow",
      description: "Initiate contactless simulated payments without swiping physical cards or scanning static QR posters.",
    },
    {
      icon: ShieldCheck,
      title: "Explicit Authorization Control",
      description: "Recognized customer sessions require confirmation before updating the simulated wallet balance.",
    },
    {
      icon: Lock,
      title: "Encrypted Template Vault",
      description: "Biometric embeddings are stored using AES-256-GCM rather than keeping raw camera images on disk.",
    },
    {
      icon: Receipt,
      title: "Wallet & Activity Clarity",
      description: "Inspect double-entry ledger rows in Wallet & Ledger and browse merchant payments in Transaction History.",
    },
  ];

  const merchantBenefits = [
    {
      icon: Store,
      title: "Standard Webcam POS Terminals",
      description: "Register counter devices cleanly and accept scans directly from standard laptop or phone browser cameras.",
    },
    {
      icon: ShieldCheck,
      title: "Passive Liveness & Match Checks",
      description: "Screens webcam frames with server-side quality, passive PAD, and similarity validation before settlement.",
    },
    {
      icon: Zap,
      title: "Audio & Receipt Support",
      description: "Optional payment audio announcements paired with dedicated A4 and 80mm thermal receipt printing.",
    },
    {
      icon: Receipt,
      title: "Store Reporting & Refunds",
      description: "Dedicated Store Overview, analytics summaries, CSV exports, and refund processing tools.",
    },
  ];

  const activeItems = activeTab === "customers" ? customerBenefits : merchantBenefits;

  return (
    <section id="benefits" className="py-20 sm:py-24 bg-[#F8FAFC] border-b border-[#E2E8F0]">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="text-center max-w-[740px] mx-auto mb-12">
            <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#6D28D9] bg-[#F5F3FF] border border-[#DDD6FE] px-3.5 py-1 rounded-full mb-3.5">
              Benefits
            </span>
            <h2 className="text-[30px] sm:text-[38px] font-extrabold text-[#0F172A] tracking-tight leading-tight mb-3.5">
              Practical Value for Customers &amp; Store Owners
            </h2>
            <p className="text-[15.5px] sm:text-[17px] text-[#475569] leading-relaxed">
              Designed cleanly around everyday retail workflows without proprietary biometric hardware dependencies.
            </p>

            <div className="inline-flex p-1.5 rounded-2xl bg-white border border-[#CBD5E1] shadow-xs mt-7">
              <button
                type="button"
                onClick={() => setActiveTab("customers")}
                className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13.5px] font-semibold transition-colors ${
                  activeTab === "customers"
                    ? "bg-[#6D28D9] text-white"
                    : "text-[#334155] hover:text-[#0F172A] hover:bg-[#F8FAFC]"
                }`}
              >
                <UserCheck size={15} />
                <span>For Customers</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("merchants")}
                className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13.5px] font-semibold transition-colors ${
                  activeTab === "merchants"
                    ? "bg-[#0F766E] text-white"
                    : "text-[#334155] hover:text-[#0F172A] hover:bg-[#F8FAFC]"
                }`}
              >
                <Store size={15} />
                <span>For Store Owners</span>
              </button>
            </div>
          </div>
        </Reveal>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-12">
          {activeItems.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl bg-white border border-[#E2E8F0] p-6 shadow-xs flex flex-col gap-3"
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                    activeTab === "customers"
                      ? "bg-[#F5F3FF] text-[#7C3AED]"
                      : "bg-[#F0FAF8] text-[#0D9488]"
                  }`}
                >
                  <Icon size={19} />
                </div>
                <h3 className="text-[16.5px] font-bold text-[#0F172A]">{item.title}</h3>
                <p className="text-[13.5px] text-[#475569] leading-relaxed">{item.description}</p>
              </div>
            );
          })}
        </div>

        {/* Concise Architecture Comparison Table */}
        <div className="rounded-2xl bg-white border border-[#E2E8F0] overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[14px]">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569] text-[12px] uppercase tracking-wider">
                  <th className="py-3.5 px-5 font-bold">Checkout Dimension</th>
                  <th className="py-3.5 px-5 font-bold text-[#6D28D9]">FacePay Simulator</th>
                  <th className="py-3.5 px-5 font-bold">Traditional Card / PIN</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                <tr>
                  <td className="py-3.5 px-5 font-semibold text-[#0F172A]">Hardware Required</td>
                  <td className="py-3.5 px-5 text-[#0F766E] font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <Check size={15} /> Standard browser camera
                    </span>
                  </td>
                  <td className="py-3.5 px-5 text-[#64748B]">Dedicated card reader &amp; PIN pad</td>
                </tr>
                <tr>
                  <td className="py-3.5 px-5 font-semibold text-[#0F172A]">Credential Handling</td>
                  <td className="py-3.5 px-5 text-[#0F766E] font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <Check size={15} /> AES-256-GCM vector embeddings
                    </span>
                  </td>
                  <td className="py-3.5 px-5 text-[#64748B]">Physical card numbers / PIN entry</td>
                </tr>
                <tr>
                  <td className="py-3.5 px-5 font-semibold text-[#0F172A]">Physical Card Carrying</td>
                  <td className="py-3.5 px-5 text-[#0F766E] font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <X size={15} /> Not required at terminal
                    </span>
                  </td>
                  <td className="py-3.5 px-5 text-[#64748B]">Required per transaction</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-8 text-center">
          <Link
            href={activeTab === "customers" ? "/register?role=user" : "/register?role=store"}
            className={`inline-flex items-center gap-2 px-6 py-3 rounded-xl font-semibold text-[14px] text-white shadow-sm transition-colors ${
              activeTab === "customers"
                ? "bg-[#6D28D9] hover:bg-[#5B21B6]"
                : "bg-[#0F766E] hover:bg-[#115E59]"
            }`}
          >
            <span>
              {activeTab === "customers" ? "Create Customer Account" : "Register a Store"}
            </span>
            <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    </section>
  );
}
