import { describe, it, expect } from "vitest";
import {
  amountMinorToWords,
  integerRupeesToIndianWords,
  sanitizeCustomerName,
  formatCustomerName,
  buildPaymentSuccessSentence,
  buildRecognitionSentence,
  rupeesToMinor,
} from "@/lib/audio/amount-to-words";

describe("Indian Numbering System & Currency Phrasing", () => {
  describe("amountMinorToWords with required prompt table", () => {
    // Required table: 1, 50, 500, 1000, 100000, 150000, 1234567, 10000000, 500.50, 0.50, 1.01
    const testCases: [number, string, string][] = [
      [100, "1", "one rupee"],
      [5000, "50", "fifty rupees"],
      [50000, "500", "five hundred rupees"],
      [100000, "1000", "one thousand rupees"],
      [10000000, "100000", "one lakh rupees"],
      [15000000, "150000", "one lakh fifty thousand rupees"],
      [123456700, "1234567", "twelve lakh thirty-four thousand five hundred sixty-seven rupees"],
      [1000000000, "10000000", "one crore rupees"],
      [50050, "500.50", "five hundred rupees and fifty paise"],
      [50, "0.50", "fifty paise"],
      [101, "1.01", "one rupee and one paisa"],
    ];

    testCases.forEach(([amountMinor, displayRupees, expectedPhrase]) => {
      it(`correctly converts ₹${displayRupees} (${amountMinor} paise) to "${expectedPhrase}"`, () => {
        expect(amountMinorToWords(amountMinor)).toBe(expectedPhrase);
      });
    });

    it("handles singular vs plural units correctly", () => {
      expect(amountMinorToWords(100)).toBe("one rupee");
      expect(amountMinorToWords(200)).toBe("two rupees");
      expect(amountMinorToWords(1)).toBe("one paisa");
      expect(amountMinorToWords(2)).toBe("two paise");
      expect(amountMinorToWords(101)).toBe("one rupee and one paisa");
      expect(amountMinorToWords(102)).toBe("one rupee and two paise");
      expect(amountMinorToWords(201)).toBe("two rupees and one paisa");
      expect(amountMinorToWords(202)).toBe("two rupees and two paise");
    });

    it("handles non-INR currency with proper currency denomination", () => {
      expect(amountMinorToWords(50000, "USD").toLowerCase()).toContain("us dollar");
    });
  });

  describe("Customer Name Sanitization", () => {
    it("strips URLs and web addresses", () => {
      expect(sanitizeCustomerName("Amit Kumar https://evil.com/phish")).toBe("Amit Kumar");
      expect(sanitizeCustomerName("Pooja www.example.org")).toBe("Pooja");
    });

    it("strips emojis and special symbols", () => {
      expect(sanitizeCustomerName("Rohit Sharma 💳✨🎉")).toBe("Rohit Sharma");
      expect(sanitizeCustomerName("👑 Queen Bee")).toBe("Queen Bee");
    });

    it("strips ASCII control characters", () => {
      expect(sanitizeCustomerName("Deepak\x00\x08\x1bVerma")).toBe("DeepakVerma");
    });

    it("collapses multiple spaces and trims edges", () => {
      expect(sanitizeCustomerName("   Ananya    Gupta   ")).toBe("Ananya Gupta");
    });

    it("caps long names at 60 characters without breaking", () => {
      const veryLong = "Alexander Maximilian Bartholomew Montgomery Christopher Wellington the Third of Royal Estate";
      const sanitized = sanitizeCustomerName(veryLong);
      expect(sanitized.length).toBeLessThanOrEqual(60);
      expect(sanitized.startsWith("Alexander Maximilian")).toBe(true);
    });

    it("handles empty, null, or undefined values safely", () => {
      expect(sanitizeCustomerName("")).toBe("");
      expect(sanitizeCustomerName(null)).toBe("");
      expect(sanitizeCustomerName(undefined)).toBe("");
    });
  });

  describe("Name Style Formatting", () => {
    const raw = "Dr. Vikram Aditya Rathore";

    it("full style returns complete sanitized name", () => {
      expect(formatCustomerName(raw, "full")).toBe("Dr. Vikram Aditya Rathore");
    });

    it("first style returns first token only", () => {
      expect(formatCustomerName(raw, "first")).toBe("Dr.");
      expect(formatCustomerName("Siddharth Malhotra", "first")).toBe("Siddharth");
    });

    it("none style returns empty string", () => {
      expect(formatCustomerName(raw, "none")).toBe("");
    });
  });

  describe("Sentence Construction", () => {
    it("builds official sentence with customer name and full style", () => {
      const sentence = buildPaymentSuccessSentence(50000, "Vikram Malhotra", "full");
      expect(sentence).toBe("Payment of five hundred rupees completed successfully by Vikram Malhotra.");
    });

    it("builds official sentence with first-name style", () => {
      const sentence = buildPaymentSuccessSentence(50000, "Vikram Malhotra", "first");
      expect(sentence).toBe("Payment of five hundred rupees completed successfully by Vikram.");
    });

    it("builds official sentence with no name when style is 'none'", () => {
      const sentence = buildPaymentSuccessSentence(50000, "Vikram Malhotra", "none");
      expect(sentence).toBe("Payment of five hundred rupees completed successfully.");
    });

    it("never includes literal 'undefined' or 'null'", () => {
      expect(buildPaymentSuccessSentence(100000, "undefined")).toBe("Payment of one thousand rupees completed successfully.");
      expect(buildPaymentSuccessSentence(100000, "null")).toBe("Payment of one thousand rupees completed successfully.");
      expect(buildPaymentSuccessSentence(100000, null)).toBe("Payment of one thousand rupees completed successfully.");
      expect(buildPaymentSuccessSentence(100000, undefined)).toBe("Payment of one thousand rupees completed successfully.");
    });

    it("builds recognition sentence cleanly", () => {
      expect(buildRecognitionSentence("Priya Sharma", "full")).toBe("Priya Sharma recognized. Please proceed with payment.");
      expect(buildRecognitionSentence("Priya Sharma", "first")).toBe("Priya recognized. Please proceed with payment.");
      expect(buildRecognitionSentence(null)).toBe("Customer recognized. Please proceed with payment.");
    });
  });
});
