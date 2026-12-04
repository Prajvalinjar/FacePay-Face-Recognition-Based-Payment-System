"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Minus, Plus } from "lucide-react";
import { FACEPAY_EASE, Reveal, useSafeReducedMotion } from "./motion-primitives";

interface FAQItem {
  question: string;
  answer: string;
}

const FAQS: FAQItem[] = [
  {
    question: "What is FacePay?",
    answer:
      "FacePay is an educational facial-recognition payment simulator combining customer digital wallets, browser biometric enrollment, retail POS checkout terminals, and a double-entry ledger.",
  },
  {
    question: "How does FacePay recognize a user?",
    answer:
      "During enrollment and checkout, FacePay isolates the face using SCRFD detection, runs passive MiniFASNet liveness checks alongside frame quality checks, extracts a 512-dimensional ArcFace unit vector, and evaluates cosine similarity against encrypted stored templates.",
  },
  {
    question: "Is FacePay using real money?",
    answer:
      "No. FacePay is strictly an educational demonstration operating with simulated wallet balances, test-mode gateway checkouts, and an internal double-entry ledger. No live card networks or real funds are processed.",
  },
  {
    question: "How is biometric information protected?",
    answer:
      "Extracted facial embeddings are encrypted at rest with AES-256-GCM cipher storage. Raw camera images are processed in memory and not retained as stored photos, and customers can permanently delete their biometric template anytime from Digital Biometric ID.",
  },
  {
    question: "Do I need special biometric hardware?",
    answer:
      "No proprietary hardware is required. Both customer enrollment and merchant POS scanning work with standard desktop, laptop, or mobile browser RGB cameras over WebRTC.",
  },
  {
    question: "How does a store accept a payment?",
    answer:
      "An approved Store Owner selects a registered POS terminal, creates a payment request amount, and scans the customer’s face. Once recognized and confirmed, funds settle between the customer and store ledger accounts and produce an itemized receipt.",
  },
  {
    question: "Can users see their payment history?",
    answer:
      "Yes. Customers have two dedicated views: Wallet & Ledger for balance management, cashflow insights, and accounting statements, and Transaction History for searching, filtering, inspecting receipts, and exporting CSV logs.",
  },
];

export function InteractiveFAQ() {
  const reduced = useSafeReducedMotion();
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  function toggleIndex(idx: number) {
    setOpenIndex((prev) => (prev === idx ? null : idx));
  }

  return (
    <section id="faq" className="py-20 sm:py-24 bg-white border-b border-[#E2E8F0]">
      <div className="max-w-[920px] mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="text-center max-w-[680px] mx-auto mb-12">
            <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#0F766E] bg-[#F0FAF8] border border-[#B7E4DC] px-3.5 py-1 rounded-full mb-3.5">
              FAQ
            </span>
            <h2 className="text-[30px] sm:text-[38px] font-extrabold text-[#0F172A] tracking-[-0.025em] leading-[1.15] mb-3.5">
              Frequently Asked Questions
            </h2>
            <p className="text-[15.5px] sm:text-[17px] text-[#475569] leading-[1.65]">
              Clear answers about how FacePay handles recognition, privacy, store terminals, and simulated wallet balances.
            </p>
          </div>
        </Reveal>

        <div className="flex flex-col gap-3" role="region" aria-label="Frequently Asked Questions">
          {FAQS.map((faq, idx) => {
            const isExpanded = openIndex === idx;
            return (
              <div
                key={faq.question}
                className={`rounded-2xl border transition-colors overflow-hidden ${
                  isExpanded
                    ? "bg-[#F8FAFC] border-[#7C3AED] shadow-xs"
                    : "bg-white border-[#E2E8F0] hover:border-[#CBD5E1]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleIndex(idx)}
                  aria-expanded={isExpanded}
                  aria-controls={`faq-answer-${idx}`}
                  id={`faq-question-${idx}`}
                  className="w-full text-left px-6 py-5 flex items-center justify-between gap-4 cursor-pointer"
                >
                  <span className="text-[15.5px] sm:text-[16.5px] font-bold text-[#0F172A] leading-snug">
                    {faq.question}
                  </span>
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      isExpanded
                        ? "bg-[#6D28D9] text-white"
                        : "bg-[#F1F5F9] text-[#334155]"
                    }`}
                    aria-hidden="true"
                  >
                    {isExpanded ? <Minus size={15} /> : <Plus size={15} />}
                  </span>
                </button>

                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      id={`faq-answer-${idx}`}
                      role="region"
                      aria-labelledby={`faq-question-${idx}`}
                      initial={reduced ? false : { height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={reduced ? undefined : { height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: FACEPAY_EASE }}
                      className="overflow-hidden"
                    >
                      <div className="px-6 pb-5 pt-1 text-[14px] sm:text-[14.5px] text-[#475569] leading-relaxed border-t border-[#E2E8F0]">
                        <p className="pt-3">{faq.answer}</p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
