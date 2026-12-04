"use client";

import React, { useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, Camera, CheckCircle2, Lock, ScanFace } from "lucide-react";
import { FACEPAY_EASE, Reveal, useSafeReducedMotion } from "./motion-primitives";

const ENROLLMENT_STAGES = [
  {
    id: "capture",
    stageNumber: "01",
    title: "Browser Camera & Quality Checks",
    headline: "Single-Face Capture Verification",
    summary:
      "Using a standard browser RGB webcam, FacePay verifies that a single face is cleanly framed with balanced lighting and sufficient image clarity before accepting enrollment frames.",
    icon: Camera,
    highlights: [
      { label: "Camera Input", value: "Standard Browser RGB" },
      { label: "Subject Check", value: "Single Face Isolation" },
      { label: "Quality Checks", value: "Focus & Lighting Validation" },
      { label: "Raw Frame Policy", value: "Never Saved to Storage" },
    ],
  },
  {
    id: "alignment",
    stageNumber: "02",
    title: "Landmark Alignment & Liveness",
    headline: "Consistent Spatial Alignment",
    summary:
      "Detected facial landmarks normalize eye and mouth positions into a uniform crop while passive liveness analysis evaluates frames for natural human presentation.",
    icon: ScanFace,
    highlights: [
      { label: "Face Detection", value: "SCRFD Bounding Box" },
      { label: "Pose Normalization", value: "Landmark Alignment" },
      { label: "Liveness Screening", value: "Passive Optical PAD" },
      { label: "Candidate Gate", value: "Duplicate Check Applied" },
    ],
  },
  {
    id: "encryption",
    stageNumber: "03",
    title: "Encrypted Biometric Template",
    headline: "AES-256-GCM Vector Protection",
    summary:
      "Accepted frames are transformed into a 512-dimensional ArcFace vector embedding, encrypted with AES-256-GCM at rest, and retained strictly until deleted by the user.",
    icon: Lock,
    highlights: [
      { label: "Representation", value: "512-d Unit Vector" },
      { label: "Encryption Cipher", value: "AES-256-GCM Vault" },
      { label: "Reversibility", value: "Non-Reversible Embedding" },
      { label: "User Control", value: "Self-Service Deletion" },
    ],
  },
];

export function EnrollmentPreview() {
  const reduced = useSafeReducedMotion();
  const [activeStage, setActiveStage] = useState(0);
  const current = ENROLLMENT_STAGES[activeStage];
  const CurrentIcon = current.icon;

  return (
    <section id="face-enrollment" className="py-20 sm:py-24 bg-[#F8FAFC] border-b border-[#E2E8F0]">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="text-center max-w-[720px] mx-auto mb-14">
            <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#0F766E] bg-white border border-[#B7E4DC] px-3.5 py-1 rounded-full mb-3.5">
              Face Enrollment
            </span>
            <h2 className="text-[30px] sm:text-[38px] font-extrabold text-[#0F172A] tracking-[-0.025em] leading-[1.15] mb-3.5">
              Privacy-First Browser Biometric Enrollment
            </h2>
            <p className="text-[15.5px] sm:text-[17px] text-[#475569] leading-[1.65]">
              No dedicated infrared scanners required. Customers enroll directly using their laptop or mobile webcam, with raw camera images discarded immediately.
            </p>
          </div>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left: Interactive Stage List */}
          <div className="lg:col-span-6 flex flex-col gap-3.5">
            {ENROLLMENT_STAGES.map((stage, idx) => {
              const Icon = stage.icon;
              const isSelected = activeStage === idx;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => setActiveStage(idx)}
                  aria-pressed={isSelected}
                  className={`text-left w-full rounded-2xl p-5 sm:p-6 border transition-all duration-200 flex items-start gap-4 ${
                    isSelected
                      ? "bg-white border-[#6D28D9] shadow-[0_6px_18px_rgba(109,40,217,0.1)]"
                      : "bg-white/75 border-[#E2E8F0] hover:bg-white hover:border-[#CBD5E1]"
                  }`}
                >
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                      isSelected
                        ? "bg-[#6D28D9] text-white"
                        : "bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569]"
                    }`}
                  >
                    <Icon size={20} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <span
                      className={`text-[11px] font-mono font-bold uppercase tracking-wider block mb-0.5 ${
                        isSelected ? "text-[#6D28D9]" : "text-[#64748B]"
                      }`}
                    >
                      Stage {stage.stageNumber}
                    </span>
                    <h3 className="text-[16.5px] font-bold text-[#0F172A] mb-1">
                      {stage.title}
                    </h3>
                    <p className="text-[13.5px] text-[#475569] leading-relaxed">
                      {stage.summary}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Structured Dark Navy Stage Card matching Digital Biometric ID UI */}
          <div className="lg:col-span-6 flex">
            <motion.div
              key={current.id}
              initial={reduced ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: FACEPAY_EASE }}
              className="w-full rounded-2xl p-6 sm:p-8 text-white border border-[#1E293B] shadow-lg flex flex-col justify-between gap-6"
              style={{
                background: "linear-gradient(145deg, #0b1120 0%, #1e1b4b 55%, #312e81 100%)",
              }}
            >
                <div className="grid gap-5">
                  <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/12">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-[#34D399]">
                        <CurrentIcon size={21} />
                      </div>
                      <div>
                        <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#A78BFA] block">
                          Stage {current.stageNumber} Architecture
                        </span>
                        <h3 className="text-[19px] font-bold text-white">
                          {current.headline}
                        </h3>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {current.highlights.map((item) => (
                      <div
                        key={item.label}
                        className="rounded-xl bg-white/6 border border-white/10 p-3.5"
                      >
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                          {item.label}
                        </div>
                        <div className="text-[13.5px] font-bold text-white mt-1">
                          {item.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl bg-[#10B981]/12 border border-[#10B981]/25 px-4 py-3 flex items-start gap-2.5 text-[12.5px] text-[#ECFDF5]">
                    <CheckCircle2 size={16} className="text-[#34D399] shrink-0 mt-0.5" />
                    <span>
                      Enrollment activates only after contact verification, explicit consent, and server-side checks complete.
                    </span>
                  </div>
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[12px] text-[#CBD5E1]">
                    Works on standard desktop &amp; mobile webcams
                  </span>
                  <Link
                    href="/register?role=user"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-[13.5px] font-semibold shadow-sm transition-colors"
                  >
                    <span>Start Customer Enrollment</span>
                    <ArrowRight size={15} />
                  </Link>
                </div>
              </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}
