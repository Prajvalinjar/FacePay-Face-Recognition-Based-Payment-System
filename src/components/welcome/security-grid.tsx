"use client";

import React from "react";
import { ShieldCheck, Eye, Lock, CheckCircle2, FileSpreadsheet, Shield, Server } from "lucide-react";

interface SecurityPillar {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  tag: string;
  description: string;
  implementationDetail: string;
}

const SECURITY_PILLARS: SecurityPillar[] = [
  {
    icon: Eye,
    title: "Facial Biometric Authentication",
    tag: "YuNet + ArcFace",
    description:
      "OpenCV YuNet performs face isolation, affine landmark normalization, and ArcFace computes a 512-dimensional Euclidean unit vector.",
    implementationDetail: "Calibrated cosine similarity (threshold >= 0.68) verifies customer identity against enrolled vectors.",
  },
  {
    icon: ShieldCheck,
    title: "Liveness & Presentation-Attack Defense",
    tag: "Optical Heuristics",
    description:
      "Real-time optical frequency and specular highlight analysis detects and rejects static paper photos, tablet screens, and replay attempts.",
    implementationDetail: "Evaluates Laplacian sharpness variance and optical distribution before admitting frames to inference.",
  },
  {
    icon: Lock,
    title: "Encrypted Biometric Template Protection",
    tag: "AES-256 Storage",
    description:
      "Extracted 512-d embeddings are encrypted with AES-256 cipher storage. These mathematical vectors cannot be reversed to recreate the original face.",
    implementationDetail: "Camera frames are processed strictly in-memory and discarded immediately after template extraction.",
  },
  {
    icon: CheckCircle2,
    title: "Secure Transaction Processing",
    tag: "Authorization Control",
    description:
      "Payments require explicit merchant initiation, biometric customer confirmation, and backend transaction validation before settlement.",
    implementationDetail: "Strict fail-closed safety policy guarantees zero wallet balance debit on unverified or unknown matches.",
  },
  {
    icon: FileSpreadsheet,
    title: "Double-Entry Ledger Records",
    tag: "Atomic Accounting",
    description:
      "All transactions execute through an ACID double-entry ledger with debit-and-credit parity, maintaining complete auditability.",
    implementationDetail: "Customer debits and merchant credits commit simultaneously with permanent timestamps and auditable receipts.",
  },
];

export function SecurityGrid() {
  return (
    <section id="security" className="py-24 bg-white relative overflow-hidden border-b border-[#B7E4DC]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-[760px] mx-auto mb-16">
          <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#0F766E] bg-[#E6F7F4] border border-[#B7E4DC] px-4 py-1.5 rounded-full mb-4">
            Security & Privacy
          </span>
          <h2 className="text-[32px] sm:text-[40px] font-extrabold text-[#111827] tracking-tight leading-tight mb-4">
            Security at the Core of Every Payment
          </h2>
          <p className="text-[16px] sm:text-[18px] text-[#526579] leading-relaxed">
            FacePay integrates biometric verification, liveness defense, template encryption, and double-entry financial ledger accounting into a cohesive, verified platform.
          </p>
        </div>

        {/* Two-Column: Explanation + Structured Feature Panel */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Left Column: High-Level Architecture Explanation */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            <div className="bg-[#F0FAF8] rounded-3xl p-7 sm:p-8 border border-[#B7E4DC] shadow-sm">
              <div className="w-12 h-12 rounded-2xl bg-[#E6F7F4] text-[#0D9488] flex items-center justify-center mb-6 border border-[#B7E4DC]">
                <Shield size={24} />
              </div>
              <h3 className="text-[22px] font-bold text-[#111827] mb-3 leading-snug">
                Privacy-Preserving Verification Principles
              </h3>
              <p className="text-[14px] text-[#526579] leading-relaxed mb-6">
                Unlike legacy systems that rely on susceptible passwords, physical cards, or magnetic stripes, FacePay authenticates users using irrecoverable mathematical vectors with zero raw photo retention.
              </p>

              <div className="space-y-4 pt-5 border-t border-[#B7E4DC]">
                <div className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#E6F7F4] text-[#0D9488] flex items-center justify-center shrink-0 mt-0.5">
                    <CheckCircle2 size={13} />
                  </div>
                  <div className="text-[13px] text-[#111827]">
                    <strong>Local Microservice Inference:</strong> Biometric models run directly within the backend FastAPI microservice.
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#E6F7F4] text-[#0D9488] flex items-center justify-center shrink-0 mt-0.5">
                    <CheckCircle2 size={13} />
                  </div>
                  <div className="text-[13px] text-[#111827]">
                    <strong>Zero Raw Image Retention:</strong> Captured frames are destroyed in RAM immediately following vector extraction.
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#E6F7F4] text-[#0D9488] flex items-center justify-center shrink-0 mt-0.5">
                    <CheckCircle2 size={13} />
                  </div>
                  <div className="text-[13px] text-[#111827]">
                    <strong>Strict Fail-Closed Policy:</strong> Any vector matching score below the 0.68 threshold instantly aborts checkout.
                  </div>
                </div>
              </div>
            </div>

            {/* Architecture Callout */}
            <div className="p-5 rounded-2xl bg-[#E6F7F4]/60 border border-[#B7E4DC] flex items-center gap-4">
              <Server size={22} className="text-[#0D9488] shrink-0" />
              <div className="text-[12px] text-[#0F766E] leading-relaxed">
                <strong>Verified Codebase Implementation:</strong> Every security feature described corresponds directly to the active OpenCV, ArcFace, and SQLite/PostgreSQL ledger pipelines in this repository.
              </div>
            </div>
          </div>

          {/* Right Column: Structured Feature Panel */}
          <div className="lg:col-span-7 flex flex-col gap-4">
            {SECURITY_PILLARS.map((pillar, idx) => {
              const Icon = pillar.icon;
              return (
                <div
                  key={idx}
                  className="bg-[#F0FAF8] rounded-2xl p-6 border border-[#B7E4DC] shadow-sm hover:border-[#0D9488] hover:bg-white transition-all duration-200"
                >
                  <div className="flex items-start gap-4">
                    <div className="w-11 h-11 rounded-xl bg-[#E6F7F4] text-[#0D9488] border border-[#B7E4DC] flex items-center justify-center shrink-0">
                      <Icon size={20} />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between mb-1">
                        <h4 className="text-[16px] font-bold text-[#111827]">
                          {pillar.title}
                        </h4>
                        <span className="text-[11px] font-mono font-bold text-[#0F766E] bg-[#E6F7F4] border border-[#B7E4DC] px-2 py-0.5 rounded-md">
                          {pillar.tag}
                        </span>
                      </div>
                      <p className="text-[13px] text-[#526579] leading-relaxed mb-2">
                        {pillar.description}
                      </p>
                      <div className="text-[12px] font-medium text-[#111827] bg-white p-2.5 rounded-lg border border-[#B7E4DC]">
                        <span className="text-[#0D9488] font-bold mr-1">Implementation:</span>
                        {pillar.implementationDetail}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
