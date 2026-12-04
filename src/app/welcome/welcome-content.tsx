"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { MotionConfig, motion, useScroll, useSpring } from "motion/react";
import { ArrowRight, ArrowUp, LogIn, Store, UserCheck } from "lucide-react";
import { WelcomeNavbar } from "@/components/welcome/welcome-navbar";
import { Biometric3DHero } from "@/components/welcome/biometric-3d-hero";
import { InteractiveWorkflow } from "@/components/welcome/interactive-workflow";
import { EnrollmentPreview } from "@/components/welcome/enrollment-preview";
import { IdentificationPreview } from "@/components/welcome/identification-preview";
import { FeaturesSection } from "@/components/welcome/features-section";
import { CustomerMerchantSection } from "@/components/welcome/customer-merchant-section";
import { InteractivePaymentDemo } from "@/components/welcome/interactive-payment-demo";
import { SecurityGrid } from "@/components/welcome/security-grid";
import { BenefitsComparison } from "@/components/welcome/benefits-comparison";
import { InteractiveFAQ } from "@/components/welcome/interactive-faq";
import { WelcomeFooter } from "@/components/welcome/welcome-footer";
import { useSafeReducedMotion } from "@/components/welcome/motion-primitives";

export function WelcomeContent() {
  const [showBackToTop, setShowBackToTop] = useState(false);
  const reduced = useSafeReducedMotion();
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 26,
    restDelta: 0.001,
  });

  useEffect(() => {
    function handleScroll() {
      setShowBackToTop(window.scrollY > 420);
    }
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="welcome-page min-h-screen bg-[#F8FAFC] text-[#0F172A] overflow-x-clip font-sans"
        data-welcome-page
      >
        {/* Sticky Navigation Bar */}
        <WelcomeNavbar />

        {/* Subtle Top Scroll Progress Indicator (respects reduced motion) */}
        {!reduced && (
          <motion.div
            aria-hidden="true"
            className="fixed top-0 left-0 right-0 h-[2.5px] z-[60] origin-left pointer-events-none"
            style={{
              scaleX,
              background: "linear-gradient(90deg, #7C3AED 0%, #0D9488 100%)",
            }}
          />
        )}

        <main id="main">
          {/* 1. Midnight Navy Fintech Hero with Native POS, Digital ID & Wallet UI */}
          <Biometric3DHero />

          {/* 2. Interactive 4-Step Product Journey */}
          <InteractiveWorkflow />

          {/* 3. Biometric Face Enrollment Preview */}
          <EnrollmentPreview />

          {/* 4. Interactive Face Recognition & Matching Explorer */}
          <IdentificationPreview />

          {/* 5. Bento Platform Capabilities Showcase */}
          <FeaturesSection />

          {/* 6. Faithful Customer | Merchant | Admin Application Tabs */}
          <CustomerMerchantSection />

          {/* 7. Animated Simulated POS Checkout Demonstration */}
          <InteractivePaymentDemo />

          {/* 8. Midnight Navy Security & Privacy Architecture */}
          <SecurityGrid />

          {/* 9. Customer & Store Owner Benefits + Comparison */}
          <BenefitsComparison />

          {/* 10. Interactive FAQ Accordion */}
          <InteractiveFAQ />

          {/* 11. Cohesive Call-To-Action Band */}
          <section
            className="py-16 sm:py-20 border-b border-[#E2E8F0]"
            style={{ background: "linear-gradient(180deg, #FFFFFF 0%, #F5F3FF 100%)" }}
          >
            <div className="max-w-[920px] mx-auto px-4 sm:px-6 lg:px-8 text-center">
              <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#5B21B6] bg-white border border-[#DDD6FE] px-3.5 py-1 rounded-full mb-4">
                Start Exploring FacePay
              </span>
              <h2 className="text-[28px] sm:text-[38px] font-extrabold text-[#0F172A] tracking-[-0.025em] leading-[1.15] mb-3.5">
                Try the Complete Simulated Wallet &amp; POS Experience
              </h2>
              <p className="text-[15.5px] sm:text-[17px] text-[#475569] leading-[1.65] mb-8 max-w-[600px] mx-auto">
                Create a test customer account or retail store workspace to walk through facial enrollment, POS payment requests, and receipt printing.
              </p>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5">
                <Link
                  href="/register?role=user"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-semibold text-[14.5px] text-white bg-[#6D28D9] hover:bg-[#5B21B6] shadow-sm transition-colors"
                >
                  <UserCheck size={17} />
                  <span>Explore FacePay</span>
                  <ArrowRight size={15} />
                </Link>
                <Link
                  href="/register?role=store"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-semibold text-[14.5px] text-[#0F766E] bg-white border border-[#0F766E]/35 hover:bg-[#F0FAF8] hover:border-[#0F766E] transition-colors"
                >
                  <Store size={17} className="text-[#0F766E]" />
                  <span>Register Store POS</span>
                </Link>
                <Link
                  href="/login"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-semibold text-[14.5px] text-[#0F172A] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] hover:border-[#94A3B8] transition-colors"
                >
                  <LogIn size={16} />
                  <span>Sign In</span>
                </Link>
              </div>
            </div>
          </section>
        </main>

        {/* 12. Footer */}
        <WelcomeFooter />

        {/* Back to Top Button */}
        {showBackToTop && (
          <button
            type="button"
            onClick={scrollToTop}
            aria-label="Scroll back to top"
            className="fixed bottom-6 right-6 z-40 p-3 rounded-full bg-white text-[#5B21B6] border border-[#DDD6FE] shadow-md hover:bg-[#F5F3FF] transition-colors"
          >
            <ArrowUp size={18} />
          </button>
        )}
      </div>
    </MotionConfig>
  );
}
