"use client";

import React, { useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import {
  Activity,
  ArrowRight,
  BarChart3,
  Check,
  CreditCard,
  History,
  Receipt,
  ScanFace,
  ShieldCheck,
  Store,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import { FACEPAY_EASE, Reveal, useSafeReducedMotion } from "./motion-primitives";

type RoleTabId = "customer" | "merchant" | "admin";

interface ShowcaseTabSpec {
  id: RoleTabId;
  label: string;
  portalTitle: string;
  subtitle: string;
  highlights: string[];
  ctaLabel: string;
  ctaHref: string;
}

const TABS: ShowcaseTabSpec[] = [
  {
    id: "customer",
    label: "Customer",
    portalTitle: "Customer Wallet & Digital Identity",
    subtitle:
      "Manage simulated wallet balances, top up via test checkout, view your Digital Biometric ID, and inspect searchable payment activity.",
    highlights: [
      "Wallet & Ledger dashboard with credit/debit cashflow and statement rows",
      "Searchable Transaction History feed filtered by payments, top-ups, and refunds",
      "Self-service Face Enrollment and permanent biometric template deletion",
      "Single-page printable and downloadable top-up receipts",
    ],
    ctaLabel: "Register as Customer",
    ctaHref: "/register?role=user",
  },
  {
    id: "merchant",
    label: "Merchant",
    portalTitle: "Store Owner POS Terminal & Reports",
    subtitle:
      "Configure browser-camera POS terminals, dispatch contactless payment requests, trigger spoken audio confirmations, and export settlement reports.",
    highlights: [
      "Contactless payment requests bound to registered store terminals",
      "Fast passive liveness + face matching right from the merchant counter",
      "Interactive Store Overview, Transactions log, Refunds, and Reports",
      "Clean isolated 80mm / A4 customer receipt printing after settlement",
    ],
    ctaLabel: "Register Your Store",
    ctaHref: "/register?role=store",
  },
  {
    id: "admin",
    label: "Admin",
    portalTitle: "Platform Governance & Audit Console",
    subtitle:
      "Review remote self-enrollments, approve pending store applications, monitor cross-platform transactions, and inspect service health.",
    highlights: [
      "Enrollment Review queue for remote browser biometric templates",
      "Merchant Network store approvals with rejection reasons and audit trail",
      "Real-time API & database health diagnostics alongside telemetry charts",
      "Platform-wide transaction monitoring with zero synthetic metric placeholders",
    ],
    ctaLabel: "Sign In as Workspace User",
    ctaHref: "/login",
  },
];

function CustomerMockPanel() {
  return (
    <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-4 sm:p-5 grid gap-4">
      <div
        className="rounded-xl p-5 text-white shadow-md"
        style={{
          background: "linear-gradient(135deg, #4c1d95 0%, #6d28d9 55%, #7c3aed 100%)",
        }}
      >
        <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-wider font-bold text-[#EDE9FE]">
          <span className="inline-flex items-center gap-1.5">
            <Wallet size={13} /> Digital Wallet &amp; Ledger
          </span>
          <span className="px-2 py-0.5 rounded-full bg-white/15 text-white">Active</span>
        </div>
        <div className="text-[26px] font-extrabold text-white mt-2 tabular-nums">₹1,750.00</div>
        <div className="text-[12px] text-[#DDD6FE] mt-0.5">
          Double-Entry ACID Verified · Simulated Balance
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-white border border-[#E2E8F0] p-3.5">
          <div className="text-[11px] font-bold uppercase text-[#64748B]">Face Enrollment</div>
          <div className="text-[13px] font-bold text-[#0F766E] mt-1 inline-flex items-center gap-1">
            <ScanFace size={14} /> Active Template
          </div>
        </div>
        <div className="rounded-xl bg-white border border-[#E2E8F0] p-3.5">
          <div className="text-[11px] font-bold uppercase text-[#64748B]">Recent Receipt</div>
          <div className="text-[13px] font-mono font-bold text-[#0F172A] mt-1">RCP-2026-881</div>
        </div>
      </div>

      <div className="rounded-xl bg-white border border-[#E2E8F0] p-3.5 grid gap-2 text-[12.5px]">
        <div className="flex items-center justify-between font-bold text-[#0F172A]">
          <span className="inline-flex items-center gap-1.5">
            <History size={14} className="text-[#7C3AED]" /> Activity Feed Preview
          </span>
          <span className="text-[11px] text-[#64748B] font-normal">Illustrative</span>
        </div>
        <div className="flex justify-between py-1.5 border-t border-[#F1F5F9]">
          <span className="text-[#334155]">Store Checkout · Biometric Verified</span>
          <span className="font-bold text-[#DC2626] tabular-nums">-₹250.00</span>
        </div>
        <div className="flex justify-between py-1.5 border-t border-[#F1F5F9]">
          <span className="text-[#334155]">Wallet Top-Up Confirmation</span>
          <span className="font-bold text-[#16A34A] tabular-nums">+₹1,000.00</span>
        </div>
      </div>
    </div>
  );
}

function MerchantMockPanel() {
  return (
    <div className="rounded-2xl bg-[#F8FAFC] border border-[#B7E4DC] p-4 sm:p-5 grid gap-4">
      <div className="rounded-xl bg-white border border-[#B7E4DC] p-4 flex items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">
            POS Billing Desk
          </span>
          <div className="text-[17px] font-extrabold text-[#111827] mt-0.5">Payment Requests</div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E6F7F4] border border-[#B7E4DC] text-[11.5px] font-bold text-[#0F766E]">
          <span className="w-2 h-2 rounded-full bg-[#0D9488]" />
          POS Terminal Online
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl bg-white border border-[#B7E4DC] p-3.5 grid gap-2">
          <div className="text-[11px] font-bold uppercase text-[#64748B]">Requested Charge</div>
          <div className="text-[20px] font-extrabold text-[#0D9488] tabular-nums">₹500.00</div>
          <div className="text-[11.5px] text-[#526579] flex items-center gap-1.5">
            <CreditCard size={13} className="text-[#0D9488]" /> Ready for customer scan
          </div>
        </div>
        <div className="rounded-xl bg-[#E6F7F4] border border-[#B7E4DC] p-3.5 grid gap-1.5">
          <div className="text-[11px] font-bold uppercase text-[#0F766E]">Settlement Receipt</div>
          <div className="text-[13.5px] font-extrabold text-[#111827]">Payment Successful</div>
          <div className="text-[11.5px] text-[#0F766E] inline-flex items-center gap-1">
            <Receipt size={13} /> A4 / 80mm Print Ready
          </div>
        </div>
      </div>

      <div className="rounded-xl bg-white border border-[#E2E8F0] p-3.5 flex items-center justify-between text-[12.5px]">
        <span className="inline-flex items-center gap-2 font-semibold text-[#111827]">
          <BarChart3 size={15} className="text-[#0D9488]" />
          Store Analytics &amp; Refunds
        </span>
        <span className="text-[#64748B] text-[11.5px]">Real-time ledger queries</span>
      </div>
    </div>
  );
}

function AdminMockPanel() {
  return (
    <div className="rounded-2xl bg-[#0B1120] text-white border border-[#1E293B] p-4 sm:p-5 grid gap-4">
      <div className="flex items-center justify-between pb-3 border-b border-white/10">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#A78BFA]">
            Admin Console Overview
          </span>
          <div className="text-[16px] font-bold text-white mt-0.5">
            Platform Governance &amp; Moderation
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#10B981]/15 border border-[#10B981]/30 text-[11px] font-bold text-[#34D399]">
          <Activity size={12} /> Services Healthy
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-white/6 border border-white/10 p-3.5">
          <div className="text-[11px] font-semibold uppercase text-[#94A3B8]">
            Enrollment Review
          </div>
          <div className="text-[13.5px] font-bold text-white mt-1 inline-flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-[#34D399]" /> Approve / Reject Queue
          </div>
        </div>
        <div className="rounded-xl bg-white/6 border border-white/10 p-3.5">
          <div className="text-[11px] font-semibold uppercase text-[#94A3B8]">
            Merchant Network
          </div>
          <div className="text-[13.5px] font-bold text-white mt-1 inline-flex items-center gap-1.5">
            <Store size={14} className="text-[#A78BFA]" /> Pending Store Approvals
          </div>
        </div>
      </div>

      <div className="rounded-xl bg-white/6 border border-white/10 p-3.5 flex items-center justify-between text-[12.5px] text-[#CBD5E1]">
        <span className="inline-flex items-center gap-2 font-semibold text-white">
          <Users size={14} className="text-[#34D399]" />
          Transactions Monitor &amp; Audit Logs
        </span>
        <span className="text-[11px] text-[#94A3B8]">PostgreSQL / SQLite Telemetry</span>
      </div>
    </div>
  );
}

export function CustomerMerchantSection() {
  const reduced = useSafeReducedMotion();
  const [activeTab, setActiveTab] = useState<RoleTabId>("customer");

  const currentTab = TABS.find((t) => t.id === activeTab) ?? TABS[0];

  return (
    <section id="showcase" className="py-20 sm:py-24 bg-white border-b border-[#E2E8F0]">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="text-center max-w-[740px] mx-auto mb-10">
            <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#0F766E] bg-[#F0FAF8] border border-[#B7E4DC] px-3.5 py-1 rounded-full mb-3.5">
              Product Experience
            </span>
            <h2 className="text-[30px] sm:text-[38px] font-extrabold text-[#0F172A] tracking-[-0.025em] leading-[1.15] mb-3.5">
              One Cohesive Design System Across Every Role
            </h2>
            <p className="text-[15.5px] sm:text-[17px] text-[#475569] leading-[1.65]">
              Explore faithful previews of the Customer, Merchant, and Admin workspaces inside FacePay.
            </p>

            {/* Interactive Product Tabs: Customer | Merchant | Admin */}
            <div
              role="tablist"
              aria-label="FacePay portal previews"
              className="inline-flex p-1.5 rounded-2xl bg-[#F8FAFC] border border-[#CBD5E1] shadow-xs mt-7"
            >
              {TABS.map((tab) => {
                const isSelected = activeTab === tab.id;
                const TabIcon =
                  tab.id === "customer"
                    ? UserCheck
                    : tab.id === "merchant"
                      ? Store
                      : ShieldCheck;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative px-5 py-2.5 rounded-xl text-[14px] font-semibold inline-flex items-center gap-2 transition-colors ${
                      isSelected
                        ? "text-white"
                        : "text-[#334155] hover:text-[#0F172A] hover:bg-white/80"
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId={reduced ? undefined : "product-tab-bg"}
                        transition={{ duration: 0.22, ease: FACEPAY_EASE }}
                        className="absolute inset-0 rounded-xl bg-[#6D28D9]"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-2">
                      <TabIcon size={15} />
                      <span>{tab.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </Reveal>

        <motion.div
          key={currentTab.id}
          initial={reduced ? false : { opacity: 0, scale: 0.99 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.22, ease: FACEPAY_EASE }}
          className="rounded-3xl bg-white border border-[#E2E8F0] p-6 sm:p-10 shadow-sm grid grid-cols-1 lg:grid-cols-12 gap-8 items-center"
        >
            {/* Left Details */}
            <div className="lg:col-span-6 flex flex-col justify-between gap-6">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#6D28D9] block mb-2">
                  {currentTab.label} Workspace Preview
                </span>
                <h3 className="text-[24px] sm:text-[28px] font-extrabold text-[#0F172A] mb-3">
                  {currentTab.portalTitle}
                </h3>
                <p className="text-[14.5px] sm:text-[15.5px] text-[#475569] leading-relaxed mb-6">
                  {currentTab.subtitle}
                </p>

                <ul className="space-y-3">
                  {currentTab.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-3 text-[14px] text-[#1E293B]">
                      <span className="w-5 h-5 rounded-full bg-[#F0FAF8] border border-[#B7E4DC] text-[#0D9488] flex items-center justify-center shrink-0 mt-0.5">
                        <Check size={12} className="stroke-[2.5]" />
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-4">
                <Link
                  href={currentTab.ctaHref}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-semibold text-[14px] text-white bg-[#6D28D9] hover:bg-[#5B21B6] shadow-sm transition-colors"
                >
                  <span>{currentTab.ctaLabel}</span>
                  <ArrowRight size={15} />
                </Link>
                <span className="text-[12px] text-[#64748B]">
                  Illustrative product preview · Real routes inside app
                </span>
              </div>
            </div>

            {/* Right Faithful Role Mockup */}
            <div className="lg:col-span-6">
              {currentTab.id === "customer" ? (
                <CustomerMockPanel />
              ) : currentTab.id === "merchant" ? (
                <MerchantMockPanel />
              ) : (
                <AdminMockPanel />
              )}
            </div>
          </motion.div>
      </div>
    </section>
  );
}
