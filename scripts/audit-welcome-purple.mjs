import fs from "fs";
import path from "path";

const WELCOME_FILES = [
  "src/app/welcome/page.tsx",
  "src/app/welcome/welcome-content.tsx",
  "src/components/welcome/welcome-navbar.tsx",
  "src/components/welcome/biometric-3d-hero.tsx",
  "src/components/welcome/hero-info-strip.tsx",
  "src/components/welcome/features-section.tsx",
  "src/components/welcome/interactive-workflow.tsx",
  "src/components/welcome/enrollment-preview.tsx",
  "src/components/welcome/identification-preview.tsx",
  "src/components/welcome/customer-merchant-section.tsx",
  "src/components/welcome/security-grid.tsx",
  "src/components/welcome/benefits-comparison.tsx",
  "src/components/welcome/interactive-faq.tsx",
  "src/components/welcome/welcome-footer.tsx",
];

// Helper to convert hex to HSL
function hexToHsl(hex) {
  let cleanHex = hex.replace("#", "");
  if (cleanHex.length === 3) {
    cleanHex = cleanHex.split("").map((c) => c + c).join("");
  } else if (cleanHex.length === 8) {
    cleanHex = cleanHex.slice(0, 6);
  }
  if (cleanHex.length !== 6) return null;

  const r = parseInt(cleanHex.slice(0, 2), 16) / 255;
  const g = parseInt(cleanHex.slice(2, 4), 16) / 255;
  const b = parseInt(cleanHex.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h, s, l = (max + min) / 2;

  if (max === min) {
    h = s = 0; // achromatic
  } else {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h = Math.round(h * 60);
  }
  s = Math.round(s * 100);
  l = Math.round(l * 100);
  return { h, s, l };
}

const PURPLE_CLASS_REGEX = /\b(?:bg|text|border|ring|shadow|from|via|to|stroke|fill|accent|caret|selection)-(?:purple|violet|indigo|fuchsia)(?:-[a-z0-9/]+)?\b/gi;
const HEX_REGEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
const KEYWORD_REGEX = /\b(purple|violet|indigo|fuchsia)\b/gi;

let totalInstances = 0;
const resultsByFile = {};

for (const relPath of WELCOME_FILES) {
  const fullPath = path.resolve(relPath);
  if (!fs.existsSync(fullPath)) continue;

  const content = fs.readFileSync(fullPath, "utf-8");
  const lines = content.split("\n");
  const fileMatches = [];

  lines.forEach((line, lineIdx) => {
    const lineNum = lineIdx + 1;

    // Check Tailwind classes
    const classMatches = line.match(PURPLE_CLASS_REGEX);
    if (classMatches) {
      for (const m of classMatches) {
        fileMatches.push({ lineNum, type: "Tailwind Class", match: m, line: line.trim() });
      }
    }

    // Check Hex values with hue between 240 and 330, sat > 15
    const hexMatches = line.match(HEX_REGEX);
    if (hexMatches) {
      for (const hex of hexMatches) {
        const hsl = hexToHsl(hex);
        if (hsl && hsl.h >= 240 && hsl.h <= 330 && hsl.s >= 15) {
          fileMatches.push({ lineNum, type: "Hex Color", match: `${hex} (H:${hsl.h}°, S:${hsl.s}%, L:${hsl.l}%)`, line: line.trim() });
        }
      }
    }

    // Check Keywords if not already matched
    const keywords = line.match(KEYWORD_REGEX);
    if (keywords) {
      for (const kw of keywords) {
        // avoid double counting if part of tailwind class
        if (!classMatches || !classMatches.some(cm => cm.toLowerCase().includes(kw.toLowerCase()))) {
          fileMatches.push({ lineNum, type: "Keyword", match: kw, line: line.trim() });
        }
      }
    }
  });

  if (fileMatches.length > 0) {
    resultsByFile[relPath] = fileMatches;
    totalInstances += fileMatches.length;
  }
}

console.log("=== WELCOME PAGE PURPLE AUDIT RESULTS ===");
console.log(`Total purple instances found: ${totalInstances}\n`);

for (const [file, matches] of Object.entries(resultsByFile)) {
  console.log(`--- ${file} (${matches.length} instances) ---`);
  for (const m of matches) {
    console.log(`  Line ${m.lineNum} [${m.type}]: ${m.match}`);
  }
  console.log("");
}
