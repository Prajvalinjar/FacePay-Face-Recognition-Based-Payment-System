"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  MailCheck,
  Pause,
  Play,
  ScanFace,
  ShieldCheck,
  Store,
  UserPlus,
} from "lucide-react";
import { FACEPAY_EASE, Reveal, useSafeReducedMotion } from "./motion-primitives";

interface WorkflowStep {
  number: string;
  title: string;
  summary: string;
  detailTitle: string;
  detailPoints: string[];
  ctaLabel: string;
  ctaHref: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}

const WORKFLOW_STEPS: WorkflowStep[] = [
  {
    number: "01",
    title: "Create Your Account",
    summary: "Register as a Customer or Store Owner and verify your contact email.",
    detailTitle: "Role-Scoped Onboarding & Contact Verification",
    detailPoints: [
      "Choose Customer Wallet or Store POS Owner registration",
      "Confirm contact email with a 6-digit verification code",
      "Accept explicit biometric consent before enrollment",
    ],
    ctaLabel: "Create Account",
    ctaHref: "/register",
    icon: UserPlus,
  },
  {
    number: "02",
    title: "Enroll Your Face",
    summary: "Complete guided webcam capture to store an encrypted biometric template.",
    detailTitle: "Guided Browser Camera Enrollment",
    detailPoints: [
      "Align face steadily inside the on-screen guide",
      "Quality and liveness checks filter blurry or static frames",
      "Stores an encrypted 512-d vector—no raw photos retained",
    ],
    ctaLabel: "Enroll Face",
    ctaHref: "/register?role=user",
    icon: ScanFace,
  },
  {
    number: "03",
    title: "Verify Your Identity",
    summary: "A single terminal scan verifies liveness and matches your enrolled template.",
    detailTitle: "POS Verification & Authorization",
    detailPoints: [
      "Store creates a payment request on a registered POS terminal",
      "Passive presentation attack detection checks for live presence",
      "Identity match displays customer confirmation before debit",
    ],
    ctaLabel: "Explore Verification",
    ctaHref: "#identification",
    icon: ShieldCheck,
  },
  {
    number: "04",
    title: "Complete Payment",
    summary: "Approve payment to settle atomically with an auditable ledger receipt.",
    detailTitle: "Double-Entry Settlement & Receipt",
    detailPoints: [
      "Simulated wallet balance debited with merchant credit parity",
      "Instant store soundbox confirmation and printable receipt",
      "Full entry visible in Wallet Ledger and Transaction History",
    ],
    ctaLabel: "Sign In to Workspace",
    ctaHref: "/login",
    icon: CreditCard,
  },
];

function StepPreviewVisual({ stepIndex }: { stepIndex: number }) {
  if (stepIndex === 0) {
    return (
      <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-5 grid gap-3">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-bold text-[#0F172A]">Account Setup</span>
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EDE9FE] text-[#6D28D9] text-[11px] font-bold">
            <MailCheck size={12} /> Email Verified
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-lg bg-white border border-[#7C3AED] p-3">
            <div className="text-[12px] font-bold text-[#5B21B6]">Customer Portal</div>
            <div className="text-[11px] text-[#64748B] mt-0.5">Wallet + Face Enrollment</div>
          </div>
          <div className="rounded-lg bg-white border border-[#E2E8F0] p-3">
            <div className="text-[12px] font-bold text-[#0F766E] flex items-center gap-1">
              <Store size={12} /> Store POS
            </div>
            <div className="text-[11px] text-[#64748B] mt-0.5">Checkout + Receipts</div>
          </div>
        </div>
      </div>
    );
  }

  if (stepIndex === 1) {
    return (
      <div className="rounded-xl bg-[#0F172A] text-white p-5 border border-[#1E293B] grid gap-3">
        <div className="flex items-center justify-between text-[12px]">
          <span className="font-semibold text-[#E2E8F0]">Guided Enrollment Capture</span>
          <span className="font-mono font-bold text-[#34D399]">12 / 12 frames</span>
        </div>
        <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
          <div className="h-full w-full rounded-full bg-gradient-to-r from-[#7C3AED] to-[#10B981]" />
        </div>
        <div className="flex items-center justify-between text-[11.5px] text-[#CBD5E1]">
          <span>AES-256-GCM encrypted</span>
          <span className="text-[#34D399] font-semibold">Raw frames discarded</span>
        </div>
      </div>
    );
  }

  if (stepIndex === 2) {
    return (
      <div className="rounded-xl bg-[#F0FAF8] border border-[#B7E4DC] p-5 grid gap-3">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-bold text-[#0F766E]">Biometric Match Ready</span>
          <span className="px-2.5 py-0.5 rounded-full bg-[#0D9488] text-white text-[11px] font-bold">
            Live Frame
          </span>
        </div>
        <div className="rounded-lg bg-white border border-[#B7E4DC] p-3.5 flex items-center justify-between">
          <div>
            <div className="text-[13px] font-bold text-[#0F172A]">Customer Recognized</div>
            <div className="text-[11.5px] text-[#526579]">Awaiting explicit payment confirmation</div>
          </div>
          <CheckCircle2 size={20} className="text-[#0D9488] shrink-0" />
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-white border border-[#B7E4DC] p-5 grid gap-2.5 shadow-sm">
      <div className="flex items-center justify-between border-b border-dashed border-[#CBD5E1] pb-2.5">
        <span className="text-[12px] font-extrabold text-[#0F766E] uppercase tracking-wide">
          Payment Successful
        </span>
        <span className="text-[17px] font-extrabold text-[#0F172A] tabular-nums">₹450.00</span>
      </div>
      <div className="flex justify-between text-[12px] text-[#475569]">
        <span>Receipt No.</span>
        <span className="font-mono font-semibold text-[#0F172A]">RCP-DEMO-450</span>
      </div>
      <div className="flex justify-between text-[12px] text-[#475569]">
        <span>Settlement</span>
        <span className="font-semibold text-[#16A34A]">Simulated ACID Ledger</span>
      </div>
    </div>
  );
}

export function InteractiveWorkflow() {
  const reduced = useSafeReducedMotion();
  const [activeStep, setActiveStep] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    if (reduced || !isPlaying) return;
    const timer = window.setInterval(() => {
      setActiveStep((prev) => (prev + 1) % WORKFLOW_STEPS.length);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [reduced, isPlaying]);

  const current = WORKFLOW_STEPS[activeStep];
  const ActiveIcon = current.icon;

  return (
    <section id="how-it-works" className="py-20 sm:py-24 bg-white border-b border-[#E2E8F0]">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
            <div className="max-w-[680px]">
              <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#5B21B6] bg-[#F5F3FF] border border-[#DDD6FE] px-3.5 py-1 rounded-full mb-3.5">
                How It Works
              </span>
              <h2 className="text-[30px] sm:text-[38px] font-extrabold text-[#0F172A] tracking-[-0.025em] leading-[1.15] mb-3">
                Four Steps from Signup to Settlement
              </h2>
              <p className="text-[15.5px] sm:text-[17px] text-[#475569] leading-[1.65]">
                Follow the end-to-end FacePay workflow—from creating an account to paying with a terminal scan.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className={`inline-flex items-center gap-2 self-start md:self-auto px-4 py-2.5 rounded-xl border text-[13.5px] font-semibold shadow-xs transition-colors ${
                isPlaying
                  ? "bg-[#6D28D9] border-[#6D28D9] text-white hover:bg-[#5B21B6]"
                  : "bg-white border-[#CBD5E1] text-[#0F172A] hover:border-[#6D28D9] hover:text-[#5B21B6]"
              }`}
              aria-pressed={isPlaying}
            >
              {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              <span>{isPlaying ? "Pause Walkthrough" : "Auto-Play Steps"}</span>
            </button>
          </div>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left: Clickable 4-Step Selector */}
          <div className="lg:col-span-6 grid gap-3" role="tablist" aria-label="How FacePay works steps">
            {WORKFLOW_STEPS.map((step, idx) => {
              const Icon = step.icon;
              const isSelected = activeStep === idx;
              return (
                <button
                  key={step.number}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    setIsPlaying(false);
                    setActiveStep(idx);
                  }}
                  className={`text-left w-full rounded-2xl p-5 border transition-all duration-200 flex items-start gap-4 ${
                    isSelected
                      ? "bg-[#F5F3FF] border-[#6D28D9] shadow-[0_6px_18px_rgba(109,40,217,0.1)]"
                      : "bg-[#F8FAFC] border-[#E2E8F0] hover:bg-white hover:border-[#CBD5E1]"
                  }`}
                >
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                      isSelected
                        ? "bg-[#6D28D9] text-white"
                        : "bg-white border border-[#E2E8F0] text-[#475569]"
                    }`}
                  >
                    <Icon size={20} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span
                        className={`text-[11px] font-mono font-bold uppercase tracking-wider ${
                          isSelected ? "text-[#6D28D9]" : "text-[#64748B]"
                        }`}
                      >
                        Step {step.number}
                      </span>
                    </div>
                    <h3 className="text-[16.5px] font-bold text-[#0F172A] mb-1">
                      {step.title}
                    </h3>
                    <p className="text-[13.5px] text-[#475569] leading-relaxed">
                      {step.summary}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Animated Detail Card */}
          <div className="lg:col-span-6 flex">
            <motion.div
              key={current.number}
              initial={reduced ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: FACEPAY_EASE }}
              className="w-full rounded-2xl bg-white border border-[#E2E8F0] p-6 sm:p-8 shadow-sm flex flex-col justify-between gap-6"
            >
                <div className="grid gap-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-[#F5F3FF] text-[#7C3AED] border border-[#DDD6FE] flex items-center justify-center">
                        <ActiveIcon size={21} />
                      </div>
                      <div>
                        <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#0D9488]">
                          Step {current.number} Preview
                        </span>
                        <h3 className="text-[19px] font-bold text-[#0F172A]">
                          {current.detailTitle}
                        </h3>
                      </div>
                    </div>
                  </div>

                  <StepPreviewVisual stepIndex={activeStep} />

                  <ul className="space-y-2.5 pt-2">
                    {current.detailPoints.map((pt) => (
                      <li key={pt} className="flex items-start gap-2.5 text-[14px] text-[#334155]">
                        <CheckCircle2 size={16} className="text-[#0D9488] shrink-0 mt-0.5" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-4 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[12px] text-[#64748B]">
                    Illustrative walkthrough · No real funds or live transactions
                  </span>
                  {current.ctaHref.startsWith("#") ? (
                    <a
                      href={current.ctaHref}
                      className="inline-flex items-center gap-1.5 text-[13.5px] font-bold text-[#6D28D9] hover:text-[#5B21B6]"
                    >
                      <span>{current.ctaLabel}</span>
                      <ArrowRight size={15} />
                    </a>
                  ) : (
                    <Link
                      href={current.ctaHref}
                      className="inline-flex items-center gap-1.5 text-[13.5px] font-bold text-[#6D28D9] hover:text-[#5B21B6]"
                    >
                      <span>{current.ctaLabel}</span>
                      <ArrowRight size={15} />
                    </Link>
                  )}
                </div>
              </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}
