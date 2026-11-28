"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Store, ChevronRight, Zap, Lock } from "lucide-react";

export function IdentificationPreview() {
  const [simulatedScore, setSimulatedScore] = useState(0.84);
  const threshold = 0.68;
  const isMatch = simulatedScore >= threshold;

  return (
    <section id="identification" className="py-24 bg-[#F8FAFC] relative overflow-hidden border-b border-[#E2E8F0]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-[740px] mx-auto mb-16">
          <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#0F766E] bg-[#E6F7F5] border border-[#0D9488]/30 px-4 py-1.5 rounded-full mb-4">
            Point-of-Sale Checkout
          </span>
          <h2 className="text-[32px] sm:text-[40px] font-extrabold text-[#111827] tracking-tight leading-tight mb-4">
            1:N Biometric Identification Pipeline
          </h2>
          <p className="text-[16px] sm:text-[18px] text-[#64748B] leading-relaxed">
            When a customer approaches a merchant terminal, FacePay isolates the face, extracts a normalized probe embedding, and performs high-speed cosine vector comparison.
          </p>
        </div>

        {/* Interactive Simulation Dashboard */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          {/* Left Column: Visual Pipeline Explanation */}
          <div className="lg:col-span-6 flex flex-col gap-5">
            <div className="flex items-start gap-4 p-5 rounded-2xl bg-white border border-[#E2E8F0] shadow-sm">
              <div className="w-10 h-10 rounded-xl bg-[#E6F7F5] text-[#0D9488] flex items-center justify-center shrink-0 font-bold font-mono text-[14px]">
                01
              </div>
              <div>
                <h3 className="text-[16px] font-bold text-[#111827] mb-1">
                  YuNet Face Isolation & Liveness Verification
                </h3>
                <p className="text-[14px] text-[#64748B] leading-relaxed">
                  Single-camera input verifies optical focus and motion heuristics, rejecting static paper prints, tablet screens, and replay presentations in under 40ms.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-4 p-5 rounded-2xl bg-white border border-[#E2E8F0] shadow-sm">
              <div className="w-10 h-10 rounded-xl bg-[#E6F7F5] text-[#0D9488] flex items-center justify-center shrink-0 font-bold font-mono text-[14px]">
                02
              </div>
              <div>
                <h3 className="text-[16px] font-bold text-[#111827] mb-1">
                  ArcFace Deep Inference Vectorization
                </h3>
                <p className="text-[14px] text-[#64748B] leading-relaxed">
                  The deep neural backbone computes a 512-dimensional L2-normalized unit vector representing the unique hyperspherical manifold of the face.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-4 p-5 rounded-2xl bg-white border border-[#E2E8F0] shadow-sm">
              <div className="w-10 h-10 rounded-xl bg-[#E6F7F5] text-[#0F766E] flex items-center justify-center shrink-0 font-bold font-mono text-[14px]">
                03
              </div>
              <div>
                <h3 className="text-[16px] font-bold text-[#111827] mb-1">
                  Calibrated Cosine Similarity Matching
                </h3>
                <p className="text-[14px] text-[#64748B] leading-relaxed">
                  Computes dot products against encrypted database templates. Scores at or above the 0.68 threshold trigger instant settlement. Anything below fails closed.
                </p>
              </div>
            </div>

            {/* Link to POS Terminal Workspace */}
            <div className="pt-2">
              <Link
                href="/store/payments"
                className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-xl font-bold text-[14px] text-[#111827] border border-[#E2E8F0] bg-white hover:bg-[#E6F7F5] hover:border-[#0D9488]/40 hover:text-[#0D9488] shadow-sm transition-all"
              >
                <Store size={18} className="text-[#0D9488]" />
                <span>Experience POS Terminal Workspace</span>
                <ChevronRight size={16} />
              </Link>
            </div>
          </div>

          {/* Right Column: Interactive Matching Metric Simulator */}
          <div className="lg:col-span-6">
            <div className="rounded-3xl bg-white border border-[#E2E8F0] p-7 shadow-sm flex flex-col gap-6">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4">
                <div>
                  <span className="text-[11px] font-bold text-[#0D9488] uppercase tracking-wider block">
                    Interactive Inference Demo
                  </span>
                  <h4 className="text-[18px] font-bold text-[#111827]">
                    Vector Similarity Score
                  </h4>
                </div>
                <div
                  className={`px-3 py-1 rounded-full text-[12px] font-bold flex items-center gap-1.5 ${
                    isMatch
                      ? "bg-[#E6F7F5] text-[#0F766E] border border-[#0D9488]/30"
                      : "bg-[#FEF2F2] text-[#DC2626] border border-[#EF4444]/30"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-current" />
                  <span>{isMatch ? "USER IDENTIFIED (MATCH)" : "UNKNOWN (FAILED CLOSED)"}</span>
                </div>
              </div>

              {/* Similarity Meter Progress Bar */}
              <div>
                <div className="flex items-center justify-between text-[13px] font-semibold mb-2">
                  <span className="text-[#64748B]">Cosine Similarity Score:</span>
                  <span className="font-mono font-bold text-[16px] text-[#111827]">
                    {(simulatedScore * 100).toFixed(1)}% ({simulatedScore.toFixed(3)})
                  </span>
                </div>
                <div className="w-full h-3 bg-[#E2E8F0] rounded-full overflow-hidden relative">
                  {/* Calibrated threshold marker at 68% */}
                  <div
                    className="absolute top-0 bottom-0 w-[2px] bg-[#111827] z-10"
                    style={{ left: `${threshold * 100}%` }}
                    title="Decision Threshold: 0.68"
                  />
                  <div
                    className={`h-full rounded-full transition-all duration-200 ${
                      isMatch
                        ? "bg-[#0D9488]"
                        : "bg-[#DC2626]"
                    }`}
                    style={{ width: `${Math.min(100, simulatedScore * 100)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-[#64748B] mt-1.5 font-mono">
                  <span>0.00 (Orthogonal)</span>
                  <span className="font-bold text-[#111827]">Threshold: 0.68</span>
                  <span>1.00 (Collinear)</span>
                </div>
              </div>

              {/* Interactive Test Slider */}
              <div className="bg-[#F8FAFC] rounded-2xl p-4 border border-[#E2E8F0]">
                <label className="text-[12px] font-bold text-[#111827] block mb-2">
                  Test Scoring Sensitivity (Drag to test fail-closed behavior):
                </label>
                <input
                  type="range"
                  min="0.30"
                  max="0.98"
                  step="0.01"
                  value={simulatedScore}
                  onChange={(e) => setSimulatedScore(parseFloat(e.target.value))}
                  className="w-full accent-[#0D9488] cursor-pointer"
                  aria-label="Simulated cosine similarity score"
                />
              </div>

              {/* Performance & Safety Proof Points */}
              <div className="grid grid-cols-2 gap-3 text-[12px]">
                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center gap-2 text-[#111827]">
                  <Zap size={16} className="text-[#0D9488]" />
                  <span>Sub-150ms Total Pipeline</span>
                </div>
                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center gap-2 text-[#111827]">
                  <Lock size={16} className="text-[#0F766E]" />
                  <span>Zero Balance Debit on Unknown</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
