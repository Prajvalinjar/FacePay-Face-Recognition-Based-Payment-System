import { chromium } from "playwright";
import path from "path";
import fs from "fs";

const ARTIFACT_DIR = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

const SECTIONS = [
  { name: "01_navbar", selector: "header" },
  { name: "02_hero", selector: "section:has(h1)" },
  { name: "03_how_it_works", selector: "#how-it-works" },
  { name: "04_features", selector: "#features" },
  { name: "05_roles", selector: "#roles" },
  { name: "06_enrollment", selector: "#face-enrollment" },
  { name: "07_identification", selector: "#identification" },
  { name: "08_security", selector: "#security" },
  { name: "09_benefits", selector: "#benefits" },
  { name: "10_faq", selector: "#faq" },
  { name: "11_cta_banner", selector: "section:has(h2:text('Ready to experience'))" },
  { name: "12_footer", selector: "footer" },
];

function checkPurpleInPage(page) {
  return page.evaluate(() => {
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

    function isPurple(hsl) {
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
        if (isPurple(hsl)) {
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

      const shadow = cs.boxShadow;
      if (shadow && shadow !== "none") {
        const hsl = parseRgb(shadow);
        if (isPurple(hsl)) {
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
}

async function runCompleteVerification() {
  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
  } catch {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }

  console.log("=== STEP 1: DESKTOP AUDIT & CAPTURE (1440x900) ===");
  const deskContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const deskPage = await deskContext.newPage();
  await deskPage.goto("http://localhost:3000/welcome", { waitUntil: "networkidle", timeout: 25000 });
  await deskPage.waitForTimeout(1000);

  // Full page screenshot
  await deskPage.screenshot({ path: path.join(ARTIFACT_DIR, "after_welcome_desktop_1440x900_full.png"), fullPage: true });

  // Initial computed check
  let initialPurples = await checkPurpleInPage(deskPage);
  console.log(`Desktop initial computed purple count: ${initialPurples.length}`);
  if (initialPurples.length > 0) {
    console.error("Purples detected on initial load:", initialPurples);
  }

  // Interactive tests:
  // 1. Payment Journey tabs
  console.log("Testing Payment Journey tabs...");
  const tabs = ["01", "02", "03"];
  for (const tabNumber of tabs) {
    const tabButton = deskPage.locator(`button:has-text("${tabNumber}")`).first();
    if (await tabButton.count() > 0) {
      await tabButton.click();
      await deskPage.waitForTimeout(300);
      const tabPurples = await checkPurpleInPage(deskPage);
      if (tabPurples.length > 0) {
        console.error(`Purples detected during tab ${tabNumber}:`, tabPurples);
      }
    }
  }

  // 2. Benefits tab switcher
  console.log("Testing Benefits tab switcher...");
  const merchantTab = deskPage.locator('button:has-text("For Merchants")').first();
  if (await merchantTab.count() > 0) {
    await merchantTab.click();
    await deskPage.waitForTimeout(300);
    const benPurples = await checkPurpleInPage(deskPage);
    if (benPurples.length > 0) {
      console.error("Purples detected on Benefits For Merchants:", benPurples);
    }
  }

  // 3. FAQ accordion toggles
  console.log("Testing FAQ accordion toggles...");
  const faqButtons = deskPage.locator("#faq button");
  const faqCount = await faqButtons.count();
  for (let i = 0; i < Math.min(faqCount, 4); i++) {
    await faqButtons.nth(i).click();
    await deskPage.waitForTimeout(200);
  }
  const faqPurples = await checkPurpleInPage(deskPage);
  console.log(`FAQ interaction computed purple count: ${faqPurples.length}`);

  // Section screenshots
  for (const sec of SECTIONS) {
    try {
      const el = deskPage.locator(sec.selector).first();
      if (await el.count() > 0) {
        await el.screenshot({ path: path.join(ARTIFACT_DIR, `after_desktop_${sec.name}.png`) });
      }
    } catch (e) {
      console.warn(`Could not capture desktop ${sec.name}:`, e.message);
    }
  }

  await deskContext.close();

  // === STEP 2: TABLET AUDIT & CAPTURE (768x1024) ===
  console.log("=== STEP 2: TABLET AUDIT & CAPTURE (768x1024) ===");
  const tabContext = await browser.newContext({ viewport: { width: 768, height: 1024 } });
  const tabPage = await tabContext.newPage();
  await tabPage.goto("http://localhost:3000/welcome", { waitUntil: "networkidle", timeout: 25000 });
  await tabPage.waitForTimeout(1000);
  await tabPage.screenshot({ path: path.join(ARTIFACT_DIR, "after_welcome_tablet_768x1024_full.png"), fullPage: true });
  const tabAuditPurples = await checkPurpleInPage(tabPage);
  console.log(`Tablet computed purple count: ${tabAuditPurples.length}`);
  await tabContext.close();

  // === STEP 3: MOBILE AUDIT & CAPTURE (390x844) ===
  console.log("=== STEP 3: MOBILE AUDIT & CAPTURE (390x844) ===");
  const mobContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mobPage = await mobContext.newPage();
  await mobPage.goto("http://localhost:3000/welcome", { waitUntil: "networkidle", timeout: 25000 });
  await mobPage.waitForTimeout(1000);
  await mobPage.screenshot({ path: path.join(ARTIFACT_DIR, "after_welcome_mobile_390x844_full.png"), fullPage: true });

  const mobPurples = await checkPurpleInPage(mobPage);
  console.log(`Mobile initial computed purple count: ${mobPurples.length}`);

  // Test mobile menu drawer
  const menuButton = mobPage.locator('button[aria-label*="navigation" i], button:has(svg)').first();
  if (await menuButton.count() > 0) {
    await menuButton.click();
    await mobPage.waitForTimeout(300);
    const menuPurples = await checkPurpleInPage(mobPage);
    console.log(`Mobile menu open computed purple count: ${menuPurples.length}`);
    await mobPage.screenshot({ path: path.join(ARTIFACT_DIR, "after_mobile_menu_open.png") });
    await menuButton.click();
    await mobPage.waitForTimeout(200);
  }

  // Mobile section screenshots
  for (const sec of SECTIONS) {
    try {
      const el = mobPage.locator(sec.selector).first();
      if (await el.count() > 0) {
        await el.screenshot({ path: path.join(ARTIFACT_DIR, `after_mobile_${sec.name}.png`) });
      }
    } catch (e) {
      console.warn(`Could not capture mobile ${sec.name}:`, e.message);
    }
  }

  await mobContext.close();

  // === STEP 4: VERIFY PORTAL INTEGRITY ===
  console.log("=== STEP 4: PORTAL INTEGRITY CHECKS ===");
  const portalContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const portalPage = await portalContext.newPage();

  // Login page
  console.log("Checking /login...");
  await portalPage.goto("http://localhost:3000/login", { waitUntil: "networkidle", timeout: 20000 });
  await portalPage.screenshot({ path: path.join(ARTIFACT_DIR, "portal_check_login.png") });
  console.log("Login page rendered successfully.");

  // Register page (User)
  console.log("Checking /register?role=user...");
  await portalPage.goto("http://localhost:3000/register?role=user", { waitUntil: "networkidle", timeout: 20000 });
  await portalPage.screenshot({ path: path.join(ARTIFACT_DIR, "portal_check_register_user.png") });
  console.log("Register User page rendered successfully.");

  // Register page (Store)
  console.log("Checking /register?role=store...");
  await portalPage.goto("http://localhost:3000/register?role=store", { waitUntil: "networkidle", timeout: 20000 });
  await portalPage.screenshot({ path: path.join(ARTIFACT_DIR, "portal_check_register_store.png") });
  console.log("Register Store page rendered successfully.");

  await portalContext.close();
  await browser.close();

  console.log("=== ALL THEME VERIFICATION CHECKS COMPLETE ===");
}

runCompleteVerification().catch((err) => {
  console.error("Verification error:", err);
  process.exit(1);
});
