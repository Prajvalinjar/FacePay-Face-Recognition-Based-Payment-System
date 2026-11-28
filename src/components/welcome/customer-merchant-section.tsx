"use client";

import React from "react";
import Link from "next/link";
import { UserCheck, Store, Check, ArrowRight, Wallet, ShieldCheck, Terminal, Receipt, RefreshCcw, Send } from "lucide-react";

export function CustomerMerchantSection() {
  const customerFeatures = [
    { label: "Create a verified biometric account", icon: UserCheck },
    { label: "Enroll your face with guided camera checks", icon: ShieldCheck },
    { label: "Inspect your 512-d biometric identity", icon: ShieldCheck },
    { label: "Manage your digital wallet balance", icon: Wallet },
    { label: "Send money with peer-to-peer transfers", icon: Send },
    { label: "View auditable transaction history", icon: Receipt },
  ];

  const storeFeatures = [
    { label: "Register your retail store business", icon: Store },
    { label: "Configure checkout payment terminals", icon: Terminal },
    { label: "Create and dispatch billing requests", icon: Receipt },
    { label: "Identify customers with 1:N recognition", icon: UserCheck },
    { label: "Receive instant audio settlement chimes", icon: Receipt },
    { label: "Manage double-entry balance settlements", icon: RefreshCcw },
  ];

  return (
    <section id="roles" className="py-24 bg-[#F0FAF8] relative overflow-hidden border-b border-[#B7E4DC]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-[740px] mx-auto mb-16">
          <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#0F766E] bg-[#E6F7F4] border border-[#B7E4DC] px-4 py-1.5 rounded-full mb-4">
            Unified Ecosystem
          </span>
          <h2 className="text-[32px] sm:text-[40px] font-extrabold text-[#111827] tracking-tight leading-tight mb-4">
            Built for Customers & Store Owners
          </h2>
          <p className="text-[16px] sm:text-[18px] text-[#526579] leading-relaxed">
            Whether you are paying for goods with a simple glance or managing high-volume retail point-of-sale checkout lines, FacePay provides dedicated portals.
          </p>
        </div>

        {/* 2 Balanced Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-[1100px] mx-auto">
          {/* Card 1: For Customers */}
          <div className="bg-white rounded-3xl p-8 sm:p-10 border border-[#B7E4DC] shadow-sm hover:shadow-md hover:border-[#0D9488] hover:-translate-y-1 transition-all duration-200 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-6">
                <div className="w-14 h-14 rounded-2xl bg-[#E6F7F4] text-[#0D9488] border border-[#B7E4DC] flex items-center justify-center shadow-sm">
                  <UserCheck size={28} />
                </div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E] bg-[#E6F7F4] border border-[#B7E4DC] px-3.5 py-1.5 rounded-full">
                  Customer Portal
                </span>
              </div>

              <h3 className="text-[24px] sm:text-[26px] font-extrabold text-[#111827] mb-3">
                For Customers
              </h3>
              <p className="text-[14px] sm:text-[15px] text-[#526579] leading-relaxed mb-6">
                Say goodbye to wallets, lost cards, and forgotten PINs. Pay seamlessly at any supported store with facial recognition.
              </p>

              <div className="space-y-3.5 pt-4 border-t border-[#B7E4DC] mb-8">
                {customerFeatures.map((feat, idx) => (
                  <div key={idx} className="flex items-center gap-3 text-[14px] font-medium text-[#111827]">
                    <div className="w-5 h-5 rounded-full bg-[#E6F7F4] text-[#0D9488] flex items-center justify-center shrink-0">
                      <Check size={13} className="stroke-[2.5]" />
                    </div>
                    <span>{feat.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <Link
              href="/register?role=user"
              className="inline-flex items-center justify-center gap-2 w-full py-4 rounded-xl font-bold text-[15px] text-white bg-[#0D9488] hover:bg-[#0F766E] shadow-sm active:scale-[0.98] transition-all"
            >
              <span>Get Started as a Customer</span>
              <ArrowRight size={16} />
            </Link>
          </div>

          {/* Card 2: For Store Owners */}
          <div className="bg-white rounded-3xl p-8 sm:p-10 border border-[#B7E4DC] shadow-sm hover:shadow-md hover:border-[#0D9488] hover:-translate-y-1 transition-all duration-200 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-6">
                <div className="w-14 h-14 rounded-2xl bg-[#E6F7F4] text-[#0D9488] border border-[#B7E4DC] flex items-center justify-center shadow-sm">
                  <Store size={28} />
                </div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E] bg-[#E6F7F4] border border-[#B7E4DC] px-3.5 py-1.5 rounded-full">
                  Store Owner Portal
                </span>
              </div>

              <h3 className="text-[24px] sm:text-[26px] font-extrabold text-[#111827] mb-3">
                For Store Owners
              </h3>
              <p className="text-[14px] sm:text-[15px] text-[#526579] leading-relaxed mb-6">
                Equip your retail checkout lines with lightning-fast biometric POS scanning, real-time settlement, and automatic receipts.
              </p>

              <div className="space-y-3.5 pt-4 border-t border-[#B7E4DC] mb-8">
                {storeFeatures.map((feat, idx) => (
                  <div key={idx} className="flex items-center gap-3 text-[14px] font-medium text-[#111827]">
                    <div className="w-5 h-5 rounded-full bg-[#E6F7F4] text-[#0D9488] flex items-center justify-center shrink-0">
                      <Check size={13} className="stroke-[2.5]" />
                    </div>
                    <span>{feat.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <Link
              href="/register?role=store"
              className="inline-flex items-center justify-center gap-2 w-full py-4 rounded-xl font-bold text-[15px] text-[#0F766E] border border-[#B7E4DC] bg-white hover:bg-[#E6F7F4] hover:border-[#0D9488] hover:text-[#0D9488] active:scale-[0.98] transition-all"
            >
              <span>Register Your Store</span>
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
