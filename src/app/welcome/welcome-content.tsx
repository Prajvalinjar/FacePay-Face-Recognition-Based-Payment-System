"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { UserCheck, Store, Activity, ArrowRight, ArrowUp } from "lucide-react";
import { WelcomeNavbar } from "@/components/welcome/welcome-navbar";
import { Biometric3DHero } from "@/components/welcome/biometric-3d-hero";
import { InteractiveWorkflow } from "@/components/welcome/interactive-workflow";
import { FeaturesSection } from "@/components/welcome/features-section";
import { CustomerMerchantSection } from "@/components/welcome/customer-merchant-section";
import { EnrollmentPreview } from "@/components/welcome/enrollment-preview";
import { IdentificationPreview } from "@/components/welcome/identification-preview";
import { SecurityGrid } from "@/components/welcome/security-grid";
import { BenefitsComparison } from "@/components/welcome/benefits-comparison";
import { InteractiveFAQ } from "@/components/welcome/interactive-faq";
import { WelcomeFooter } from "@/components/welcome/welcome-footer";

export function WelcomeContent() {
  const [showBackToTop, setShowBackToTop] = useState(false);

  useEffect(() => {
    function handleScroll() {
      setShowBackToTop(window.scrollY > 400);
    }
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div
      className="welcome-page min-h-screen bg-[#F0FAF8] text-[#111827] selection:bg-[#E6F7F4] selection:text-[#0D9488] overflow-x-hidden font-sans"
      data-welcome-page
    >
      {/* 1. Sticky Navigation Bar */}
      <WelcomeNavbar />

      {/* 2. Clean Two-Column Hero with Interactive Payment Journey */}
      <Biometric3DHero />

      {/* 3. How FacePay Works - 3 Step Payment Lifecycle (Step 01, 02, 03 equal height cards) */}
      <InteractiveWorkflow />

      {/* 4. Platform Capabilities - 8 Feature Cards Grid */}
      <FeaturesSection />

      {/* 5. Customer & Store Owner Portals Ecosystem */}
      <CustomerMerchantSection />

      {/* 6. Biometric Face Enrollment Process (Stage Tabs, Zero Wireframes) */}
      <EnrollmentPreview />

      {/* 7. 1:N Biometric Identification Pipeline & Threshold Simulator */}
      <IdentificationPreview />

      {/* 8. Security & Privacy Architecture (Two-Column Explanation + Feature Panel) */}
      <SecurityGrid />

      {/* 9. Value Proposition Benefits (Customer/Merchant Tabs & Comparison Matrix) */}
      <BenefitsComparison />

      {/* 10. Frequently Asked Questions Accordion (6 Questions) */}
      <InteractiveFAQ />

      {/* 11. Final Call-to-Action Banner */}
      <section className="py-20 bg-[#111827] text-white relative overflow-hidden text-center border-t border-[#1F2937]">
        <div className="max-w-[800px] mx-auto px-4 relative z-10">
          <span className="inline-block text-[12px] font-bold uppercase tracking-wider text-[#0D9488] bg-[#0D9488]/15 border border-[#0D9488]/30 px-4 py-1.5 rounded-full mb-5">
            Future of Biometrics
          </span>
          <h2 className="text-[32px] sm:text-[44px] font-extrabold tracking-tight mb-4 text-balance">
            Ready to experience the future of biometric payments?
          </h2>
          <p className="text-[16px] sm:text-[18px] text-[#94A3B8] leading-relaxed mb-8 max-w-[620px] mx-auto">
            Explore live interactive demo workspaces for Administrators, Store Owners, and Customers with atomic double-entry ledger guarantees.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link
              href="/register?role=user"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl font-bold text-[15px] text-white bg-[#0D9488] hover:bg-[#0F766E] shadow-sm active:scale-[0.98] transition-all"
            >
              <UserCheck size={18} />
              <span>Enroll Face as a User</span>
              <ArrowRight size={15} />
            </Link>
            <Link
              href="/register?role=store"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl font-bold text-[15px] text-[#0F766E] bg-white border border-[#B7E4DC] hover:bg-[#E6F7F4] hover:text-[#0D9488] hover:border-[#0D9488] transition-colors"
            >
              <Store size={18} className="text-[#0D9488]" />
              <span>Register Store POS Terminal</span>
            </Link>
            <Link
              href="/store/payments"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-semibold text-[15px] text-[#94A3B8] hover:text-white transition-colors"
            >
              <Activity size={18} />
              <span>Launch POS Workspace</span>
            </Link>
          </div>
        </div>
      </section>

      {/* 12. Modern FacePay Footer */}
      <WelcomeFooter />

      {/* 13. Floating Back to Top Button */}
      {showBackToTop && (
        <button
          type="button"
          onClick={scrollToTop}
          aria-label="Scroll back to top"
          className="fixed bottom-6 right-6 z-40 p-3 rounded-full bg-white text-[#0D9488] border border-[#B7E4DC] shadow-md hover:bg-[#E6F7F4] hover:border-[#0D9488]/40 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 focus-visible:outline-2 focus-visible:outline-[#0D9488]"
        >
          <ArrowUp size={20} />
        </button>
      )}
    </div>
  );
}
