"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { ScanFace, ArrowRight, Menu, X, LogIn } from "lucide-react";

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

  useEffect(() => {
    function handleScroll() {
      setIsScrolled(window.scrollY > 20);

      const sections = NAV_LINKS.map((link) => link.href.substring(1));
      let current = "";
      for (const section of sections) {
        const el = document.getElementById(section);
        if (el) {
          const rect = el.getBoundingClientRect();
          if (rect.top <= 140 && rect.bottom >= 140) {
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

  function handleAnchorClick(e: React.MouseEvent<HTMLAnchorElement>, href: string) {
    e.preventDefault();
    setMobileMenuOpen(false);
    const target = document.querySelector(href);
    if (target) {
      target.scrollIntoView({ behavior: "smooth" });
    } else {
      window.location.hash = href;
    }
  }

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        isScrolled
          ? "bg-white/95 backdrop-blur-md border-b border-[#D7EAE5] shadow-sm py-3.5"
          : "bg-[#F6FBFA]/90 backdrop-blur-sm border-b border-[#D7EAE5]/60 py-4 sm:py-5"
      }`}
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between">
        {/* Brand Logo & Name */}
        <Link
          href="/"
          className="flex items-center gap-3 group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D9488] rounded-xl"
          aria-label="FacePay Home"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0D9488] text-white shadow-sm transition-transform duration-200 group-hover:scale-105 group-hover:bg-[#0F766E]">
            <ScanFace size={22} className="transition-transform duration-200" />
          </div>
          <div className="flex flex-col">
            <span className="text-[20px] font-extrabold tracking-tight text-[#102A2A] leading-none">
              FacePay
            </span>
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#0D9488] mt-1">
              BIOMETRIC PAYMENTS
            </span>
          </div>
        </Link>

        {/* Desktop Navigation Links */}
        <nav className="hidden lg:flex items-center gap-1 xl:gap-2" aria-label="Primary Navigation">
          {NAV_LINKS.map((link) => {
            const isActive = activeSection === link.href;
            return (
              <a
                key={link.label}
                href={link.href}
                onClick={(e) => handleAnchorClick(e, link.href)}
                className={`group relative px-3.5 py-2 text-[14px] font-semibold transition-colors duration-200 rounded-lg ${
                  isActive
                    ? "text-[#0D9488] font-bold"
                    : "text-[#526477] hover:text-[#0D9488] hover:bg-[#E6F7F3]"
                }`}
              >
                <span>{link.label}</span>
                {/* Active Underline */}
                {isActive ? (
                  <span className="absolute bottom-0.5 left-3 right-3 h-[2px] bg-[#0D9488] rounded-full" />
                ) : (
                  <span className="absolute bottom-0.5 left-3 right-3 h-[2px] bg-[#0D9488] rounded-full opacity-0 scale-x-0 group-hover:opacity-100 group-hover:scale-x-100 transition-all duration-200 origin-center" />
                )}
              </a>
            );
          })}
        </nav>

        {/* Desktop Actions */}
        <div className="hidden lg:flex items-center gap-3">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-[14px] font-semibold text-[#0F766E] hover:text-[#0D9488] hover:bg-[#E6F7F3] transition-colors rounded-xl"
          >
            <LogIn size={15} />
            <span>Sign In</span>
          </Link>

          <Link
            href="/register"
            className="inline-flex items-center gap-2 px-5 py-2.5 text-[14px] font-bold text-white !text-white bg-[#0D9488] hover:bg-[#0F766E] active:scale-[0.98] rounded-xl shadow-sm transition-all duration-200"
          >
            <span className="text-white !text-white">Register</span>
            <ArrowRight size={15} className="text-white !text-white" />
          </Link>
        </div>

        {/* Mobile Hamburger Toggle Button */}
        <div className="lg:hidden flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            className="p-2.5 rounded-xl border border-[#D7EAE5] bg-white text-[#102A2A] hover:bg-[#E6F7F3] transition-colors focus-visible:outline-2 focus-visible:outline-[#0D9488]"
          >
            {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-white/98 backdrop-blur-xl border-b border-[#D7EAE5] px-6 py-6 shadow-xl animate-in slide-in-from-top-4 duration-200">
          <nav className="flex flex-col gap-2" aria-label="Mobile Navigation">
            {NAV_LINKS.map((link) => (
              <a
                key={link.label}
                href={link.href}
                onClick={(e) => handleAnchorClick(e, link.href)}
                className="px-3.5 py-2.5 text-[15px] font-semibold text-[#102A2A] hover:text-[#0D9488] hover:bg-[#E6F7F3] rounded-xl transition-colors"
              >
                {link.label}
              </a>
            ))}

            <div className="pt-4 mt-2 border-t border-[#D7EAE5] flex flex-col gap-2.5">
              <Link
                href="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center justify-center gap-2 py-3 rounded-xl border border-[#D7EAE5] bg-[#F6FBFA] text-[15px] font-semibold text-[#0F766E] hover:bg-[#E6F7F3] transition-colors"
              >
                <LogIn size={16} />
                <span>Sign In</span>
              </Link>
              <Link
                href="/register"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center justify-center gap-2 py-3 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-[15px] font-bold text-white shadow-sm transition-all"
              >
                <span className="text-white !text-white">Register for FacePay</span>
                <ArrowRight size={16} className="text-white !text-white" />
              </Link>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
