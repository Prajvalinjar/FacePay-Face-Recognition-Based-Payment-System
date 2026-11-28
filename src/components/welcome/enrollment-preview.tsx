"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Camera, ScanFace, Lock, ChevronRight, ShieldCheck, CheckCircle2, ArrowRight } from "lucide-react";

const ENROLLMENT_STAGES = [
  {
    id: "detection",
    stageNumber: "01",
    title: "Camera Detection & Alignment",
    icon: Camera,
    headline: "Fast Single-Face Alignment & Validation",
    summary:
      "OpenCV YuNet lightweight CNN isolates the facial bounding box, verifying that exactly one face is present with optimal lighting, sharp focus, and neutral pitch.",
    specs: [
      { label: "Bounding Box", value: "320×320 Focus Guide" },
      { label: "Sharpness Filter", value: "Laplacian Variance > 65" },
      { label: "Lighting Tolerance", value: "Adaptive Histogram Equalization" },
      { label: "Face Isolation", value: "Single-Subject Validation" },
    ],
  },
  {
    id: "mapping",
    stageNumber: "02",
    title: "5-Point Landmark Normalization",
    icon: ScanFace,
    headline: "Geometric Landmark Normalization",
    summary:
      "Extracts 5 facial landmark anchors (left eye, right eye, nose tip, left mouth, right mouth) to warp the face into canonical 112×112 Euclidean coordinate space.",
    specs: [
      { label: "Alignment Transform", value: "Affine Similarity Matrix" },
      { label: "Target Resolution", value: "112 × 112 RGB Normalized" },
      { label: "Pose Variation", value: "Yaw ± 25°, Pitch ± 20°" },
      { label: "Processing Latency", value: "< 25ms Local Pipeline" },
    ],
  },
  {
    id: "template",
    stageNumber: "03",
    title: "ArcFace Embedding Generation",
    icon: Lock,
    headline: "512-D Hyperspherical Unit Vector Fusion",
    summary:
      "Deep convolutional backbone computes a 512-dimensional unit vector. Quality frames are synthesized via medoid centroid and encrypted with AES-256 for secure storage.",
    specs: [
      { label: "Vector Dimension", value: "512 Float32 Unit Vector" },
      { label: "Cipher Protection", value: "AES-256-GCM Storage" },
      { label: "Sample Fusion", value: "Medoid Centroid Aggregation" },
      { label: "Reversibility", value: "Mathematically Irreversible" },
    ],
  },
];

export function EnrollmentPreview() {
  const [activeStage, setActiveStage] = useState(0);
  const current = ENROLLMENT_STAGES[activeStage];

  return (
    <section id="face-enrollment" className="py-24 bg-white relative overflow-hidden border-b border-[#B7E4DC]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-[740px] mx-auto mb-16">
          <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#0F766E] bg-[#E6F7F4] border border-[#B7E4DC] px-4 py-1.5 rounded-full mb-4">
            Customer Journey
          </span>
          <h2 className="text-[32px] sm:text-[40px] font-extrabold text-[#111827] tracking-tight leading-tight mb-4">
            Biometric Face Enrollment Process
          </h2>
          <p className="text-[16px] sm:text-[18px] text-[#526579] leading-relaxed">
            A structured, privacy-preserving enrollment flow that takes under 30 seconds to build your secure mathematical template.
          </p>
        </div>

        {/* 2-Column Balanced Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          {/* Left Column: Stage Selector Tabs */}
          <div className="lg:col-span-7 flex flex-col gap-4">
            {ENROLLMENT_STAGES.map((stage, idx) => {
              const Icon = stage.icon;
              const isSelected = activeStage === idx;
              return (
                <div
                  key={stage.id}
                  onClick={() => setActiveStage(idx)}
                  className={`cursor-pointer rounded-2xl p-6 transition-all duration-200 border text-left ${
                    isSelected
                      ? "bg-[#F0FAF8] border-[#0D9488] shadow-sm -translate-y-0.5"
                      : "bg-white border-[#B7E4DC] hover:border-[#0D9488]/40 hover:bg-[#F0FAF8]/50"
                  }`}
                >
                  <div className="flex items-start gap-4">
                    <div
                      className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                        isSelected
                          ? "bg-[#0D9488] text-white"
                          : "bg-[#E6F7F4] text-[#0D9488]"
                      }`}
                    >
                      <Icon size={22} />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">
                          Stage {stage.stageNumber}
                        </span>
                        {isSelected && (
                          <span className="text-[11px] font-bold text-[#0D9488] bg-[#E6F7F4] border border-[#B7E4DC] px-2.5 py-0.5 rounded-full">
                            Active Specification
                          </span>
                        )}
                      </div>
                      <h3 className="text-[17px] font-bold text-[#111827] mb-1.5">
                        {stage.title}
                      </h3>
                      <p className="text-[13px] text-[#526579] leading-relaxed">
                        {stage.summary}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Direct CTA */}
            <div className="pt-2">
              <Link
                href="/register?role=user"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl font-bold text-[14px] text-white bg-[#0D9488] hover:bg-[#0F766E] shadow-sm transition-all"
              >
                <span>Launch Guided Enrollment</span>
                <ArrowRight size={16} />
              </Link>
            </div>
          </div>

          {/* Right Column: Active Specification Panel */}
          <div className="lg:col-span-5 flex flex-col justify-between bg-[#F0FAF8] rounded-3xl border border-[#B7E4DC] p-7 shadow-sm">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-[#B7E4DC] mb-6">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#0D9488] block">
                    Technical Specifications
                  </span>
                  <h4 className="text-[18px] font-bold text-[#111827]">
                    {current.headline}
                  </h4>
                </div>
                <div className="w-10 h-10 rounded-xl bg-[#E6F7F4] text-[#0D9488] flex items-center justify-center font-mono font-bold text-[14px]">
                  {current.stageNumber}
                </div>
              </div>

              {/* Specs Grid */}
              <div className="space-y-4 mb-6">
                {current.specs.map((item, sIdx) => (
                  <div
                    key={sIdx}
                    className="p-3.5 rounded-xl bg-white border border-[#B7E4DC] flex items-center justify-between"
                  >
                    <span className="text-[13px] font-medium text-[#64748B]">
                      {item.label}
                    </span>
                    <span className="text-[13px] font-bold text-[#111827] font-mono">
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Privacy Guarantee Callout */}
            <div className="p-4 rounded-2xl bg-white border border-[#B7E4DC] flex items-start gap-3">
              <ShieldCheck size={20} className="text-[#0D9488] shrink-0 mt-0.5" />
              <div className="text-[12px] leading-relaxed text-[#526579]">
                <strong className="text-[#111827] block font-semibold mb-0.5">
                  Privacy-First Architecture
                </strong>
                Camera frames are processed in-memory and immediately destroyed. Only irreversible mathematical embeddings are retained.
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
