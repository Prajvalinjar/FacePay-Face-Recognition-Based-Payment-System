"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { motion, useMotionValue, useSpring, useTransform } from "motion/react";
import {
  ArrowRight,
  ArrowDown,
  Camera,
  CheckCircle2,
  Lock,
  ScanFace,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { FACEPAY_EASE, useSafeReducedMotion } from "./motion-primitives";

const HERO_STAGES = [
  {
    id: "scan",
    label: "1. Camera Scan",
    badge: "Passive Liveness Check",
    status: "Checking live browser camera frame",
    accent: "#10B981",
  },
  {
    id: "verify",
    label: "2. Vector Match",
    badge: "Identity Matched",
    status: "Matched enrolled customer template",
    accent: "#A78BFA",
  },
  {
    id: "paid",
    label: "3. Paid",
    badge: "Payment Successful",
    status: "₹450.00 settled to merchant ledger",
    accent: "#34D399",
  },
] as const;

export function Biometric3DHero() {
  const reduced = useSafeReducedMotion();
  const [stageIndex, setStageIndex] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(true);

  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const smoothX = useSpring(mouseX, { stiffness: 120, damping: 20 });
  const smoothY = useSpring(mouseY, { stiffness: 120, damping: 20 });
  const rotateY = useTransform(smoothX, [-0.5, 0.5], [-4, 4]);
  const rotateX = useTransform(smoothY, [-0.5, 0.5], [4, -4]);

  useEffect(() => {
    if (reduced || !isAutoPlaying) return;
    const id = window.setInterval(() => {
      setStageIndex((prev) => (prev + 1) % HERO_STAGES.length);
    }, 3200);
    return () => window.clearInterval(id);
  }, [reduced, isAutoPlaying]);

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (reduced || e.pointerType === "touch") return;
    const rect = e.currentTarget.getBoundingClientRect();
    mouseX.set((e.clientX - rect.left) / rect.width - 0.5);
    mouseY.set((e.clientY - rect.top) / rect.height - 0.5);
  }

  function handlePointerLeave() {
    mouseX.set(0);
    mouseY.set(0);
  }

  function handleSeeHowItWorks(e: React.MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    const el = document.getElementById("how-it-works");
    if (el) el.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
  }

  const activeStage = HERO_STAGES[stageIndex];

  return (
    <section
      className="relative pt-28 pb-20 sm:pt-32 sm:pb-24 lg:pt-36 lg:pb-28 overflow-hidden border-b border-[#E2E8F0]"
      style={{
        background: "linear-gradient(180deg, #F5F3FF 0%, #FAF9FF 54%, #FFFFFF 100%)",
      }}
      aria-labelledby="hero-headline"
    >
      {/* Subtle architectural hairline grid matching light fintech surfaces */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.42]"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(124,58,237,0.055) 1px, transparent 1px), linear-gradient(to bottom, rgba(124,58,237,0.055) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />
      {/* Gentle brand wash behind showcase column */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-12 right-[6%] h-[360px] w-[480px] rounded-full opacity-45 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(124,58,237,0.14) 0%, rgba(13,148,136,0.08) 55%, transparent 75%)",
        }}
      />

      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-12 items-center">
          {/* LEFT COLUMN: Balanced Editorial Typography & High-Contrast CTAs */}
          <div className="lg:col-span-6 flex flex-col">
            <motion.div
              initial={reduced ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: FACEPAY_EASE }}
              className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white border border-[#DDD6FE] shadow-xs w-fit mb-6"
            >
              <span className="w-2 h-2 rounded-full bg-[#10B981]" />
              <span className="text-[11px] sm:text-[12px] font-bold uppercase tracking-[0.08em] text-[#5B21B6]">
                Educational Demo · Simulated Wallet &amp; POS
              </span>
            </motion.div>

            <motion.h1
              id="hero-headline"
              initial={reduced ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, delay: 0.06, ease: FACEPAY_EASE }}
              className="font-extrabold text-[#0F172A] tracking-[-0.03em] leading-[1.08] mb-3.5"
              style={{ fontSize: "clamp(2.4rem, 4.7vw, 3.85rem)" }}
            >
              Your Face.{" "}
              <span className="text-[#6D28D9]">Your Payment.</span>
            </motion.h1>

            <motion.p
              initial={reduced ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, delay: 0.12, ease: FACEPAY_EASE }}
              className="text-[18px] sm:text-[20px] font-semibold text-[#1E293B] leading-snug mb-3.5"
            >
              A new way to experience contactless payments.
            </motion.p>

            <motion.p
              initial={reduced ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, delay: 0.18, ease: FACEPAY_EASE }}
              className="text-[15.5px] sm:text-[16.5px] text-[#475569] leading-[1.65] mb-8 max-w-[560px]"
            >
              Experience a simpler way to pay with facial recognition and a digital wallet.
              FacePay brings facial recognition, biometric verification, and simulated wallet
              payments together in one cohesive platform.
            </motion.p>

            {/* Primary & Secondary Hero CTAs with High WCAG AA Contrast */}
            <motion.div
              initial={reduced ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, delay: 0.24, ease: FACEPAY_EASE }}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 mb-7"
            >
              <Link
                href="/register"
                className="group inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl font-semibold text-[15px] text-white bg-[#6D28D9] hover:bg-[#5B21B6] shadow-[0_8px_22px_rgba(109,40,217,0.28)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
              >
                <span>Explore FacePay</span>
                <ArrowRight size={16} className="transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>

              <a
                href="#how-it-works"
                onClick={handleSeeHowItWorks}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-semibold text-[15px] text-[#0F172A] bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] hover:border-[#6D28D9] hover:text-[#5B21B6] shadow-xs transition-all duration-200"
              >
                <span>See How It Works</span>
                <ArrowDown size={15} className="text-[#0F766E]" />
              </a>
            </motion.div>

            {/* Compact Capability Strip */}
            <motion.div
              initial={reduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.4, delay: 0.3 }}
              className="flex flex-wrap items-center gap-x-5 gap-y-2.5 text-[13px] font-medium text-[#334155]"
            >
              <span className="inline-flex items-center gap-2">
                <Camera size={14} className="text-[#0F766E]" />
                Standard Browser Camera
              </span>
              <span className="inline-flex items-center gap-2">
                <Lock size={14} className="text-[#6D28D9]" />
                Encrypted Vector Templates
              </span>
              <span className="inline-flex items-center gap-2">
                <ShieldCheck size={14} className="text-[#0F766E]" />
                Double-Entry Simulated Ledger
              </span>
            </motion.div>
          </div>

          {/* RIGHT COLUMN: Native FacePay Product Composition (POS + Digital ID + Wallet) */}
          <motion.div
            initial={reduced ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.14, ease: FACEPAY_EASE }}
            className="lg:col-span-6"
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            style={reduced ? undefined : { perspective: 1100 }}
          >
            <motion.div
              style={reduced ? undefined : { rotateX, rotateY }}
              className="relative mx-auto max-w-[540px]"
            >
              {/* Primary Simulated Store Payment Terminal Surface */}
              <div className="rounded-2xl bg-white text-[#0F172A] border border-[#E2E8F0] shadow-[0_20px_44px_-12px_rgba(15,23,42,0.14)] overflow-hidden">
                <div className="px-5 py-3.5 bg-[#F0FAF8] border-b border-[#B7E4DC] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#0D9488]" />
                    <div className="truncate">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">
                        Store Payment Terminal
                      </div>
                      <div className="text-[13px] font-bold text-[#0F172A] truncate">
                        POS Counter #01 · Illustrative Checkout
                      </div>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-white border border-[#B7E4DC] text-[11px] font-bold text-[#0F766E] shrink-0">
                    Simulated UI
                  </span>
                </div>

                {/* Terminal Camera Oval & Payment State */}
                <div className="p-5 sm:p-6 grid gap-4">
                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="text-[#475569] font-medium">Payment Request</span>
                    <span className="text-[18px] font-extrabold text-[#0F766E] tabular-nums">
                      ₹450.00
                    </span>
                  </div>

                  {/* Supporting Deep Navy Biometric Scanner Viewport */}
                  <div className="relative rounded-xl bg-[#0F172A] px-4 py-6 flex flex-col items-center justify-center overflow-hidden border border-[#1E293B]">
                    <div className="relative w-32 h-40 flex items-center justify-center">
                      <svg
                        viewBox="0 0 120 150"
                        className="w-full h-full"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M12 34V16a8 8 0 0 1 8-8h18M82 8h18a8 8 0 0 1 8 8v18M108 116v18a8 8 0 0 1-8 8H82M38 142H20a8 8 0 0 1-8-8v-18"
                          stroke={activeStage.accent}
                          strokeWidth="3"
                          strokeLinecap="round"
                        />
                        <ellipse
                          cx="60"
                          cy="75"
                          rx="34"
                          ry="45"
                          stroke="rgba(226,232,240,0.7)"
                          strokeWidth="1.75"
                          strokeDasharray="4 4"
                        />
                        <circle cx="47" cy="64" r="2.2" fill="#A7F3D0" />
                        <circle cx="73" cy="64" r="2.2" fill="#A7F3D0" />
                        <circle cx="60" cy="77" r="2.2" fill="#A7F3D0" />
                        <circle cx="50" cy="91" r="2" fill="#A7F3D0" />
                        <circle cx="70" cy="91" r="2" fill="#A7F3D0" />
                      </svg>

                      {!reduced && activeStage.id !== "paid" && (
                        <motion.div
                          aria-hidden="true"
                          className="absolute left-3 right-3 h-[2px] rounded-full bg-[#34D399] shadow-[0_0_10px_rgba(52,211,153,0.85)]"
                          animate={{ top: ["20%", "78%", "20%"] }}
                          transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
                        />
                      )}
                    </div>

                    <div
                      className="mt-3 inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11.5px] font-bold"
                      style={{
                        backgroundColor: "rgba(255,255,255,0.12)",
                        color: activeStage.id === "paid" ? "#4ADE80" : "#F8FAFC",
                        border: "1px solid rgba(255,255,255,0.18)",
                      }}
                    >
                      {activeStage.id === "paid" ? (
                        <CheckCircle2 size={13} className="text-[#4ADE80]" />
                      ) : (
                        <ScanFace size={13} className="text-[#34D399]" />
                      )}
                      <span>{activeStage.badge}</span>
                    </div>
                    <p className="mt-1.5 text-[12px] text-[#CBD5E1] text-center">
                      {activeStage.status}
                    </p>
                  </div>

                  {/* Interactive Stage Toggle Buttons */}
                  <div className="grid grid-cols-3 gap-2" role="group" aria-label="Hero showcase stages">
                    {HERO_STAGES.map((stage, idx) => {
                      const active = idx === stageIndex;
                      return (
                        <button
                          key={stage.id}
                          type="button"
                          onClick={() => {
                            setIsAutoPlaying(false);
                            setStageIndex(idx);
                          }}
                          aria-pressed={active}
                          className={`py-2 px-2 rounded-lg text-[11.5px] font-semibold border transition-colors ${
                            active
                              ? "bg-[#6D28D9] border-[#6D28D9] text-white shadow-xs"
                              : "bg-[#F8FAFC] border-[#CBD5E1] text-[#0F172A] hover:bg-[#F1F5F9]"
                          }`}
                        >
                          {stage.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Layered Digital Biometric ID (supporting navy contrast) & Customer Wallet */}
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div
                  className="rounded-xl p-4 text-white border border-[#312E81] shadow-md"
                  style={{
                    background: "linear-gradient(135deg, #0b1120 0%, #1e1b4b 50%, #4c1d95 100%)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#C4B5FD]">
                      Digital Biometric ID
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#10B981]/20 text-[#34D399] border border-[#10B981]/30">
                      Encrypted
                    </span>
                  </div>
                  <div className="font-mono text-[13px] font-bold tracking-wide text-white">
                    FP-BIO-••••-8F2A
                  </div>
                  <div className="text-[11.5px] text-[#CBD5E1] mt-1">
                    512-d AES-256-GCM vector credential
                  </div>
                </div>

                <div
                  className="rounded-xl p-4 text-white border border-[#7C3AED] shadow-md"
                  style={{
                    background: "linear-gradient(135deg, #4c1d95 0%, #6d28d9 55%, #7c3aed 100%)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#EDE9FE] inline-flex items-center gap-1.5">
                      <Wallet size={12} />
                      Illustrative Wallet
                    </span>
                  </div>
                  <div className="text-[20px] font-extrabold text-white tabular-nums leading-tight">
                    ₹2,500.00
                  </div>
                  <div className="text-[11.5px] text-[#EDE9FE] mt-1">
                    Sample simulated ledger balance
                  </div>
                </div>
              </div>

              <p className="mt-3 text-center text-[11.5px] text-[#475569]">
                Illustrative interface showcase · Browser camera permission is never requested on this page
              </p>
            </motion.div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
