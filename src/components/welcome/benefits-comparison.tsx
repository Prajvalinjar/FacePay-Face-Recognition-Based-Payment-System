"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  UserCheck,
  Store,
  Zap,
  ShieldCheck,
  Lock,
  Receipt,
  Clock,
  ArrowRight,
  Check,
  X,
  AlertTriangle,
} from "lucide-react";

export function BenefitsComparison() {
  const [activeTab, setActiveTab] = useState<"customers" | "merchants">("customers");

  const customerBenefits = [
    {
      icon: Zap,
      title: "100% Touchless Experience",
      description: "Pay with a single look. No need to carry physical wallets, cards, or phones.",
    },
    {
      icon: Clock,
      title: "Sub-150ms Rapid Checkout",
      description: "Instant facial vector extraction and matching ensures zero delays at the register.",
    },
    {
      icon: ShieldCheck,
      title: "Eliminate Stolen Credential Risk",
      description: "No physical card numbers to skim, no passwords to steal, and no PINs to forget.",
    },
    {
      icon: Lock,
      title: "Privacy & Template Protection",
      description: "Your face is never stored as an image—only as an irreversible AES-256 encrypted vector.",
    },
  ];

  const merchantBenefits = [
    {
      icon: Zap,
      title: "Faster Checkout Queues",
      description: "Reduce point-of-sale queue times by replacing slow card insertions with a glance.",
    },
    {
      icon: ShieldCheck,
      title: "Advanced Fraud Defense",
      description: "Liveness verification prevents presentation attacks with printed photos or tablet screens.",
    },
    {
      icon: Store,
      title: "Turnkey POS Station",
      description: "Use any standard web camera terminal without expensive proprietary biometric hardware.",
    },
    {
      icon: Receipt,
      title: "Atomic Ledger Accounting",
      description: "Double-entry settlement guarantees instant fund reconciliation with auditable logs.",
    },
  ];

  return (
    <section id="benefits" className="py-24 bg-white relative overflow-hidden border-b border-[#B7E4DC]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-[760px] mx-auto mb-16">
          <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#0F766E] bg-[#E6F7F4] border border-[#B7E4DC] px-4 py-1.5 rounded-full mb-4">
            Value Proposition
          </span>
          <h2 className="text-[32px] sm:text-[40px] font-extrabold text-[#111827] tracking-tight leading-tight mb-4">
            Benefits for Customers and Merchants
          </h2>
          <p className="text-[16px] sm:text-[18px] text-[#526579] leading-relaxed">
            Purpose-built advantages designed to make payments faster, safer, and completely frictionless.
          </p>

          {/* Interactive Tab Switcher */}
          <div className="inline-flex p-1.5 rounded-2xl bg-[#F0FAF8] border border-[#B7E4DC] mt-8">
            <button
              type="button"
              onClick={() => setActiveTab("customers")}
              className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-[14px] font-bold transition-all ${
                activeTab === "customers"
                  ? "bg-white text-[#111827] shadow-sm border border-[#B7E4DC]"
                  : "text-[#526579] hover:text-[#111827]"
              }`}
            >
              <UserCheck size={18} className={activeTab === "customers" ? "text-[#0D9488]" : ""} />
              <span>For Customers</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("merchants")}
              className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-[14px] font-bold transition-all ${
                activeTab === "merchants"
                  ? "bg-white text-[#111827] shadow-sm border border-[#B7E4DC]"
                  : "text-[#526579] hover:text-[#111827]"
              }`}
            >
              <Store size={18} className={activeTab === "merchants" ? "text-[#0D9488]" : ""} />
              <span>For Merchants</span>
            </button>
          </div>
        </div>

        {/* Benefits Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-16">
          {(activeTab === "customers" ? customerBenefits : merchantBenefits).map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={idx}
                className="bg-[#F0FAF8] rounded-2xl p-7 border border-[#B7E4DC] shadow-sm hover:shadow-md hover:border-[#0D9488] hover:bg-white hover:-translate-y-1 transition-all duration-200 flex flex-col justify-between"
              >
                <div>
                  <div className="w-12 h-12 rounded-xl bg-[#E6F7F4] text-[#0D9488] border border-[#B7E4DC] flex items-center justify-center mb-5 shadow-sm">
                    <Icon size={24} />
                  </div>
                  <h3 className="text-[18px] font-bold text-[#111827] mb-2.5 leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-[14px] text-[#526579] leading-relaxed">
                    {item.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Direct CTA Bar */}
        <div className="rounded-2xl bg-[#F0FAF8] border border-[#B7E4DC] p-6 sm:p-8 flex flex-col sm:flex-row items-center justify-between gap-6 mb-16">
          <div>
            <h4 className="text-[18px] font-bold text-[#111827] mb-1">
              {activeTab === "customers"
                ? "Ready to pay with a glance?"
                : "Equip your checkout terminals with FacePay"}
            </h4>
            <p className="text-[14px] text-[#526579]">
              {activeTab === "customers"
                ? "Complete guided 30-second webcam enrollment and set up your wallet."
                : "Register your retail business and start processing contactless biometric payments."}
            </p>
          </div>
          <Link
            href={activeTab === "customers" ? "/register?role=user" : "/register?role=store"}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-bold text-[14px] text-white bg-[#0D9488] hover:bg-[#0F766E] shadow-sm shrink-0 transition-all"
          >
            <span>{activeTab === "customers" ? "Enroll Face as a User" : "Register Store POS"}</span>
            <ArrowRight size={16} />
          </Link>
        </div>

        {/* Comparison Matrix Table */}
        <div className="rounded-2xl border border-[#B7E4DC] overflow-hidden shadow-sm bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[14px]">
              <thead>
                <tr className="border-b border-[#B7E4DC] bg-[#F0FAF8]">
                  <th className="py-4 px-6 font-bold text-[#111827]">Capability</th>
                  <th className="py-4 px-6 font-bold text-[#526579]">Traditional PINs / Cards</th>
                  <th className="py-4 px-6 font-bold text-[#526579]">Fingerprint Scanners</th>
                  <th className="py-4 px-6 font-extrabold text-[#0F766E] bg-[#E6F7F4]">
                    FacePay Biometric System
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#B7E4DC]/60">
                <tr className="hover:bg-[#F0FAF8]/60 transition-colors">
                  <td className="py-4 px-6 font-bold text-[#111827]">Touchless Experience</td>
                  <td className="py-4 px-6 text-[#526579]">
                    <span className="flex items-center gap-1.5"><X size={15} className="text-[#DC2626] shrink-0" /> Requires physical contact</span>
                  </td>
                  <td className="py-4 px-6 text-[#526579]">
                    <span className="flex items-center gap-1.5"><X size={15} className="text-[#DC2626] shrink-0" /> Sensor glass touching</span>
                  </td>
                  <td className="py-4 px-6 font-semibold text-[#0F766E] bg-[#E6F7F4]/40">
                    <span className="flex items-center gap-1.5"><Check size={16} className="text-[#0D9488] shrink-0" /> 100% Hands-Free Camera</span>
                  </td>
                </tr>

                <tr className="hover:bg-[#F0FAF8]/60 transition-colors">
                  <td className="py-4 px-6 font-bold text-[#111827]">Spoof Resistance</td>
                  <td className="py-4 px-6 text-[#526579]">
                    <span className="flex items-center gap-1.5"><X size={15} className="text-[#DC2626] shrink-0" /> Susceptible to cloning/skimming</span>
                  </td>
                  <td className="py-4 px-6 text-[#526579]">
                    <span className="flex items-center gap-1.5"><AlertTriangle size={15} className="text-[#D97706] shrink-0" /> Latent print residue</span>
                  </td>
                  <td className="py-4 px-6 font-semibold text-[#0F766E] bg-[#E6F7F4]/40">
                    <span className="flex items-center gap-1.5"><Check size={16} className="text-[#0D9488] shrink-0" /> Optical frequency liveness check</span>
                  </td>
                </tr>

                <tr className="hover:bg-[#F0FAF8]/60 transition-colors">
                  <td className="py-4 px-6 font-bold text-[#111827]">Environmental Tolerance</td>
                  <td className="py-4 px-6 text-[#526579]">Damaged magnetic strip / chip</td>
                  <td className="py-4 px-6 text-[#526579]">
                    <span className="flex items-center gap-1.5"><X size={15} className="text-[#DC2626] shrink-0" /> Fails with moisture/calluses</span>
                  </td>
                  <td className="py-4 px-6 font-semibold text-[#0F766E] bg-[#E6F7F4]/40">
                    <span className="flex items-center gap-1.5"><Check size={16} className="text-[#0D9488] shrink-0" /> 5-point affine landmark alignment</span>
                  </td>
                </tr>

                <tr className="hover:bg-[#F0FAF8]/60 transition-colors">
                  <td className="py-4 px-6 font-bold text-[#111827]">Authentication Speed</td>
                  <td className="py-4 px-6 text-[#526579]">10 – 20s manual PIN insertion</td>
                  <td className="py-4 px-6 text-[#526579]">1 – 3s optical sensor scan</td>
                  <td className="py-4 px-6 font-bold text-[#0D9488] bg-[#E6F7F4]/40">
                    <span className="flex items-center gap-1.5"><Zap size={16} className="text-[#0D9488] shrink-0" /> Sub-150 milliseconds</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
