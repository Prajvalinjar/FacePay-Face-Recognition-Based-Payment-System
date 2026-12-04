"use client";

import React, { useEffect, useState } from "react";
import { motion, useReducedMotion, type HTMLMotionProps } from "motion/react";

export const FACEPAY_EASE = [0.22, 1, 0.36, 1] as const;

export function useSafeReducedMotion(): boolean {
  const prefersReduced = useReducedMotion();
  return Boolean(prefersReduced);
}

export function useHasIntersectionObserver(): boolean {
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    setSupported(typeof window !== "undefined" && "IntersectionObserver" in window);
  }, []);
  return supported;
}

interface RevealProps extends HTMLMotionProps<"div"> {
  children: React.ReactNode;
  delay?: number;
  yOffset?: number;
}

/**
 * Product-grade scroll reveal backed by `motion/react`.
 * Automatically disables transform motion when `prefers-reduced-motion` is enabled
 * or in environments without `IntersectionObserver` (SSR/jsdom).
 */
export function Reveal({
  children,
  delay = 0,
  yOffset = 16,
  className,
  ...rest
}: RevealProps) {
  const reduced = useSafeReducedMotion();
  const hasIO = useHasIntersectionObserver();

  if (reduced || !hasIO) {
    return (
      <div className={className}>
        {children}
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: yOffset }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={{ duration: 0.42, delay, ease: FACEPAY_EASE }}
      className={className}
      {...rest}
    >
      {children}
    </motion.div>
  );
}
