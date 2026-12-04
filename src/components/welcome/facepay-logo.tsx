"use client";

import React from "react";

interface FacePayLogoProps {
  size?: "sm" | "md" | "lg";
  theme?: "light" | "dark";
  subtitle?: string | null;
}

/**
 * Exact FacePay vector mark matching `Brand` in `@/components/ui/common.tsx`
 * (corner brackets + biometric oval + face eyes & smile) paired with the
 * signature FacePay violet-indigo mark and crisp typography.
 */
export function FacePayMark({
  className = "h-10 w-10",
  iconSize = 24,
}: {
  className?: string;
  iconSize?: number;
}) {
  return (
    <span
      className={`inline-grid place-items-center shrink-0 rounded-[10px] text-white shadow-[0_4px_14px_rgba(124,58,237,0.35)] ${className}`}
      style={{
        background: "linear-gradient(135deg, #7c3aed 0%, #6366f1 100%)",
      }}
      aria-hidden="true"
    >
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 40 40"
        fill="none"
        aria-hidden="true"
      >
        <g stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M6 14V9a3 3 0 0 1 3-3h5M26 6h5a3 3 0 0 1 3 3v5M34 26v5a3 3 0 0 1-3 3h-5M14 34H9a3 3 0 0 1-3-3v-5" />
          <ellipse cx="20" cy="19" rx="7.5" ry="9" strokeWidth="2" />
          <circle cx="17.5" cy="17" r="1" fill="currentColor" />
          <circle cx="22.5" cy="17" r="1" fill="currentColor" />
          <path d="M17.5 22.5a3.5 3.5 0 0 0 5 0" strokeWidth="1.8" />
        </g>
      </svg>
    </span>
  );
}

export function FacePayLogo({
  size = "md",
  theme = "dark",
  subtitle = "Biometric Wallet & POS",
}: FacePayLogoProps) {
  const boxSize = size === "lg" ? "h-11 w-11" : size === "sm" ? "h-9 w-9" : "h-10 w-10";
  const textSize = size === "lg" ? "text-[22px]" : size === "sm" ? "text-[18px]" : "text-[20px]";
  const titleColor = theme === "dark" ? "text-white" : "text-[#0F172A]";
  const subColor = theme === "dark" ? "text-[#34D399]" : "text-[#0D9488]";

  return (
    <span className="inline-flex items-center gap-3 select-none">
      <FacePayMark className={boxSize} iconSize={size === "sm" ? 20 : 24} />
      <span className="flex flex-col text-left">
        <span className={`${textSize} font-extrabold tracking-[-0.04em] leading-none ${titleColor}`}>
          FacePay
        </span>
        {subtitle && (
          <span className={`text-[10px] font-bold uppercase tracking-[0.11em] mt-1 ${subColor}`}>
            {subtitle}
          </span>
        )}
      </span>
    </span>
  );
}
