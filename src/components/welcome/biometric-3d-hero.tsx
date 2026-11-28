"use client";

import React, { useState, useRef } from "react";
import Link from "next/link";
import {
  UserCheck,
  Store,
  ArrowRight,
  ArrowDown,
  ShieldCheck,
  CreditCard,
  Lock,
  Layers,
  ChevronRight,
  ScanFace,
  CheckCircle2,
  FileSpreadsheet,
  Info,
} from "lucide-react";

interface JourneyStep {
  id: string;
  stepNumber: string;
  shortLabel: string;
  tabLabel: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  panelTitle: string;
  description: string;
  ctaText: string;
  ctaHref: string;
  specs: { label: string; value: string }[];
}

const JOURNEY_STEPS: JourneyStep[] = [
  {
    id: "step-1",
    stepNumber: "01",
    shortLabel: "ENROLL",
    tabLabel: "Identity Enrollment",
    icon: UserCheck,
    panelTitle: "Step 1: Guided Biometric Template Enrollment",
    description:
      "A customer registers an account and completes webcam frame capture. High-quality facial crops are normalized into a canonical 512-dimensional vector embedding and stored securely under AES-256 cipher encryption.",
    ctaText: "Enroll Face as a User",
    ctaHref: "/register?role=user",
    specs: [
      { label: "Vector Dimension", value: "512-Float32 Unit Vector" },
      { label: "Alignment Engine", value: "5-Point Affine Landmark Mapping" },
      { label: "Template Protection", value: "AES-256-GCM Storage Cipher" },
      { label: "Quality Threshold", value: "Laplacian Variance Filtering" },
    ],
  },
  {
    id: "step-2",
    stepNumber: "02",
    shortLabel: "VERIFY",
    tabLabel: "Secure Verification",
    icon: ShieldCheck,
    panelTitle: "Step 2: Real-Time Liveness & 1:N Biometric Match",
    description:
      "At point-of-sale checkout, the customer looks at the terminal camera. The system validates physical human presence through optical liveness checks and evaluates cosine similarity against enrolled templates.",
    ctaText: "Explore POS Checkout",
    ctaHref: "/store/payments",
    specs: [
      { label: "Detection Engine", value: "YuNet CNN Bounding Box" },
      { label: "Liveness Guard", value: "MiniFASNet Optical Defense" },
      { label: "Decision Threshold", value: "Cosine Similarity >= 0.68" },
      { label: "Inference Latency", value: "Sub-150ms Total Pipeline" },
    ],
  },
  {
    id: "step-3",
    stepNumber: "03",
    shortLabel: "PAY",
    tabLabel: "Payment Confirmation",
    icon: CreditCard,
    panelTitle: "Step 3: Atomic Double-Entry Ledger Settlement",
    description:
      "Once biometric identity is verified, the authorized transaction is committed atomically to the double-entry accounting ledger with debit-and-credit parity and immutable audit logging.",
    ctaText: "View Security Architecture",
    ctaHref: "#security",
    specs: [
      { label: "Ledger Model", value: "Double-Entry ACID Parity" },
      { label: "Authorization", value: "1:N Biometric Match Confirmation" },
      { label: "Settlement Speed", value: "Instant Real-Time Settlement" },
      { label: "Audit Logging", value: "Timestamped Cryptographic Receipts" },
    ],
  },
];

const FEATURE_PILLS = [
  {
    name: "Face Recognition",
    icon: ScanFace,
    tooltip: "InsightFace SCRFD & ArcFace 512-dimensional Euclidean unit vector matching.",
  },
  {
    name: "Live Liveness Detection",
    icon: ShieldCheck,
    tooltip: "MiniFASNet presentation attack defense rejecting photos, masks, and screens.",
  },
  {
    name: "Secure Payment Ledger",
    icon: FileSpreadsheet,
    tooltip: "Double-entry accounting ledger ensuring debit/credit parity with zero discrepancy.",
  },
];

export function Biometric3DHero() {
  // CRITICAL SHARED STATE: Syncs Left Process Indicator and Right Payment Journey Panel
  const [selectedStep, setSelectedStep] = useState(0);

  // Identity Card subtle 3D mouse tilt state
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [isHoveredPill, setIsHoveredPill] = useState<number | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    // Maximum tilt of ±6 degrees
    const rotateX = ((y - centerY) / centerY) * -6;
    const rotateY = ((x - centerX) / centerX) * 6;
    setTilt({ x: rotateX, y: rotateY });
  }

  function handleMouseLeave() {
    setTilt({ x: 0, y: 0 });
  }

  function handleKeyDown(e: React.KeyboardEvent, index: number) {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const nextIndex = (index + 1) % JOURNEY_STEPS.length;
      setSelectedStep(nextIndex);
      tabRefs.current[nextIndex]?.focus();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prevIndex = (index - 1 + JOURNEY_STEPS.length) % JOURNEY_STEPS.length;
      setSelectedStep(prevIndex);
      tabRefs.current[prevIndex]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      setSelectedStep(0);
      tabRefs.current[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      const lastIndex = JOURNEY_STEPS.length - 1;
      setSelectedStep(lastIndex);
      tabRefs.current[lastIndex]?.focus();
    }
  }

  function handleExploreClick(e: React.MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    const target = document.querySelector("#how-it-works");
    if (target) {
      target.scrollIntoView({ behavior: "smooth" });
    }
  }

  const currentStep = JOURNEY_STEPS[selectedStep];
  const StepIcon = currentStep.icon;

  return (
    <section className="relative pt-32 pb-20 sm:pt-36 sm:pb-24 lg:pt-40 lg:pb-28 bg-[#F6FBFA] border-b border-[#D7EAE5] overflow-hidden">
      {/* Soft Ambient Background Glow */}
      <div
        aria-hidden="true"
        className="absolute top-0 right-1/4 w-[500px] h-[400px] bg-[radial-gradient(circle_at_center,rgba(94,234,212,0.14)_0%,transparent_70%)] pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="absolute bottom-0 left-10 w-[400px] h-[350px] bg-[radial-gradient(circle_at_center,rgba(13,148,136,0.08)_0%,transparent_70%)] pointer-events-none"
      />

      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-center">
          {/* ========================================================= */}
          {/* LEFT SIDE: Heading, Description, CTAs, Process & Card     */}
          {/* ========================================================= */}
          <div className="lg:col-span-6 flex flex-col justify-center text-left">
            {/* 1. Eyebrow Badge */}
            <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-[#E6F7F3] border border-[#D7EAE5] w-fit mb-6 shadow-sm">
              <span className="w-2 h-2 rounded-full bg-[#0D9488] shadow-[0_0_8px_#5EEAD4] animate-pulse" />
              <span className="text-[11px] sm:text-[12px] font-bold uppercase tracking-wider text-[#0F766E]">
                NEXT-GEN BIOMETRIC PAYMENT INFRASTRUCTURE
              </span>
            </div>

            {/* 2. Clamped Heading */}
            <h1
              className="font-extrabold text-[#102A2A] tracking-tight leading-[1.12] mb-6 text-balance"
              style={{ fontSize: "clamp(2.25rem, 4.5vw, 3.5rem)" }}
            >
              Your Face. Your Identity.{" "}
              <span className="text-[#0D9488]">Your Payment.</span>
            </h1>

            {/* 3. Description (Constrained Width) */}
            <p className="text-[16px] sm:text-[18px] text-[#526477] leading-relaxed mb-8 max-w-[580px]">
              Experience secure, contactless digital payments powered by facial biometric
              authentication, liveness detection and double-entry ledger technology. A simpler and
              smarter way to identify, authorize and pay.
            </p>

            {/* 4. Primary & Secondary Action Buttons */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 mb-4">
              <Link
                href="/register?role=user"
                className="group inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl font-bold text-[15px] text-white !text-white bg-[#0D9488] hover:bg-[#0F766E] shadow-sm hover:shadow-[0_6px_20px_rgba(13,148,136,0.3)] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] transition-all duration-200"
              >
                <UserCheck size={18} className="text-white !text-white" />
                <span className="text-white !text-white">Enroll Face as a User</span>
                <ArrowRight
                  size={16}
                  className="text-white !text-white transition-transform duration-200 group-hover:translate-x-1"
                />
              </Link>

              <Link
                href="/register?role=store"
                className="group inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl font-bold text-[15px] text-[#0F766E] bg-white border border-[#D7EAE5] hover:bg-[#E6F7F3] hover:text-[#0D9488] hover:border-[#0D9488]/50 shadow-sm hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] transition-all duration-200"
              >
                <Store size={18} className="text-[#0D9488]" />
                <span>Register Store POS Terminal</span>
              </Link>
            </div>

            {/* Explore FacePay Smooth Scroll Anchor */}
            <div className="mb-8">
              <a
                href="#how-it-works"
                onClick={handleExploreClick}
                className="inline-flex items-center gap-2 text-[14px] font-semibold text-[#0F766E] hover:text-[#0D9488] transition-colors group w-fit"
              >
                <span>Explore FacePay</span>
                <ArrowDown
                  size={15}
                  className="transition-transform duration-200 group-hover:translate-y-0.5 text-[#0D9488]"
                />
              </a>
            </div>

            {/* 5. Compact Horizontal Process Indicator (Synced with selectedStep) */}
            <div className="p-3 rounded-2xl bg-white border border-[#D7EAE5] shadow-sm max-w-[580px] mb-6">
              <div className="flex items-center justify-between relative">
                {JOURNEY_STEPS.map((step, idx) => {
                  const isActive = selectedStep === idx;
                  const isPassed = selectedStep > idx;
                  const Icon = step.icon;

                  return (
                    <React.Fragment key={step.id}>
                      {/* Step Button */}
                      <button
                        type="button"
                        onClick={() => setSelectedStep(idx)}
                        aria-label={`Select stage ${step.shortLabel}`}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-left transition-all duration-200 cursor-pointer ${
                          isActive
                            ? "bg-[#E6F7F3] text-[#0D9488] border border-[#0D9488]/40 shadow-xs"
                            : "text-[#526477] hover:text-[#102A2A] hover:bg-[#F6FBFA]"
                        }`}
                      >
                        <div
                          className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-bold transition-colors ${
                            isActive
                              ? "bg-[#0D9488] text-white"
                              : isPassed
                              ? "bg-[#E6F7F3] text-[#0D9488]"
                              : "bg-[#D7EAE5]/60 text-[#718096]"
                          }`}
                        >
                          <Icon size={13} />
                        </div>
                        <span className="text-[12px] font-bold tracking-wider">
                          {step.stepNumber} {step.shortLabel}
                        </span>
                      </button>

                      {/* Connecting Line between stages */}
                      {idx < JOURNEY_STEPS.length - 1 && (
                        <div
                          aria-hidden="true"
                          className={`flex-1 h-[2px] mx-2 rounded-full transition-colors duration-200 ${
                            selectedStep > idx ? "bg-[#0D9488]" : "bg-[#D7EAE5]"
                          }`}
                        />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>

            {/* 6. Feature Pills with Interactive Hover Reveal */}
            <div className="flex flex-wrap items-center gap-2.5 max-w-[580px] mb-8">
              {FEATURE_PILLS.map((pill, pIdx) => {
                const PillIcon = pill.icon;
                const isHovered = isHoveredPill === pIdx;
                return (
                  <div
                    key={pIdx}
                    onMouseEnter={() => setIsHoveredPill(pIdx)}
                    onMouseLeave={() => setIsHoveredPill(null)}
                    className="relative group"
                  >
                    <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#D7EAE5] text-[12px] font-semibold text-[#102A2A] shadow-2xs hover:border-[#0D9488]/40 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer">
                      <PillIcon size={14} className="text-[#0D9488]" />
                      <span>{pill.name}</span>
                    </div>

                    {/* Hover Detail Tooltip */}
                    {isHovered && (
                      <div className="absolute bottom-full left-0 mb-2 w-64 p-2.5 bg-[#102A2A] text-white text-[11px] leading-relaxed rounded-xl shadow-lg border border-[#0D9488]/30 z-30 animate-in fade-in-50 duration-150 pointer-events-none">
                        {pill.tooltip}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 7. Biometric Identity Card (Compact Layered Card with 3D Mouse Tilt) */}
            <div
              ref={cardRef}
              onMouseMove={handleMouseMove}
              onMouseLeave={handleMouseLeave}
              style={{
                transform: `perspective(600px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`,
                transition: tilt.x === 0 && tilt.y === 0 ? "transform 0.4s ease" : "none",
              }}
              className="max-w-[420px] rounded-2xl bg-white border border-[#D7EAE5] p-5 shadow-[0_4px_20px_-2px_rgba(16,42,42,0.06)] cursor-default select-none relative overflow-hidden group hover:border-[#0D9488]/40 transition-colors"
            >
              {/* Card Header */}
              <div className="flex items-center justify-between pb-3 border-b border-[#D7EAE5] mb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-[#E6F7F3] text-[#0D9488] flex items-center justify-center">
                    <ScanFace size={18} />
                  </div>
                  <div>
                    <span className="text-[12px] font-extrabold text-[#102A2A] tracking-tight block leading-none">
                      FacePay Pass
                    </span>
                    <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-[#0D9488]">
                      SECURE DIGITAL IDENTITY
                    </span>
                  </div>
                </div>

                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E6F7F3] text-[10px] font-bold text-[#0F766E] border border-[#0D9488]/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0D9488]" />
                  <span>Demo Card</span>
                </div>
              </div>

              {/* Card Meta Content (No face illustration, clean cryptographic details) */}
              <div className="grid grid-cols-2 gap-2 text-[11px] mb-3">
                <div className="p-2 rounded-lg bg-[#F6FBFA] border border-[#D7EAE5]/60">
                  <span className="text-[#718096] block text-[10px]">Identifier</span>
                  <span className="font-mono font-bold text-[#102A2A]">FP-512-VERIFIED</span>
                </div>
                <div className="p-2 rounded-lg bg-[#F6FBFA] border border-[#D7EAE5]/60">
                  <span className="text-[#718096] block text-[10px]">Encryption</span>
                  <span className="font-mono font-bold text-[#102A2A]">AES-256-GCM</span>
                </div>
              </div>

              {/* Card Footer Status */}
              <div className="flex items-center justify-between text-[11px] text-[#526477] pt-2 border-t border-[#D7EAE5]/60">
                <div className="flex items-center gap-1.5 text-[#0F766E] font-medium">
                  <Lock size={12} className="text-[#0D9488]" />
                  <span>Irreversible Mathematical Vector</span>
                </div>
                <span className="text-[10px] font-mono text-[#718096]">v2.4 Active</span>
              </div>
            </div>
          </div>

          {/* ========================================================= */}
          {/* RIGHT SIDE: Interactive FacePay Payment Journey Panel     */}
          {/* ========================================================= */}
          <div className="lg:col-span-6">
            <div className="bg-white rounded-3xl border border-[#D7EAE5] shadow-[0_8px_30px_rgba(16,42,42,0.06)] p-6 sm:p-8 flex flex-col">
              {/* Panel Top Header */}
              <div className="flex items-center justify-between pb-5 border-b border-[#D7EAE5] mb-6">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#E6F7F3] text-[#0D9488] flex items-center justify-center border border-[#0D9488]/20">
                    <Layers size={18} />
                  </div>
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#0D9488] block">
                      Product Architecture
                    </span>
                    <h3 className="text-[17px] font-bold text-[#102A2A] leading-none">
                      Payment Journey
                    </h3>
                  </div>
                </div>

                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F6FBFA] border border-[#D7EAE5] text-[11px] font-bold text-[#526477]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0D9488]" />
                  <span>Interactive Demo</span>
                </div>
              </div>

              {/* Accessible Tablist for Steps (Synced with selectedStep) */}
              <div
                role="tablist"
                aria-label="Payment Journey Steps"
                className="grid grid-cols-3 gap-2 p-1.5 rounded-2xl bg-[#F6FBFA] border border-[#D7EAE5] mb-6"
              >
                {JOURNEY_STEPS.map((step, idx) => {
                  const isSelected = selectedStep === idx;
                  const TabIcon = step.icon;
                  return (
                    <button
                      key={step.id}
                      ref={(el) => {
                        tabRefs.current[idx] = el;
                      }}
                      role="tab"
                      id={`journey-tab-${idx}`}
                      aria-selected={isSelected}
                      aria-controls={`journey-panel-${idx}`}
                      tabIndex={isSelected ? 0 : -1}
                      onClick={() => setSelectedStep(idx)}
                      onKeyDown={(e) => handleKeyDown(e, idx)}
                      className={`flex flex-col items-center sm:items-start p-2.5 sm:p-3 rounded-xl text-left transition-all duration-200 cursor-pointer ${
                        isSelected
                          ? "bg-white text-[#102A2A] shadow-sm border border-[#D7EAE5]"
                          : "text-[#526477] hover:text-[#102A2A] hover:bg-white/60"
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded transition-colors ${
                            isSelected
                              ? "bg-[#E6F7F3] text-[#0D9488]"
                              : "bg-[#D7EAE5]/60 text-[#718096]"
                          }`}
                        >
                          {step.stepNumber}
                        </span>
                        <TabIcon
                          size={15}
                          className={isSelected ? "text-[#0D9488]" : "text-[#718096]"}
                        />
                      </div>
                      <span className="text-[12px] sm:text-[13px] font-bold line-clamp-1">
                        {step.tabLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Selected Step Tab Panel */}
              <div
                role="tabpanel"
                id={`journey-panel-${selectedStep}`}
                aria-labelledby={`journey-tab-${selectedStep}`}
                className="flex flex-col animate-in fade-in-50 duration-200"
              >
                {/* Step Title Header */}
                <div className="flex items-start gap-4 mb-4">
                  <div className="w-12 h-12 rounded-2xl bg-[#E6F7F3] text-[#0D9488] flex items-center justify-center shrink-0 border border-[#0D9488]/20 shadow-xs">
                    <StepIcon size={24} />
                  </div>
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E] block mb-1">
                      Step {currentStep.stepNumber} of 03
                    </span>
                    <h4 className="text-[18px] sm:text-[20px] font-bold text-[#102A2A] leading-snug">
                      {currentStep.panelTitle}
                    </h4>
                  </div>
                </div>

                {/* Description */}
                <p className="text-[14px] text-[#526477] leading-relaxed mb-6">
                  {currentStep.description}
                </p>

                {/* Verified Technical Process Specifications Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6 p-4 rounded-2xl bg-[#F6FBFA] border border-[#D7EAE5]">
                  {currentStep.specs.map((spec, sIdx) => (
                    <div key={sIdx} className="flex flex-col">
                      <span className="text-[11px] font-semibold text-[#718096] mb-0.5">
                        {spec.label}
                      </span>
                      <span className="text-[13px] font-bold text-[#102A2A] font-mono">
                        {spec.value}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Interactive Footer Navigation with Sync */}
                <div className="flex items-center justify-between pt-4 border-t border-[#D7EAE5]">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={selectedStep === 0}
                      onClick={() => setSelectedStep((prev) => Math.max(0, prev - 1))}
                      className="px-3 py-1.5 rounded-lg text-[13px] font-semibold border border-[#D7EAE5] text-[#102A2A] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[#F6FBFA] transition-colors"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={selectedStep === JOURNEY_STEPS.length - 1}
                      onClick={() =>
                        setSelectedStep((prev) =>
                          Math.min(JOURNEY_STEPS.length - 1, prev + 1)
                        )
                      }
                      className="px-3 py-1.5 rounded-lg text-[13px] font-semibold bg-[#0D9488] text-white disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[#0F766E] transition-colors shadow-xs"
                    >
                      Next Step
                    </button>
                  </div>

                  <Link
                    href={currentStep.ctaHref}
                    className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#0D9488] hover:text-[#0F766E] transition-colors"
                  >
                    <span>{currentStep.ctaText}</span>
                    <ChevronRight size={14} />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
