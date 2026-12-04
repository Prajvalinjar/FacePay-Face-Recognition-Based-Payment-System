"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  CheckCircle2,
  CreditCard,
  Play,
  RotateCcw,
  ScanFace,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { FACEPAY_EASE, Reveal, useSafeReducedMotion } from "./motion-primitives";

type DemoPhase = "idle" | "request" | "scanning" | "identified" | "receipt";

const DEMO_SEQUENCE: Array<{
  phase: DemoPhase;
  step: number;
  title: string;
  subtitle: string;
}> = [
  {
    phase: "idle",
    step: 0,
    title: "Ready for Interactive Checkout Demo",
    subtitle: "Click Start Demo to watch a simulated biometric POS transaction from request to receipt.",
  },
  {
    phase: "request",
    step: 1,
    title: "1. Store Initiates Checkout Request",
    subtitle: "Merchant desk enters ₹450.00 order amount and activates browser camera terminal.",
  },
  {
    phase: "scanning",
    step: 2,
    title: "2. Simulated Face Verification & Liveness",
    subtitle: "Graphical preview validates live camera presence cues and extracts a probe vector.",
  },
  {
    phase: "identified",
    step: 3,
    title: "3. Simulated Customer Identified",
    subtitle: "Illustrative customer match confirmed and awaiting explicit authorization.",
  },
  {
    phase: "receipt",
    step: 4,
    title: "4. Simulated Payment Successful",
    subtitle: "Sample double-entry credit/debit settled with official FacePay confirmation receipt.",
  },
];

export function InteractivePaymentDemo() {
  const reduced = useSafeReducedMotion();
  const [phase, setPhase] = useState<DemoPhase>("idle");
  const timersRef = useRef<number[]>([]);

  function clearTimers() {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }

  useEffect(() => clearTimers, []);

  function startDemoSequence() {
    clearTimers();
    setPhase("request");
    const stepDelay = reduced ? 350 : 1200;
    timersRef.current.push(
      window.setTimeout(() => setPhase("scanning"), stepDelay),
      window.setTimeout(() => setPhase("identified"), stepDelay * 2 + 200),
      window.setTimeout(() => setPhase("receipt"), stepDelay * 3 + 300),
    );
  }

  function resetDemo() {
    clearTimers();
    setPhase("idle");
  }

  const activeMeta = DEMO_SEQUENCE.find((d) => d.phase === phase) ?? DEMO_SEQUENCE[0];

  return (
    <section id="demo-checkout" className="py-20 sm:py-24 bg-[#F8FAFC] border-b border-[#E2E8F0]">
      <div className="max-w-[1180px] mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="text-center max-w-[740px] mx-auto mb-12">
            <span className="inline-flex items-center gap-2 text-[12px] font-bold uppercase tracking-wider text-[#0F766E] bg-white border border-[#B7E4DC] px-3.5 py-1 rounded-full mb-3.5">
              Interactive Product Demonstration — No Real Money
            </span>
            <h2 className="text-[30px] sm:text-[38px] font-extrabold text-[#0F172A] tracking-[-0.025em] leading-[1.15] mb-3.5">
              Watch a Simulated FacePay Checkout
            </h2>
            <p className="text-[15.5px] sm:text-[17px] text-[#475569] leading-[1.65]">
              Preview the merchant checkout experience without creating an account, opening your camera, or moving real funds.
            </p>
          </div>
        </Reveal>

        <div className="rounded-3xl bg-white border border-[#E2E8F0] p-5 sm:p-8 shadow-sm grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left Control & Progress Rail */}
          <div className="lg:col-span-5 flex flex-col gap-5">
            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-5 grid gap-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#5B21B6]">
                Interactive Product Demonstration — No Real Money
              </div>
              <h3 className="text-[19px] font-bold text-[#0F172A]">
                {activeMeta.title}
              </h3>
              <p className="text-[13.5px] text-[#475569] leading-relaxed">
                {activeMeta.subtitle}
              </p>

              <div className="pt-2 flex flex-wrap gap-2.5">
                {phase === "idle" ? (
                  <button
                    type="button"
                    onClick={startDemoSequence}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-[14px] font-semibold shadow-sm transition-colors"
                  >
                    <Play size={15} />
                    <span>Start Demo</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startDemoSequence}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white text-[14px] font-semibold shadow-sm transition-colors"
                  >
                    <RotateCcw size={15} />
                    <span>Replay Demo</span>
                  </button>
                )}

                {phase !== "idle" && (
                  <button
                    type="button"
                    onClick={resetDemo}
                    className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-white border border-[#CBD5E1] text-[#0F172A] hover:bg-[#F1F5F9] text-[13.5px] font-semibold transition-colors"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* Step Checklist */}
            <div className="grid gap-2">
              {DEMO_SEQUENCE.slice(1).map((item) => {
                const reached = activeMeta.step >= item.step;
                const current = activeMeta.phase === item.phase;
                return (
                  <button
                    key={item.phase}
                    type="button"
                    onClick={() => {
                      clearTimers();
                      setPhase(item.phase);
                    }}
                    className={`text-left px-4 py-2.5 rounded-xl border text-[13px] font-semibold flex items-center justify-between transition-colors ${
                      current
                        ? "bg-[#F5F3FF] border-[#6D28D9] text-[#5B21B6]"
                        : reached
                          ? "bg-[#F0FAF8] border-[#B7E4DC] text-[#0F766E]"
                          : "bg-[#F8FAFC] border-[#E2E8F0] text-[#334155] hover:bg-white"
                    }`}
                  >
                    <span>{item.title}</span>
                    {reached && <CheckCircle2 size={15} className="shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Animated Demo Stage */}
          <div className="lg:col-span-7">
            <div className="rounded-2xl bg-white border border-[#B7E4DC] shadow-sm overflow-hidden">
              <div className="px-5 py-3 bg-[#F0FAF8] border-b border-[#B7E4DC] flex items-center justify-between text-[12px]">
                <span className="font-bold text-[#0F766E]">
                  Simulated POS Checkout Screen
                </span>
                <span className="font-mono font-semibold text-[#526579]">
                  DEMO-ORDER-450
                </span>
              </div>

              <div className="p-6 sm:p-8 min-h-[290px] flex items-center justify-center">
                  {phase === "idle" && (
                    <motion.div
                      key="idle"
                      initial={reduced ? false : { opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.2 }}
                      className="text-center max-w-[360px] grid gap-3 justify-items-center"
                    >
                      <div className="w-14 h-14 rounded-2xl bg-[#F5F3FF] text-[#7C3AED] border border-[#DDD6FE] flex items-center justify-center">
                        <CreditCard size={24} />
                      </div>
                      <h4 className="text-[18px] font-bold text-[#0F172A]">
                        ₹450.00 Sample Store Checkout
                      </h4>
                      <p className="text-[13.5px] text-[#475569]">
                        Press <strong>Start Demo</strong> to walk through checkout creation, simulated face scan, customer confirmation, and receipt generation.
                      </p>
                    </motion.div>
                  )}

                  {phase === "request" && (
                    <motion.div
                      key="request"
                      initial={reduced ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.22, ease: FACEPAY_EASE }}
                      className="w-full max-w-[400px] rounded-xl border border-[#B7E4DC] bg-[#F0FAF8] p-5 grid gap-3"
                    >
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">
                        Request Created
                      </div>
                      <div className="flex justify-between items-baseline">
                        <span className="text-[14px] text-[#334155]">Charge Amount</span>
                        <span className="text-[24px] font-extrabold text-[#0D9488] tabular-nums">₹450.00</span>
                      </div>
                      <div className="text-[12.5px] text-[#526579] pt-2 border-t border-[#B7E4DC]">
                        Terminal: Browser Camera POS · Awaiting Customer Scan…
                      </div>
                    </motion.div>
                  )}

                  {phase === "scanning" && (
                    <motion.div
                      key="scanning"
                      initial={reduced ? false : { opacity: 0, scale: 0.98 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.22 }}
                      className="w-full max-w-[400px] rounded-xl bg-[#0B1120] text-white p-6 text-center grid gap-3 justify-items-center"
                    >
                      <div className="relative w-28 h-28 flex items-center justify-center rounded-2xl border border-[#34D399]/50 bg-[#0F172A]">
                        <ScanFace size={46} className="text-[#34D399]" />
                        {!reduced && (
                          <motion.div
                            className="absolute left-2 right-2 h-[2px] bg-[#34D399]"
                            animate={{ top: ["18%", "82%", "18%"] }}
                            transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
                          />
                        )}
                      </div>
                      <div className="text-[14px] font-bold">Graphical Face Verification</div>
                      <div className="text-[12px] text-[#94A3B8]">
                        Checking passive optical liveness &amp; matching vector…
                      </div>
                    </motion.div>
                  )}

                  {phase === "identified" && (
                    <motion.div
                      key="identified"
                      initial={reduced ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.22, ease: FACEPAY_EASE }}
                      className="w-full max-w-[400px] rounded-xl border border-[#DDD6FE] bg-[#F5F3FF] p-5 grid gap-3 text-center justify-items-center"
                    >
                      <div className="w-11 h-11 rounded-full bg-[#7C3AED] text-white flex items-center justify-center">
                        <UserCheck size={20} />
                      </div>
                      <div className="text-[16px] font-extrabold text-[#4C1D95]">
                        Simulated Customer Identified
                      </div>
                      <p className="text-[13px] text-[#5B21B6]">
                        Illustrative Customer · Authorizing ₹450.00 simulated ledger settlement…
                      </p>
                    </motion.div>
                  )}

                  {phase === "receipt" && (
                    <motion.div
                      key="receipt"
                      data-testid="demo-checkout-receipt"
                      initial={reduced ? false : { opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.24, ease: FACEPAY_EASE }}
                      className="w-full max-w-[400px] rounded-xl border border-[#111827]/20 bg-white p-5 shadow-md grid gap-2.5"
                    >
                      <div className="text-center pb-2.5 border-b border-dashed border-[#CBD5E1]">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#ECFDF5] text-[#047857] text-[11.5px] font-bold mb-1">
                          <CheckCircle2 size={13} />
                          Payment Successful
                        </div>
                        <div className="text-[22px] font-extrabold text-[#0F172A] tabular-nums">
                          ₹450.00
                        </div>
                      </div>
                      <div className="grid gap-1.5 text-[12.5px]">
                        <div className="flex justify-between">
                          <span className="text-[#64748B]">Customer</span>
                          <span className="font-semibold text-[#0F172A]">Demo Customer</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#64748B]">Store</span>
                          <span className="font-semibold text-[#0F172A]">Illustrative POS Counter</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#64748B]">Receipt ID</span>
                          <span className="font-mono font-semibold text-[#0F172A]">RCP-DEMO-450</span>
                        </div>
                      </div>
                      <div className="pt-2 border-t border-dashed border-[#CBD5E1] text-center text-[11px] font-bold text-[#475569] flex items-center justify-center gap-1.5">
                        <ShieldCheck size={13} className="text-[#0D9488]" />
                        Frontend Demonstration — No Real Money Debited
                      </div>
                    </motion.div>
                  )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
