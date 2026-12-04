"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "motion/react";
import { ArrowRight, Menu, X, LogIn } from "lucide-react";
import { FacePayLogo } from "./facepay-logo";
import { FACEPAY_EASE, useSafeReducedMotion } from "./motion-primitives";

interface NavLink {
  label: string;
  href: string;
}

const NAV_LINKS: NavLink[] = [
  { label: "How It Works", href: "#how-it-works" },
  { label: "Face Enrollment", href: "#face-enrollment" },
  { label: "Identification", href: "#identification" },
  { label: "Security & Privacy", href: "#security" },
  { label: "Benefits", href: "#benefits" },
  { label: "FAQ", href: "#faq" },
];

export function WelcomeNavbar() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<string>("");
  const reduced = useSafeReducedMotion();

  useEffect(() => {
    function handleScroll() {
      setIsScrolled(window.scrollY > 24);

      const sections = NAV_LINKS.map((link) => link.href.slice(1));
      let current = "";
      for (const section of sections) {
        const el = document.getElementById(section);
        if (el) {
          const rect = el.getBoundingClientRect();
          if (rect.top <= 160 && rect.bottom >= 140) {
            current = `#${section}`;
            break;
          }
        }
      }
      setActiveSection(current);
    }

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileMenuOpen(false);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function handleAnchorClick(e: React.MouseEvent<HTMLAnchorElement>, href: string) {
    e.preventDefault();
    setMobileMenuOpen(false);
    const target = document.querySelector(href);
    if (target) {
      target.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
    } else {
      window.location.hash = href;
    }
  }

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        isScrolled
          ? "bg-white/95 backdrop-blur-md border-b border-[#E2E8F0] shadow-[0_4px_20px_rgba(15,23,42,0.06)] py-3"
          : "bg-[#F5F3FF]/88 backdrop-blur-md border-b border-[#E9D5FF]/70 py-3.5 sm:py-4"
      }`}
    >
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
        <Link
          href="/welcome"
          className="rounded-xl shrink-0"
          aria-label="FacePay Home"
        >
          <FacePayLogo
            size="md"
            theme="light"
            subtitle="Biometric Wallet & POS"
          />
        </Link>

        {/* Desktop Anchor Links */}
        <nav className="hidden lg:flex items-center gap-1" aria-label="Primary Navigation">
          {NAV_LINKS.map((link) => {
            const isActive = activeSection === link.href;
            return (
              <a
                key={link.label}
                href={link.href}
                onClick={(e) => handleAnchorClick(e, link.href)}
                className={`group relative px-3 py-2 text-[13.5px] font-semibold rounded-lg transition-colors duration-200 ${
                  isActive
                    ? "text-[#5B21B6]"
                    : "text-[#334155] hover:text-[#5B21B6] hover:bg-[#EDE9FE]/60"
                }`}
              >
                <span>{link.label}</span>
                {isActive ? (
                  <motion.span
                    layoutId={reduced ? undefined : "welcome-nav-underline"}
                    className="absolute bottom-0.5 left-3 right-3 h-[2px] rounded-full bg-[#6D28D9]"
                    transition={{ duration: 0.25, ease: FACEPAY_EASE }}
                  />
                ) : (
                  <span className="absolute bottom-0.5 left-3 right-3 h-[2px] rounded-full opacity-0 scale-x-0 group-hover:opacity-100 group-hover:scale-x-100 transition-all duration-200 origin-center bg-[#6D28D9]/70" />
                )}
              </a>
            );
          })}
        </nav>

        {/* Desktop Auth Actions */}
        <div className="hidden lg:flex items-center gap-2.5 shrink-0">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-semibold rounded-xl text-[#0F172A] bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] hover:border-[#94A3B8] transition-colors"
          >
            <LogIn size={15} className="text-[#475569]" />
            <span>Sign In</span>
          </Link>

          <Link
            href="/register"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-[13.5px] font-semibold text-white bg-[#6D28D9] hover:bg-[#5B21B6] active:scale-[0.98] rounded-xl shadow-[0_4px_14px_rgba(109,40,217,0.28)] transition-all duration-200"
          >
            <span>Get Started</span>
            <ArrowRight size={15} />
          </Link>
        </div>

        {/* Mobile Menu Toggle */}
        <div className="lg:hidden flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            className="p-2.5 rounded-xl border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F1F5F9] transition-colors shadow-xs"
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {/* Mobile Menu Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={reduced ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: FACEPAY_EASE }}
            className="lg:hidden border-b border-[#E2E8F0] bg-white px-5 py-5 shadow-xl"
          >
            <nav className="flex flex-col gap-1.5" aria-label="Mobile Navigation">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  onClick={(e) => handleAnchorClick(e, link.href)}
                  className="px-3.5 py-2.5 text-[15px] font-semibold rounded-xl text-[#0F172A] hover:bg-[#F5F3FF] hover:text-[#5B21B6] transition-colors"
                >
                  {link.label}
                </a>
              ))}

              <div className="pt-4 mt-2 border-t border-[#E2E8F0] flex flex-col gap-2.5">
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-center gap-2 py-3 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[14.5px] font-semibold text-[#0F172A] hover:bg-[#F1F5F9] transition-colors"
                >
                  <LogIn size={16} />
                  <span>Sign In</span>
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-center gap-2 py-3 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-[14.5px] font-semibold text-white shadow-sm transition-colors"
                >
                  <span>Get Started</span>
                  <ArrowRight size={16} />
                </Link>
              </div>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
