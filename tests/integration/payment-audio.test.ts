import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// Polyfill window and sessionStorage in node environment without pulling in conflicting undici jsdom
if (typeof globalThis.window === "undefined") {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) || null,
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  };
  (globalThis as any).window = globalThis;
  (globalThis as any).sessionStorage = mockStorage;
  (globalThis as any).localStorage = mockStorage;
}
import {
  isTransactionPlayed,
  notifyTabPlayed,
  formatAmountForSpeech,
  playFacePaySuccessSound,
  enqueuePaymentAudio,
  enqueueRecognitionAudio,
  resetMemoryPlayedSetForTesting,
  speakSpeechSentence,
  selectBestVoice,
  PaymentAudioPayload,
} from "@/lib/audio/payment-audio";

describe("FacePay Soundbox Audio Engine & Speech Service", () => {
  let mockSpeak: ReturnType<typeof vi.fn>;
  let mockCancel: ReturnType<typeof vi.fn>;
  let mockResume: ReturnType<typeof vi.fn>;
  let mockGetVoices: ReturnType<typeof vi.fn>;
  let capturedUtterances: any[] = [];

  let origLocksDesc: PropertyDescriptor | undefined;

  beforeEach(() => {
    origLocksDesc =
      typeof navigator !== "undefined" ? Object.getOwnPropertyDescriptor(navigator, "locks") : undefined;
    if (typeof navigator !== "undefined") {
      Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
    }
    resetMemoryPlayedSetForTesting();
    capturedUtterances = [];

    if (typeof window !== "undefined") {
      sessionStorage.clear();
      localStorage.clear();
    }

    mockSpeak = vi.fn((utterance: any) => {
      capturedUtterances.push(utterance);
      // Simulate normal completion by default
      setTimeout(() => {
        if (utterance.onend) utterance.onend();
      }, 10);
    });
    mockCancel = vi.fn();
    mockResume = vi.fn();
    mockGetVoices = vi.fn(() => [
      { name: "Microsoft Heera - English (India)", lang: "en-IN", voiceURI: "heera-in" },
      { name: "Google US English", lang: "en-US", voiceURI: "google-us" },
    ]);

    // Install mocks
    (window as any).speechSynthesis = {
      speak: mockSpeak,
      cancel: mockCancel,
      resume: mockResume,
      getVoices: mockGetVoices,
      paused: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    (window as any).SpeechSynthesisUtterance = vi.fn(function (this: any, text: string) {
      this.text = text;
      this.volume = 1;
      this.rate = 1;
      this.pitch = 1;
      this.lang = "en-IN";
      this.onend = null;
      this.onerror = null;
    });
  });

  afterEach(() => {
    if (typeof navigator !== "undefined") {
      if (origLocksDesc) {
        Object.defineProperty(navigator, "locks", origLocksDesc);
      } else {
        delete (navigator as unknown as { locks?: unknown }).locks;
      }
    }
    vi.restoreAllMocks();
  });

  describe("Amount Formatting & Legacy Helpers", () => {
    it("formats rupee amounts for speech correctly", () => {
      expect(formatAmountForSpeech(500)).toContain("five hundred rupees");
      expect(formatAmountForSpeech(1000)).toContain("one thousand rupees");
    });
  });

  describe("Deduplication & Multi-Tab Protection", () => {
    it("returns false for unseen transaction IDs", () => {
      expect(isTransactionPlayed("EVT-TX-001")).toBe(false);
      expect(isTransactionPlayed("EVT-TX-002")).toBe(false);
    });

    it("returns true once a transaction has been marked as played", () => {
      notifyTabPlayed("EVT-TX-999");
      expect(isTransactionPlayed("EVT-TX-999")).toBe(true);
    });

    it("ignores empty or falsy transaction IDs", () => {
      expect(isTransactionPlayed("")).toBe(false);
      notifyTabPlayed("");
      expect(isTransactionPlayed("")).toBe(false);
    });
  });

  describe("Payment Audio Pipeline & Utterance Construction", () => {
    it("plays one chime plus one utterance per new eventId with matching text", async () => {
      const payload: PaymentAudioPayload = {
        eventId: "EVT-PAY-1001",
        amountMinor: 50000, // ₹500.00
        customerName: "Rahul Sharma",
        currency: "INR",
        timestamp: new Date().toISOString(),
      };

      const accepted = await enqueuePaymentAudio(payload, 0.85, true, "full");
      expect(accepted).toBe(true);

      // Wait for queue to process
      await new Promise((r) => setTimeout(r, 1500));

      expect(mockSpeak).toHaveBeenCalledTimes(1);
      const utterance = capturedUtterances[0];
      expect(utterance.text).toBe("Payment of five hundred rupees completed successfully by Rahul Sharma.");
    });

    it("respects first-name only and no-name styles", async () => {
      const payloadFirst: PaymentAudioPayload = {
        eventId: "EVT-PAY-1002",
        amountMinor: 100000, // ₹1,000.00
        customerName: "Pooja Verma",
        timestamp: new Date().toISOString(),
      };

      await enqueuePaymentAudio(payloadFirst, 0.85, true, "first");
      await new Promise((r) => setTimeout(r, 1500));

      expect(capturedUtterances[0].text).toBe("Payment of one thousand rupees completed successfully by Pooja.");

      capturedUtterances = [];
      const payloadNone: PaymentAudioPayload = {
        eventId: "EVT-PAY-1003",
        amountMinor: 100000,
        customerName: "Pooja Verma",
        timestamp: new Date().toISOString(),
      };

      await enqueuePaymentAudio(payloadNone, 0.85, true, "none");
      await new Promise((r) => setTimeout(r, 1500));

      expect(capturedUtterances[0].text).toBe("Payment of one thousand rupees completed successfully.");
    });

    it("rejects duplicates with the same eventId", async () => {
      const payload: PaymentAudioPayload = {
        eventId: "EVT-PAY-DUP",
        amountMinor: 25000,
        customerName: "Amit Kumar",
        timestamp: new Date().toISOString(),
      };

      const first = await enqueuePaymentAudio(payload, 0.85, true);
      expect(first).toBe(true);

      const second = await enqueuePaymentAudio(payload, 0.85, true);
      expect(second).toBe(false);

      await new Promise((r) => setTimeout(r, 1500));
    });

    it("drops stale events older than 60 seconds from audio", async () => {
      const staleTime = new Date(Date.now() - 75 * 1000).toISOString(); // 75s ago
      const payload: PaymentAudioPayload = {
        eventId: "EVT-PAY-STALE",
        amountMinor: 50000,
        customerName: "Stale Customer",
        timestamp: staleTime,
      };

      const accepted = await enqueuePaymentAudio(payload, 0.85, true);
      expect(accepted).toBe(false);

      // Verify no speech was played
      expect(mockSpeak).not.toHaveBeenCalled();
      // Verify marked as played so future duplicate calls don't play
      expect(isTransactionPlayed("EVT-PAY-STALE")).toBe(true);
    });

    it("plays chime only when voice is disabled", async () => {
      mockSpeak.mockClear();
      const payload: PaymentAudioPayload = {
        eventId: "EVT-PAY-NOVOICE",
        amountMinor: 50000,
        customerName: "Mute Voice",
        timestamp: new Date().toISOString(),
      };

      const accepted = await enqueuePaymentAudio(payload, 0.85, false); // voiceEnabled = false
      expect(accepted).toBe(true);

      await new Promise((r) => setTimeout(r, 1400));
      // Voice utterance should not be called
      expect(mockSpeak).not.toHaveBeenCalled();
    });
  });

  describe("Customer Recognition Announcement", () => {
    it("speaks recognized customer sentence with no payment wording", async () => {
      const accepted = await enqueueRecognitionAudio(
        { sessionId: "SESS-101", customerName: "Ananya Roy" },
        0.85,
        "full",
      );
      expect(accepted).toBe(true);

      await new Promise((r) => setTimeout(r, 200));

      expect(mockSpeak).toHaveBeenCalledTimes(1);
      const text = capturedUtterances[0].text;
      expect(text).toBe("Ananya Roy recognized. Please proceed with payment.");
      expect(text.toLowerCase()).not.toContain("paid");
      expect(text.toLowerCase()).not.toContain("received");
    });

    it("deduplicates recognition per session ID", async () => {
      const first = await enqueueRecognitionAudio({ sessionId: "SESS-DUP", customerName: "A" });
      const second = await enqueueRecognitionAudio({ sessionId: "SESS-DUP", customerName: "A" });

      expect(first).toBe(true);
      expect(second).toBe(false);
    });
  });

  describe("Speech Error Handling & Failsafe", () => {
    it("resolves safely when speech synthesis throws or fires onerror", async () => {
      mockSpeak = vi.fn((utterance: any) => {
        setTimeout(() => {
          if (utterance.onerror) utterance.onerror({ error: "synthesis-failed" });
        }, 10);
      });
      (window as any).speechSynthesis.speak = mockSpeak;

      await expect(
        speakSpeechSentence("Payment of five hundred rupees completed successfully."),
      ).resolves.toBeUndefined();
    });

    it("collapses older items into a summary when more than 5 are pending", async () => {
      mockSpeak.mockClear();
      capturedUtterances = [];

      // Rapidly enqueue 7 items
      for (let i = 1; i <= 7; i++) {
        void enqueuePaymentAudio(
          {
            eventId: `EVT-BURST-${i}`,
            amountMinor: 10000 * i,
            customerName: `Customer ${i}`,
            timestamp: new Date().toISOString(),
          },
          0.85,
          true,
        );
      }

      // Allow the queue to pump through
      await new Promise((r) => setTimeout(r, 3500));

      // Check that a collapse summary was spoken
      const hasCollapsed = capturedUtterances.some((u) => u.text.includes("more payments received"));
      expect(hasCollapsed).toBe(true);
    });

    it("fires length-based failsafe when onend never arrives", async () => {
      // Mock speak that never calls onend
      mockSpeak = vi.fn();
      (window as any).speechSynthesis.speak = mockSpeak;

      const promise = speakSpeechSentence("Hi", 0.85);
      // Wait for failsafe (minimum 2.8s)
      await expect(promise).resolves.toBeUndefined();
    }, 4500);

    it("prioritizes Indian English voices in selection algorithm", () => {
      const voices: any[] = [
        { name: "Alex", lang: "en-US", voiceURI: "alex" },
        { name: "Microsoft Heera", lang: "en-IN", voiceURI: "heera" },
        { name: "David", lang: "en-GB", voiceURI: "david" },
      ];

      const best = selectBestVoice(voices);
      expect(best?.voiceURI).toBe("heera");
    });
  });
});
