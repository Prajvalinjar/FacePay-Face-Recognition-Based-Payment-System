import { chromium } from "playwright";
import path from "path";
import fs from "fs";

const ARTIFACT_DIR = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

function parseColorToHsl(colorStr) {
  if (!colorStr || colorStr === "transparent" || colorStr === "rgba(0, 0, 0, 0)") return null;

  // rgb/rgba
  const rgbMatch = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (rgbMatch) {
    const r = parseInt(rgbMatch[1], 10) / 255;
    const g = parseInt(rgbMatch[2], 10) / 255;
    const b = parseInt(rgbMatch[3], 10) / 255;
    const a = rgbMatch[4] !== undefined ? parseFloat(rgbMatch[4]) : 1;
    if (a === 0) return null;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h = 0, s = 0, l = (max + min) / 2;

    if (max !== min) {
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
    return { h, s, l, a, raw: colorStr };
  }
  return null;
}

function isPurple(hsl) {
  if (!hsl) return false;
  // Hue 240 to 330 deg, sat > 15%, lightness between 5% and 95%
  return hsl.h >= 240 && hsl.h <= 330 && hsl.s >= 15 && hsl.l >= 5 && hsl.l <= 95;
}

async function auditPage() {
  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
  } catch {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  console.log("Navigating to http://localhost:3000/welcome...");
  await page.goto("http://localhost:3000/welcome", { waitUntil: "networkidle", timeout: 25000 });
  await page.waitForTimeout(1000);

  // Take full desktop baseline
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "baseline_welcome_desktop_1440x900_full.png"), fullPage: true });

  // Section screenshots
  const sectionIds = [
    "nav",
    "hero",
    "how-it-works",
    "features",
    "roles",
    "face-enrollment",
    "identification",
    "security",
    "benefits",
    "faq",
    "cta",
    "footer",
  ];

  // Audit computed styles across all DOM elements
  const detectedPurples = await page.evaluate(() => {
    function parseRgb(colorStr) {
      if (!colorStr || colorStr === "transparent" || colorStr === "rgba(0, 0, 0, 0)") return null;
      const m = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!m) return null;
      const r = parseInt(m[1], 10) / 255;
      const g = parseInt(m[2], 10) / 255;
      const b = parseInt(m[3], 10) / 255;
      const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
      if (a === 0) return null;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      let h = 0, s = 0, l = (max + min) / 2;

      if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
          case r: h = (g - b) / d + (g < b ? 6 : 0); break;
          case g: h = (b - r) / d + 2; break;
          case b: h = (r - g) / d + 4; break;
        }
        h = Math.round(h * 60);
      }
      return { h, s: Math.round(s * 100), l: Math.round(l * 100), a, raw: colorStr };
    }

    function checkPurple(hsl) {
      return hsl && hsl.h >= 240 && hsl.h <= 330 && hsl.s >= 15 && hsl.l >= 5 && hsl.l <= 95;
    }

    const results = [];
    const all = document.querySelectorAll("*");

    all.forEach((el) => {
      const cs = window.getComputedStyle(el);
      const props = ["color", "backgroundColor", "borderColor", "outlineColor", "fill", "stroke"];

      props.forEach((prop) => {
        const val = cs[prop];
        const hsl = parseRgb(val);
        if (checkPurple(hsl)) {
          results.push({
            tag: el.tagName.toLowerCase(),
            class: el.className ? String(el.className).slice(0, 80) : "",
            id: el.id || "",
            text: el.innerText ? el.innerText.slice(0, 40).trim() : "",
            prop,
            val,
            hsl,
          });
        }
      });

      // Check box-shadow
      const shadow = cs.boxShadow;
      if (shadow && shadow !== "none") {
        const hsl = parseRgb(shadow);
        if (checkPurple(hsl)) {
          results.push({
            tag: el.tagName.toLowerCase(),
            class: el.className ? String(el.className).slice(0, 80) : "",
            prop: "boxShadow",
            val: shadow,
            hsl,
          });
        }
      }
    });

    return results;
  });

  console.log(`Computed-style purple check found: ${detectedPurples.length} instances.`);
  if (detectedPurples.length > 0) {
    console.log(JSON.stringify(detectedPurples.slice(0, 20), null, 2));
  }

  // Also take Mobile baseline
  const mobContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mobPage = await mobContext.newPage();
  await mobPage.goto("http://localhost:3000/welcome", { waitUntil: "networkidle", timeout: 25000 });
  await mobPage.waitForTimeout(1000);
  await mobPage.screenshot({ path: path.join(ARTIFACT_DIR, "baseline_welcome_mobile_390x844_full.png"), fullPage: true });

  await mobContext.close();
  await context.close();
  await browser.close();

  console.log("Audit and baseline capture completed successfully!");
}

auditPage().catch((err) => {
  console.error("Audit failed:", err);
  process.exit(1);
});
