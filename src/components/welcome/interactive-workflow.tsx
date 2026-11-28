"use client";

import React from "react";
import { UserCheck, ShieldCheck, CreditCard, CheckCircle2 } from "lucide-react";

interface WorkflowStep {
  number: string;
  stepLabel: string;
  title: string;
  eyebrow: string;
  description: string;
  points: string[];
  icon: React.ComponentType<{ size?: number; className?: string }>;
}

const STEPS: WorkflowStep[] = [
  {
    number: "01",
    stepLabel: "Step 01",
    title: "Enroll Your Face",
    eyebrow: "Account & Biometrics",
    description:
      "Register a customer account, complete the guided webcam face capture, and create your 512-dimensional biometric identity vector.",
    points: [
      "Create a customer account",
      "Complete guided face enrollment",
      "Set up your biometric identity",
    ],
    icon: UserCheck,
  },
  {
    number: "02",
    stepLabel: "Step 02",
    title: "Verify Your Identity",
    eyebrow: "Biometrics & Liveness",
    description:
      "Look into the terminal camera. Real-time liveness analysis checks for physical presence while ArcFace similarity matches your face against enrolled templates.",
    points: [
      "Face recognition",
      "Liveness detection",
      "Secure identity verification",
    ],
    icon: ShieldCheck,
  },
  {
    number: "03",
    stepLabel: "Step 03",
    title: "Complete Your Payment",
    eyebrow: "Ledger Settlement",
    description:
      "The merchant initiates the charge, the system confirms biometric verification, and funds are atomically settled and recorded in the double-entry ledger.",
    points: [
      "Initiate a payment",
      "Verify the transaction",
      "Update the payment ledger",
    ],
    icon: CreditCard,
  },
];

export function InteractiveWorkflow() {
  return (
    <section id="how-it-works" className="py-24 bg-white relative overflow-hidden border-b border-[#B7E4DC]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-[740px] mx-auto mb-16">
          <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#0F766E] bg-[#E6F7F4] border border-[#B7E4DC] px-4 py-1.5 rounded-full mb-4">
            Payment Lifecycle
          </span>
          <h2 className="text-[32px] sm:text-[40px] font-extrabold text-[#111827] tracking-tight leading-tight mb-4">
            How FacePay Works
          </h2>
          <p className="text-[16px] sm:text-[18px] text-[#526579] leading-relaxed">
            Three simple, verified steps to execute seamless and secure biometric transactions.
          </p>
        </div>

        {/* 3 Equal-Height Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-stretch">
          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.number}
                className="bg-[#F0FAF8] rounded-2xl p-8 border border-[#B7E4DC] shadow-sm hover:shadow-md hover:border-[#0D9488] hover:bg-white hover:-translate-y-1 transition-all duration-200 flex flex-col justify-between h-full group"
              >
                <div>
                  {/* Step Header: Badge & Number */}
                  <div className="flex items-center justify-between mb-6">
                    <span className="text-[11px] font-bold tracking-wider uppercase text-[#0F766E] bg-[#E6F7F4] px-3 py-1 rounded-full border border-[#B7E4DC]">
                      {step.stepLabel}
                    </span>
                    <span className="font-mono text-[22px] font-extrabold text-[#111827]/25">
                      {step.number}
                    </span>
                  </div>

                  {/* Icon Container */}
                  <div className="w-14 h-14 rounded-2xl bg-[#E6F7F4] text-[#0D9488] border border-[#B7E4DC] flex items-center justify-center mb-6 shadow-sm group-hover:scale-105 transition-transform duration-200">
                    <Icon size={26} />
                  </div>

                  {/* Title & Description */}
                  <h3 className="text-[20px] font-bold text-[#111827] mb-3 leading-snug">
                    {step.title}
                  </h3>
                  <p className="text-[14px] text-[#526579] leading-relaxed mb-6">
                    {step.description}
                  </p>
                </div>

                {/* Bullet Points */}
                <ul className="space-y-2.5 pt-4 border-t border-[#B7E4DC]">
                  {step.points.map((pt, pIdx) => (
                    <li key={pIdx} className="flex items-start gap-2.5 text-[13px] text-[#111827] font-medium">
                      <CheckCircle2
                        size={16}
                        className="shrink-0 mt-0.5 text-[#0D9488]"
                      />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
