"use client";

import React, { useState } from "react";
import { Plus, Minus } from "lucide-react";

interface FAQItem {
  question: string;
  answer: string;
}

const FAQS: FAQItem[] = [
  {
    question: "What is FacePay?",
    answer:
      "FacePay is a biometric digital payment platform enabling contactless transactions through facial recognition. It replaces physical cards, PIN pads, and mobile QR codes by matching customer faces against secure 512-dimensional biometric templates and settling payments via an atomic double-entry ledger.",
  },
  {
    question: "How does face enrollment work?",
    answer:
      "A customer registers an account and completes the guided browser webcam capture. The system checks lighting and Laplacian sharpness, extracts 5 facial landmarks using OpenCV YuNet, synthesizes quality frames into a 512-dimensional ArcFace unit vector, and encrypts the vector with AES-256 for secure storage. Raw video frames are discarded immediately from memory.",
  },
  {
    question: "How does FacePay verify a user's identity?",
    answer:
      "At a store checkout terminal, the camera captures the customer's face, aligns landmarks, extracts a 512-d probe embedding, and performs 1:N cosine similarity comparison against enrolled templates. If the similarity score meets or exceeds the calibrated threshold (>= 0.68), identity is verified. If the score is below 0.68, the system strictly fails closed with zero balance debit.",
  },
  {
    question: "What is liveness detection?",
    answer:
      "Liveness detection evaluates optical quality, FFT frequency distribution, and specular reflection to verify that a live human is physically present in front of the camera, preventing presentation attacks using printed photos, video loops, or smartphone screen replays.",
  },
  {
    question: "How do store owners accept payments?",
    answer:
      "A merchant creates a payment request on their Store Owner POS interface by specifying the amount. The customer faces the terminal camera to verify identity. Once the biometric match and sufficient balance are confirmed, the backend executes the transfer touch-free, triggers an instant audio chime, and updates the double-entry ledger.",
  },
  {
    question: "Is FacePay a real payment system or an academic prototype?",
    answer:
      "FacePay is a full-stack research and academic prototype demonstrating production-grade contactless biometric payment architecture. It implements real, functioning OpenCV YuNet face detection, ArcFace 512-d vector inference, real-time cosine similarity matching, presentation-attack defense, and a real double-entry accounting ledger with atomic database commits. However, it operates in a simulated fintech environment without live banking network connections or PCI-DSS card rails.",
  },
];

export function InteractiveFAQ() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  function toggleIndex(idx: number) {
    setOpenIndex((prev) => (prev === idx ? null : idx));
  }

  function handleKeyDown(e: React.KeyboardEvent, idx: number) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggleIndex(idx);
    }
  }

  return (
    <section id="faq" className="py-24 bg-[#F0FAF8] relative overflow-hidden border-b border-[#B7E4DC]">
      <div className="max-w-[960px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-[700px] mx-auto mb-16">
          <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#0F766E] bg-[#E6F7F4] border border-[#B7E4DC] px-4 py-1.5 rounded-full mb-4">
            Common Questions
          </span>
          <h2 className="text-[32px] sm:text-[40px] font-extrabold text-[#111827] tracking-tight leading-tight mb-4">
            Frequently Asked Questions
          </h2>
          <p className="text-[16px] sm:text-[18px] text-[#526579] leading-relaxed">
            Everything you need to know about biometric face enrollment, identification thresholds, liveness detection, and store owner payment workflows.
          </p>
        </div>

        {/* Accessible Accordion List */}
        <div className="flex flex-col gap-3.5" role="region" aria-label="Frequently Asked Questions">
          {FAQS.map((faq, idx) => {
            const isExpanded = openIndex === idx;
            return (
              <div
                key={idx}
                className={`rounded-2xl border transition-all duration-200 overflow-hidden ${
                  isExpanded
                    ? "bg-white border-[#0D9488] shadow-sm"
                    : "bg-white/95 border-[#B7E4DC] hover:border-[#0D9488]/60 hover:bg-white"
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleIndex(idx)}
                  onKeyDown={(e) => handleKeyDown(e, idx)}
                  aria-expanded={isExpanded}
                  aria-controls={`faq-answer-${idx}`}
                  id={`faq-question-${idx}`}
                  className="w-full text-left p-6 flex items-center justify-between gap-4 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0D9488]"
                >
                  <span className="text-[16px] sm:text-[17px] font-bold text-[#111827] leading-snug">
                    {faq.question}
                  </span>
                  <span
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                      isExpanded
                        ? "bg-[#0D9488] text-white"
                        : "bg-[#E6F7F4] text-[#0D9488]"
                    }`}
                    aria-hidden="true"
                  >
                    {isExpanded ? <Minus size={16} /> : <Plus size={16} />}
                  </span>
                </button>

                {isExpanded && (
                  <div
                    id={`faq-answer-${idx}`}
                    role="region"
                    aria-labelledby={`faq-question-${idx}`}
                    className="px-6 pb-6 pt-1 text-[14px] sm:text-[15px] text-[#526579] leading-relaxed border-t border-[#B7E4DC]/60 animate-in fade-in-50 duration-200"
                  >
                    <p>{faq.answer}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
