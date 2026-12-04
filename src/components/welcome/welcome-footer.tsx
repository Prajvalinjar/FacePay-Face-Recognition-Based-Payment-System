"use client";

import React from "react";
import Link from "next/link";
import { FacePayLogo } from "./facepay-logo";
import { useSafeReducedMotion } from "./motion-primitives";

const GITHUB_REPO_URL =
  "https://github.com/Prajvalinjar/FacePay-Face-Recognition-Based-Payment-System";

export function WelcomeFooter() {
  const reduced = useSafeReducedMotion();

  function handleAnchorClick(e: React.MouseEvent<HTMLAnchorElement>, href: string) {
    if (href.startsWith("#")) {
      e.preventDefault();
      const target = document.querySelector(href);
      if (target) {
        target.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
      }
    }
  }

  return (
    <footer className="bg-[#0B1120] text-[#94A3B8] text-[14px] pt-16 pb-10 border-t border-[#1E293B]">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10 pb-12 border-b border-[#1E293B]">
          {/* Brand & Educational Project Identity */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            <Link href="/welcome" className="w-fit rounded-xl">
              <FacePayLogo size="md" theme="dark" subtitle="Face Recognition Payments" />
            </Link>
            <p className="text-[14px] text-[#CBD5E1] leading-relaxed max-w-[380px]">
              FacePay combines browser facial recognition, AES-256-GCM vector protection, a simulated digital wallet, and retail POS billing into one cohesive academic fintech prototype.
            </p>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#10B981]/12 border border-[#10B981]/25 text-[#34D399] text-[12px] font-bold w-fit">
              <span className="w-2 h-2 rounded-full bg-[#10B981]" />
              <span>Educational Demonstration — No Real Money</span>
            </div>
          </div>

          {/* Product Navigation */}
          <div className="lg:col-span-3">
            <h4 className="text-[12.5px] font-bold text-white uppercase tracking-wider mb-4">
              Product
            </h4>
            <ul className="space-y-2.5">
              <li>
                <a
                  href="#how-it-works"
                  onClick={(e) => handleAnchorClick(e, "#how-it-works")}
                  className="text-[#CBD5E1] hover:text-white transition-colors"
                >
                  How It Works
                </a>
              </li>
              <li>
                <a
                  href="#face-enrollment"
                  onClick={(e) => handleAnchorClick(e, "#face-enrollment")}
                  className="text-[#CBD5E1] hover:text-white transition-colors"
                >
                  Face Enrollment
                </a>
              </li>
              <li>
                <a
                  href="#identification"
                  onClick={(e) => handleAnchorClick(e, "#identification")}
                  className="text-[#CBD5E1] hover:text-white transition-colors"
                >
                  Identification
                </a>
              </li>
              <li>
                <a
                  href="#security"
                  onClick={(e) => handleAnchorClick(e, "#security")}
                  className="text-[#CBD5E1] hover:text-white transition-colors"
                >
                  Security &amp; Privacy
                </a>
              </li>
              <li>
                <a
                  href="#faq"
                  onClick={(e) => handleAnchorClick(e, "#faq")}
                  className="text-[#CBD5E1] hover:text-white transition-colors"
                >
                  FAQ
                </a>
              </li>
            </ul>
          </div>

          {/* Account & Source Links */}
          <div className="lg:col-span-4">
            <h4 className="text-[12.5px] font-bold text-white uppercase tracking-wider mb-4">
              Access &amp; Repository
            </h4>
            <ul className="space-y-2.5">
              <li>
                <Link href="/login" className="text-[#CBD5E1] hover:text-white transition-colors">
                  Sign In
                </Link>
              </li>
              <li>
                <Link href="/register" className="text-[#CBD5E1] hover:text-white transition-colors">
                  Register
                </Link>
              </li>
              <li>
                <Link href="/register?role=store" className="text-[#CBD5E1] hover:text-white transition-colors">
                  Register Store POS
                </Link>
              </li>
              <li>
                <a
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#DDD6FE] hover:text-white font-semibold transition-colors"
                >
                  GitHub Repository ↗
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-7 flex flex-col sm:flex-row items-center justify-between gap-3 text-[12.5px] text-[#64748B]">
          <p className="font-semibold text-[#94A3B8]">
            FacePay — Face Recognition Based Payment System
          </p>
          <p>Educational Demonstration — No Real Money · Simulated Fintech Environment</p>
        </div>
      </div>
    </footer>
  );
}
