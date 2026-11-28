"use client";

import React from "react";
import Link from "next/link";
import { ScanFace } from "lucide-react";

export function WelcomeFooter() {
  function handleAnchorClick(e: React.MouseEvent<HTMLAnchorElement>, href: string) {
    if (href.startsWith("#")) {
      e.preventDefault();
      const target = document.querySelector(href);
      if (target) {
        target.scrollIntoView({ behavior: "smooth" });
      }
    }
  }

  return (
    <footer className="bg-[#111827] text-[#94A3B8] text-[14px] pt-20 pb-12 border-t border-[#1F2937]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-10 lg:gap-12 pb-14 border-b border-[#1F2937]">
          {/* Brand Info */}
          <div className="lg:col-span-2 flex flex-col">
            <Link href="/" className="flex items-center gap-3 mb-5 inline-flex w-fit">
              <div className="w-10 h-10 rounded-xl bg-[#0D9488] text-white flex items-center justify-center shadow-sm">
                <ScanFace size={22} />
              </div>
              <div className="flex flex-col">
                <span className="text-[20px] font-extrabold text-white tracking-tight leading-none">
                  FacePay
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#0D9488] mt-1">
                  BIOMETRIC PAYMENTS
                </span>
              </div>
            </Link>
            <p className="text-[14px] text-[#94A3B8] leading-relaxed max-w-[360px] mb-6">
              Contactless facial recognition biometric identification and digital payment platform.
              Powered by Next.js, FastAPI, OpenCV YuNet, and ArcFace SFace unit embeddings.
            </p>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0D9488]/10 border border-[#0D9488]/25 text-[#0D9488] text-[12px] font-bold w-fit">
              <span className="w-2 h-2 rounded-full bg-[#0D9488]" />
              <span>ACID Ledger Engine Online</span>
            </div>
          </div>

          {/* Product Links */}
          <div>
            <h4 className="text-[13px] font-bold text-white uppercase tracking-wider mb-5">
              Product
            </h4>
            <ul className="space-y-3">
              <li>
                <a
                  href="#how-it-works"
                  onClick={(e) => handleAnchorClick(e, "#how-it-works")}
                  className="hover:text-[#0D9488] transition-colors"
                >
                  How It Works
                </a>
              </li>
              <li>
                <a
                  href="#face-enrollment"
                  onClick={(e) => handleAnchorClick(e, "#face-enrollment")}
                  className="hover:text-[#0D9488] transition-colors"
                >
                  Face Enrollment
                </a>
              </li>
              <li>
                <a
                  href="#features"
                  onClick={(e) => handleAnchorClick(e, "#features")}
                  className="hover:text-[#0D9488] transition-colors"
                >
                  Platform Features
                </a>
              </li>
              <li>
                <a
                  href="#identification"
                  onClick={(e) => handleAnchorClick(e, "#identification")}
                  className="hover:text-[#0D9488] transition-colors"
                >
                  Identification Pipeline
                </a>
              </li>
              <li>
                <a
                  href="#benefits"
                  onClick={(e) => handleAnchorClick(e, "#benefits")}
                  className="hover:text-[#0D9488] transition-colors"
                >
                  Benefits & Matrix
                </a>
              </li>
              <li>
                <a
                  href="#faq"
                  onClick={(e) => handleAnchorClick(e, "#faq")}
                  className="hover:text-[#0D9488] transition-colors"
                >
                  Frequently Asked Questions
                </a>
              </li>
            </ul>
          </div>

          {/* Customer & Merchant Links */}
          <div>
            <h4 className="text-[13px] font-bold text-white uppercase tracking-wider mb-5">
              Portals
            </h4>
            <ul className="space-y-3">
              <li>
                <Link href="/register?role=user" className="hover:text-[#0D9488] transition-colors">
                  Customer Face Enrollment
                </Link>
              </li>
              <li>
                <Link href="/user/dashboard" className="hover:text-[#0D9488] transition-colors">
                  Customer Dashboard
                </Link>
              </li>
              <li>
                <Link href="/register?role=store" className="hover:text-[#0D9488] transition-colors">
                  Store POS Registration
                </Link>
              </li>
              <li>
                <Link href="/store/payments" className="hover:text-[#0D9488] transition-colors">
                  Store Owner Terminal
                </Link>
              </li>
              <li>
                <Link href="/login" className="hover:text-[#0D9488] transition-colors">
                  Sign In
                </Link>
              </li>
            </ul>
          </div>

          {/* Security & Privacy Links */}
          <div>
            <h4 className="text-[13px] font-bold text-white uppercase tracking-wider mb-5">
              Security & Trust
            </h4>
            <ul className="space-y-3 text-[13px]">
              <li>
                <a
                  href="#security"
                  onClick={(e) => handleAnchorClick(e, "#security")}
                  className="hover:text-[#0D9488] transition-colors"
                >
                  Security Architecture
                </a>
              </li>
              <li className="text-[#94A3B8]">AES-256 Vector Encryption</li>
              <li className="text-[#94A3B8]">Optical Liveness Defense</li>
              <li className="text-[#94A3B8]">Double-Entry Ledger Audit</li>
              <li className="text-[#94A3B8]">WCAG 2.2 AA Accessible</li>
            </ul>
          </div>
        </div>

        {/* Footer Bottom */}
        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-[13px] text-[#64748B]">
          <p>© 2026 FacePay Biometric Payment Systems. All rights reserved.</p>
          <p>Engineered for high-speed contactless fintech authentication.</p>
        </div>
      </div>
    </footer>
  );
}
