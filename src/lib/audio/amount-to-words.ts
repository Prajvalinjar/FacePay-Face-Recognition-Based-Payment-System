/**
 * Indian Numbering System to Words Converter & Voice Text Builder
 *
 * Implements strict integer paise math (amountMinor) to eliminate floating-point rounding errors.
 * Formats according to Indian grouping (crore, lakh, thousand, hundred) with singular/plural rules
 * (rupee/rupees, paisa/paise).
 */

const ONES: string[] = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];

const TENS: string[] = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

/**
 * Converts a number under 100 to words (e.g. 34 -> "thirty-four", 15 -> "fifteen")
 */
function convertUnderHundred(n: number): string {
  if (n < 20) return ONES[n];
  const tensPart = TENS[Math.floor(n / 10)];
  const onesPart = ONES[n % 10];
  return onesPart ? `${tensPart}-${onesPart}` : tensPart;
}

/**
 * Converts a number under 1000 to words (e.g. 567 -> "five hundred sixty-seven")
 */
function convertUnderThousand(n: number): string {
  if (n === 0) return "";
  const hundreds = Math.floor(n / 100);
  const remainder = n % 100;

  const parts: string[] = [];
  if (hundreds > 0) {
    parts.push(`${ONES[hundreds]} hundred`);
  }
  if (remainder > 0) {
    parts.push(convertUnderHundred(remainder));
  }
  return parts.join(" ");
}

/**
 * Converts any non-negative integer rupee amount to Indian words
 * (Crore, Lakh, Thousand, Hundred)
 */
export function integerRupeesToIndianWords(rupees: number): string {
  if (rupees === 0) return "zero";
  if (rupees < 0) return `minus ${integerRupeesToIndianWords(Math.abs(rupees))}`;

  let num = Math.floor(rupees);
  const parts: string[] = [];

  // Crores (1,00,00,000+)
  const crores = Math.floor(num / 10000000);
  if (crores > 0) {
    parts.push(`${integerRupeesToIndianWords(crores)} crore`);
    num %= 10000000;
  }

  // Lakhs (1,00,000 to 99,99,999)
  const lakhs = Math.floor(num / 100000);
  if (lakhs > 0) {
    parts.push(`${convertUnderHundred(lakhs)} lakh`);
    num %= 100000;
  }

  // Thousands (1,000 to 99,999)
  const thousands = Math.floor(num / 1000);
  if (thousands > 0) {
    parts.push(`${convertUnderHundred(thousands)} thousand`);
    num %= 1000;
  }

  // Hundreds & remainder (1 to 999)
  if (num > 0) {
    parts.push(convertUnderThousand(num));
  }

  return parts.join(" ").trim();
}

/**
 * Converts amountMinor (integer paise) to natural Indian spoken currency phrase.
 * e.g.:
 * - 100 (₹1) -> "one rupee"
 * - 50000 (₹500) -> "five hundred rupees"
 * - 50 (₹0.50) -> "fifty paise"
 * - 50050 (₹500.50) -> "five hundred rupees and fifty paise"
 * - 101 (₹1.01) -> "one rupee and one paisa"
 * - 15000000 (₹150,000) -> "one lakh fifty thousand rupees"
 */
export function amountMinorToWords(amountMinor: number, currency = "INR"): string {
  if (isNaN(amountMinor) || amountMinor <= 0) {
    return currency === "INR" ? "zero rupees" : "zero";
  }

  const safeMinor = Math.round(amountMinor);
  const upperCurr = currency.toUpperCase();

  // If non-INR currency, use Intl.DisplayNames where available
  if (upperCurr !== "INR") {
    let currName = upperCurr;
    try {
      if (typeof Intl !== "undefined" && "DisplayNames" in Intl) {
        const dn = new Intl.DisplayNames(["en"], { type: "currency" });
        currName = dn.of(upperCurr) || upperCurr;
      }
    } catch {}
    const major = safeMinor / 100;
    return `${major.toFixed(2)} ${currName}`;
  }

  const rupees = Math.floor(safeMinor / 100);
  const paise = safeMinor % 100;

  const rupeeUnit = rupees === 1 ? "rupee" : "rupees";
  const paisaUnit = paise === 1 ? "paisa" : "paise";

  if (rupees > 0 && paise > 0) {
    const rupeeWords = integerRupeesToIndianWords(rupees);
    const paiseWords = convertUnderHundred(paise);
    return `${rupeeWords} ${rupeeUnit} and ${paiseWords} ${paisaUnit}`;
  }

  if (rupees > 0) {
    const rupeeWords = integerRupeesToIndianWords(rupees);
    return `${rupeeWords} ${rupeeUnit}`;
  }

  // Paise only (< 1 rupee)
  const paiseWords = convertUnderHundred(paise);
  return `${paiseWords} ${paisaUnit}`;
}

/**
 * Helper to convert rupee numbers (potentially decimal) to amountMinor
 */
export function rupeesToMinor(rupees: number): number {
  return Math.round(rupees * 100);
}

/**
 * Sanitizes customer name for speech synthesis:
 * - Strips control characters, invisible chars
 * - Strips emojis and pictographs
 * - Strips URLs and domains
 * - Collapses excessive whitespace
 * - Caps at 60 characters
 */
export function sanitizeCustomerName(name?: string | null): string {
  if (!name || typeof name !== "string") return "";

  let cleaned = name
    // Strip URLs
    .replace(/https?:\/\/\S+/gi, "")
    // Strip common domain patterns like foo.com or www.foo.com
    .replace(/\b[a-z0-9.-]+\.[a-z]{2,}\b/gi, "")
    // Strip emoji and symbol surrogates
    .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, "")
    // Strip control characters (ASCII 0-31 and 127)
    .replace(/[\x00-\x1F\x7F]/g, "")
    // Collapse whitespace
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length > 60) {
    cleaned = cleaned.slice(0, 60).trim();
  }

  return cleaned;
}

export type NameStyle = "full" | "first" | "none";

/**
 * Formats a sanitized customer name according to the merchant's preference
 */
export function formatCustomerName(rawName?: string | null, style: NameStyle = "full"): string {
  if (style === "none") return "";
  const sanitized = sanitizeCustomerName(rawName);
  if (!sanitized) return "";

  if (style === "first") {
    const first = sanitized.split(" ")[0];
    return first || sanitized;
  }

  return sanitized;
}

/**
 * Builds the official FacePay speech sentence from payment event metadata:
 * "Payment of {amountPhrase} completed successfully by {name}."
 * Or without name:
 * "Payment of {amountPhrase} completed successfully."
 */
export function buildPaymentSuccessSentence(
  amountMinor: number,
  customerName?: string | null,
  style: NameStyle = "full",
  currency = "INR",
): string {
  const amountPhrase = amountMinorToWords(amountMinor, currency);
  const formattedName = formatCustomerName(customerName, style);

  if (formattedName && formattedName.toLowerCase() !== "undefined" && formattedName.toLowerCase() !== "null") {
    return `Payment of ${amountPhrase} completed successfully by ${formattedName}.`;
  }

  return `Payment of ${amountPhrase} completed successfully.`;
}

/**
 * Builds the optional recognition announcement:
 * "[Name] recognized. Please proceed with payment."
 */
export function buildRecognitionSentence(
  customerName?: string | null,
  style: NameStyle = "full",
): string {
  const formattedName = formatCustomerName(customerName, style === "none" ? "first" : style);
  if (formattedName && formattedName.toLowerCase() !== "undefined" && formattedName.toLowerCase() !== "null") {
    return `${formattedName} recognized. Please proceed with payment.`;
  }
  return "Customer recognized. Please proceed with payment.";
}
