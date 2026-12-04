"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { CheckCircle2, ChevronRight, Lock, ScanFace, ShieldAlert, Store } from "lucide-react";
import { Reveal, useSafeReducedMotion } from "./motion-primitives";

const PROCESSING_LABELS = [
  "Aligning face guide…",
  "Running passive liveness check…",
  "Comparing encrypted vector…",
] as const;

export function IdentificationPreview() {
  const reduced = useSafeReducedMotion();
  const [simulatedScore, setSimulatedScore] = useState(0.72);
  const [phaseIdx, setPhaseIdx] = useState(0);

  // Reflects FacePay's calibrated baseline cutoff in config (`BIOMETRIC_MATCH_THRESHOLD = 0.38`)
  const threshold = 0.38;
  const isMatch = simulatedScore >= threshold;

  useEffect(() => {
    if (reduced) return;
    const timer = window.setInterval(() => {
      setPhaseIdx((prev) => (prev + 1) % PROCESSING_LABELS.length);
    }, 2400);
    return () => window.clearInterval(timer);
  }, [reduced]);

  return (
    <section id="identification" className="py-20 sm:py-24 bg-white border-b border-[#E2E8F0]">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="text-center max-w-[740px] mx-auto mb-14">
            <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#5B21B6] bg-[#F5F3FF] border border-[#DDD6FE] px-3.5 py-1 rounded-full mb-3.5">
              Biometric Identification
            </span>
            <h2 className="text-[30px] sm:text-[38px] font-extrabold text-[#0F172A] tracking-[-0.025em] leading-[1.15] mb-3.5">
              Real-Time Verification &amp; Matching Logic
            </h2>
            <p className="text-[15.5px] sm:text-[17px] text-[#475569] leading-[1.65]">
              At checkout, FacePay isolates the customer’s face, evaluates passive presentation attack cues, and compares a probe embedding against stored encrypted templates.
            </p>
          </div>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left Column: Pipeline Stages */}
          <div className="lg:col-span-6 flex flex-col gap-4">
            <div className="rounded-2xl bg-white border border-[#E2E8F0] p-5 shadow-xs flex items-start gap-4">
              <div className="w-10 h-10 rounded-xl bg-[#F0FAF8] border border-[#B7E4DC] text-[#0D9488] flex items-center justify-center shrink-0 font-mono font-bold text-[14px]">
                01
              </div>
              <div>
                <h3 className="text-[16px] font-bold text-[#0F172A] mb-1">
                  SCRFD Detection &amp; Passive Liveness Screening
                </h3>
                <p className="text-[13.5px] text-[#475569] leading-relaxed">
                  Single-face crops from the browser camera pass through MiniFASNet passive anti-spoofing and quality filters before biometric comparison runs.
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-[#E2E8F0] p-5 shadow-xs flex items-start gap-4">
              <div className="w-10 h-10 rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] text-[#7C3AED] flex items-center justify-center shrink-0 font-mono font-bold text-[14px]">
                02
              </div>
              <div>
                <h3 className="text-[16px] font-bold text-[#0F172A] mb-1">
                  ArcFace 512-Dimensional Vector Extraction
                </h3>
                <p className="text-[13.5px] text-[#475569] leading-relaxed">
                  An aligned face is mapped into an L2-normalized embedding vector and compared via cosine similarity—without keeping raw video frames on disk.
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-[#E2E8F0] p-5 shadow-xs flex items-start gap-4">
              <div className="w-10 h-10 rounded-xl bg-[#F1F5F9] border border-[#CBD5E1] text-[#0F172A] flex items-center justify-center shrink-0 font-mono font-bold text-[14px]">
                03
              </div>
              <div>
                <h3 className="text-[16px] font-bold text-[#0F172A] mb-1">
                  Fail-Closed Decision &amp; Explicit Confirmation
                </h3>
                <p className="text-[13.5px] text-[#475569] leading-relaxed">
                  Unknown faces or ambiguous matches fail closed with zero wallet debit. Recognized customers enter an explicit confirmation step before funds move.
                </p>
              </div>
            </div>

            <div className="pt-1">
              <Link
                href="/store/payments"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl font-semibold text-[14px] text-[#0F766E] bg-white border border-[#0F766E]/35 hover:bg-[#F0FAF8] hover:border-[#0F766E] shadow-xs transition-colors"
              >
                <Store size={17} className="text-[#0F766E]" />
                <span>Open Store POS Workspace</span>
                <ChevronRight size={15} />
              </Link>
            </div>
          </div>

          {/* Right Column: Interactive Verification Simulation Card */}
          <div className="lg:col-span-6">
            <div className="rounded-2xl bg-white border border-[#E2E8F0] p-6 sm:p-7 shadow-sm grid gap-5">
              {/* Top Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E2E8F0]">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#6D28D9] block">
                    Illustrative Simulation · Not Live Recognition
                  </span>
                  <h3 className="text-[18px] font-bold text-[#0F172A]">
                    Explore Matching Threshold Behavior
                  </h3>
                </div>
                <span
                  data-testid="identification-sim-status"
                  className={`px-3 py-1 rounded-full text-[11.5px] font-bold inline-flex items-center gap-1.5 border ${
                    isMatch
                      ? "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]"
                      : "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]"
                  }`}
                >
                  {isMatch ? <CheckCircle2 size={13} /> : <ShieldAlert size={13} />}
                  <span>{isMatch ? "MATCHED (ELIGIBLE FOR CONFIRM)" : "UNKNOWN_USER (FAILED CLOSED)"}</span>
                </span>
              </div>

              {/* Animated Face Verification Graphic */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center rounded-xl bg-[#0B1120] p-4 border border-[#1E293B]">
                <div className="sm:col-span-5 relative flex items-center justify-center h-36 rounded-lg bg-[#0F172A] border border-white/10 overflow-hidden">
                  <svg viewBox="0 0 110 130" className="w-24 h-28" fill="none" aria-hidden="true">
                    <path
                      d="M10 30V14a6 6 0 0 1 6-6h16M78 8h16a6 6 0 0 1 6 6v16M100 100v16a6 6 0 0 1-6 6H78M32 122H16a6 6 0 0 1-6-6v-16"
                      stroke={isMatch ? "#10B981" : "#F87171"}
                      strokeWidth="2.6"
                      strokeLinecap="round"
                    />
                    <ellipse
                      cx="55"
                      cy="65"
                      rx="28"
                      ry="38"
                      stroke="rgba(226,232,240,0.65)"
                      strokeWidth="1.6"
                    />
                    <circle cx="44" cy="56" r="2" fill="#A78BFA" />
                    <circle cx="66" cy="56" r="2" fill="#A78BFA" />
                    <circle cx="55" cy="68" r="2" fill="#34D399" />
                    <circle cx="47" cy="80" r="1.8" fill="#A78BFA" />
                    <circle cx="63" cy="80" r="1.8" fill="#A78BFA" />
                  </svg>
                  {!reduced && (
                    <motion.div
                      aria-hidden="true"
                      className="absolute left-3 right-3 h-[2px] rounded-full bg-[#34D399]"
                      animate={{ top: ["22%", "76%", "22%"] }}
                      transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
                    />
                  )}
                </div>

                <div className="sm:col-span-7 text-white grid gap-2.5">
                  <div className="inline-flex items-center gap-2 text-[12px] font-semibold text-[#CBD5E1]">
                    <ScanFace size={15} className="text-[#34D399]" />
                    <span>{PROCESSING_LABELS[phaseIdx]}</span>
                  </div>
                  <div className="rounded-lg bg-white/6 border border-white/10 p-3 grid gap-1.5 text-[12px]">
                    <div className="flex justify-between">
                      <span className="text-[#94A3B8]">Illustrative Cosine Score</span>
                      <span className="font-mono font-bold text-white">{simulatedScore.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#94A3B8]">Configured Baseline Cutoff</span>
                      <span className="font-mono font-semibold text-[#A78BFA]">{threshold.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#94A3B8]">Wallet Debit Guard</span>
                      <span className="font-semibold text-[#34D399]">
                        {isMatch ? "Requires User Confirm" : "Blocked (0 Debit)"}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Similarity Slider Bar */}
              <div className="grid gap-2">
                <div className="flex items-center justify-between text-[13px] font-semibold">
                  <span className="text-[#475569]">Illustrative Similarity Score:</span>
                  <span className="font-mono font-bold text-[#0F172A]">
                    {(simulatedScore * 100).toFixed(0)}% ({simulatedScore.toFixed(2)})
                  </span>
                </div>

                <div className="w-full h-3 bg-[#E2E8F0] rounded-full overflow-hidden relative">
                  <div
                    className="absolute top-0 bottom-0 w-[2px] bg-[#0F172A] z-10"
                    style={{ left: `${threshold * 100}%` }}
                    title={`Threshold ${threshold}`}
                  />
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      isMatch ? "bg-[#0D9488]" : "bg-[#DC2626]"
                    }`}
                    style={{ width: `${Math.min(100, simulatedScore * 100)}%` }}
                  />
                </div>

                <div className="flex justify-between text-[11px] text-[#64748B] font-mono">
                  <span>0.10 (Different Face)</span>
                  <span className="font-bold text-[#0F172A]">Cutoff: 0.38</span>
                  <span>0.95 (Strong Match)</span>
                </div>
              </div>

              <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-4">
                <label
                  htmlFor="explore-matching-slider"
                  className="text-[12.5px] font-bold text-[#0F172A] block mb-2"
                >
                  Explore Matching: adjust illustrative score to preview decision threshold
                </label>
                <input
                  id="explore-matching-slider"
                  type="range"
                  min="0.10"
                  max="0.95"
                  step="0.01"
                  value={simulatedScore}
                  onChange={(e) => setSimulatedScore(parseFloat(e.target.value))}
                  aria-label="Illustrative biometric similarity score slider"
                  className="w-full accent-[#7C3AED] cursor-pointer"
                />
                <div className="mt-2.5 flex items-center gap-2 text-[11.5px] text-[#64748B]">
                  <Lock size={13} className="text-[#7C3AED] shrink-0" />
                  <span>
                    Educational simulation only—actual recognition and margin checks execute server-side in FastAPI.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
