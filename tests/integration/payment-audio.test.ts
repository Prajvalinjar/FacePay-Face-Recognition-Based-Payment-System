import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  isTransactionPlayed,
  notifyTabPlayed,
  formatAmountForSpeech,
  playFacePaySuccessSound,
  queuePaymentNotification,
  resetMemoryPlayedSetForTesting,
} from "@/lib/audio/payment-audio";

describe("FacePay Soundbox Audio Engine", () => {
  beforeEach(() => {
    resetMemoryPlayedSetForTesting();
    // Clear session storage mock
    if (typeof window !== "undefined") {
      sessionStorage.clear();
    }
  });

  describe("Amount Formatting for Speech Announcement", () => {
    it("formats whole rupee amounts correctly", () => {
      expect(formatAmountForSpeech(500)).toBe("Payment received. 500 rupees.");
      expect(formatAmountForSpeech(50000)).toBe("Payment received. 50000 rupees.");
      expect(formatAmountForSpeech(850)).toBe("Payment received. 850 rupees.");
    });

    it("formats fractional rupee amounts with 2 decimal places", () => {
      expect(formatAmountForSpeech(125.5)).toBe("Payment received. 125.50 rupees.");
      expect(formatAmountForSpeech(99.99)).toBe("Payment received. 99.99 rupees.");
    });

    it("handles zero or invalid amounts gracefully", () => {
      expect(formatAmountForSpeech(0)).toBe("Payment received.");
      expect(formatAmountForSpeech(NaN)).toBe("Payment received.");
    });
  });

  describe("Deduplication & Multi-Tab Protection", () => {
    it("returns false for unseen transaction IDs", () => {
      expect(isTransactionPlayed("TX-NEW-101")).toBe(false);
      expect(isTransactionPlayed("TX-NEW-102")).toBe(false);
    });

    it("returns true once a transaction has been marked as played", () => {
      notifyTabPlayed("TX-999");
      expect(isTransactionPlayed("TX-999")).toBe(true);
    });

    it("ignores empty or falsy transaction IDs", () => {
      expect(isTransactionPlayed("")).toBe(false);
      notifyTabPlayed("");
      expect(isTransactionPlayed("")).toBe(false);
    });

    it("maintains distinct tracking for different transactions", () => {
      notifyTabPlayed("TX-A");
      expect(isTransactionPlayed("TX-A")).toBe(true);
      expect(isTransactionPlayed("TX-B")).toBe(false);
    });
  });

  describe("Web Audio API Synthesis", () => {
    it("safely resolves if AudioContext is unavailable or in mock environment", async () => {
      await expect(playFacePaySuccessSound(0.85)).resolves.toBeUndefined();
    });

    it("queues sequential payments without throwing", async () => {
      const p1 = queuePaymentNotification(500, 0.8, false);
      const p2 = queuePaymentNotification(850, 0.8, false);
      await expect(Promise.all([p1, p2])).resolves.toBeDefined();
    });
  });
});
