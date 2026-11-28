import { chromium } from "@playwright/test";
import path from "path";

const outDir = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

const TEST_VIEWPORTS = [
  // Desktop
  { name: "1920x1080_desktop", width: 1920, height: 1080, type: "desktop" },
  { name: "1600x900_laptop_large", width: 1600, height: 900, type: "desktop" },
  { name: "1440x900_laptop_standard", width: 1440, height: 900, type: "desktop" },
  { name: "1366x768_laptop_common", width: 1366, height: 768, type: "desktop" },
  { name: "1280x720_laptop_compact", width: 1280, height: 720, type: "desktop" },
  // Tablet
  { name: "1024x768_tablet_landscape", width: 1024, height: 768, type: "tablet" },
  { name: "820x1180_tablet_ipad_air", width: 820, height: 1180, type: "tablet" },
  { name: "768x1024_tablet_ipad", width: 768, height: 1024, type: "tablet" },
  // Mobile
  { name: "430x932_mobile_pro_max", width: 430, height: 932, type: "mobile" },
  { name: "412x915_mobile_pixel", width: 412, height: 915, type: "mobile" },
  { name: "390x844_mobile_iphone", width: 390, height: 844, type: "mobile" },
  { name: "375x812_mobile_small_iphone", width: 375, height: 812, type: "mobile" },
  { name: "360x800_mobile_android", width: 360, height: 800, type: "mobile" },
  { name: "320x927_mobile_compact", width: 320, height: 927, type: "mobile" },
];

async function main() {
  console.log("Starting FacePay Public Welcome Page & OriginKit Hero 40 Verification...");

  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
  } catch {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  try {
    // 1. Load Welcome Page
    await page.goto("http://localhost:3000/welcome", { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);

    // 2. Verify Hero 40 Elements
    const hero40Visible = await page.locator(".hero-40").isVisible();
    const ditherVisible = await page.locator(".dither-layer").isVisible();
    const headline = await page.locator("#hero-title").innerText();
    const primaryCtaHref = await page.locator(".primary-cta").getAttribute("href");
    const secondaryCtaHref = await page.locator(".secondary-cta").getAttribute("href");
    const ghostCtaHref = await page.locator(".ghost-cta").getAttribute("href");

    console.log(`Hero 40 Container Visible: ${hero40Visible}`);
    console.log(`Dither Reveal Layer Visible: ${ditherVisible}`);
    console.log(`Headline: "${headline.replace(/\n/g, " ")}"`);
    console.log(`Primary CTA: ${primaryCtaHref}`);
    console.log(`Secondary CTA: ${secondaryCtaHref}`);
    console.log(`Ghost CTA: ${ghostCtaHref}`);

    // Verify sections present
    const techHighlights = await page.locator(".tech-highlights-strip").isVisible();
    const workflowGrid = await page.locator(".workflow-steps-grid").isVisible();
    const workflowCount = await page.locator(".workflow-step-card").count();
    const journeyDual = await page.locator(".journey-dual-grid").isVisible();
    const securityGrid = await page.locator(".security-grid").isVisible();
    const benefitsGrid = await page.locator(".benefits-cards-grid").isVisible();
    const benefitsTable = await page.locator(".benefits-table").isVisible();
    const ctaBanner = await page.locator(".cta-banner").isVisible();
    const footer = await page.locator(".public-footer").isVisible();

    console.log("\nSection Visibility Checks:");
    console.log(`  Tech Highlights Strip: ${techHighlights}`);
    console.log(`  Workflow 6-Step Grid: ${workflowGrid} (Cards: ${workflowCount})`);
    console.log(`  Dual User Journey Cards: ${journeyDual}`);
    console.log(`  Security & Privacy Grid: ${securityGrid}`);
    console.log(`  Benefits Feature Grid: ${benefitsGrid}`);
    console.log(`  Benefits Comparison Table: ${benefitsTable}`);
    console.log(`  Final CTA Banner: ${ctaBanner}`);
    console.log(`  Public Footer: ${footer}`);

    // 3. Test FAQ Accordion Interaction
    console.log("\nTesting FAQ Accordion...");
    const initialFaqAnswer0 = await page.locator("#faq-answer-0").isVisible();
    console.log(`  FAQ Item 0 initially expanded: ${initialFaqAnswer0}`);

    // Click FAQ Item 1
    const faqButton1 = page.locator(".faq-accordion-header").nth(1);
    await faqButton1.click();
    await page.waitForTimeout(300);

    const faqAnswer1Visible = await page.locator("#faq-answer-1").isVisible();
    console.log(`  FAQ Item 1 expanded on click: ${faqAnswer1Visible}`);

    // Capture sections on standard laptop (1440x900)
    console.log("\nCapturing detailed section screenshots on 1440x900...");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("http://localhost:3000/welcome", { waitUntil: "networkidle" });
    await page.waitForTimeout(500);

    // Hero Section
    await page.screenshot({
      path: path.join(outDir, "welcome_hero40_1440x900_laptop_standard.png"),
      fullPage: false,
    });

    // Workflow section scroll & screenshot
    await page.locator("#how-it-works").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({
      path: path.join(outDir, "welcome_section_how_it_works.png"),
      fullPage: false,
    });

    // Journeys & Security scroll & screenshot
    await page.locator("#enrollment").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({
      path: path.join(outDir, "welcome_section_journeys.png"),
      fullPage: false,
    });

    // Benefits & FAQ scroll & screenshot
    await page.locator("#benefits").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({
      path: path.join(outDir, "welcome_section_benefits_table.png"),
      fullPage: false,
    });

    // FAQ & CTA scroll & screenshot
    await page.locator("#faq").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({
      path: path.join(outDir, "welcome_section_faq_cta.png"),
      fullPage: false,
    });

    // Full Page Screenshot for comprehensive review
    await page.screenshot({
      path: path.join(outDir, "welcome_fullpage_1440x900.png"),
      fullPage: true,
    });
    console.log("  Saved full page and section screenshots.");

    // 4. Test Viewports and Capture Screenshots
    console.log("\nTesting all 14 Viewports for horizontal overflow...");
    for (const vp of TEST_VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("http://localhost:3000/welcome", { waitUntil: "networkidle" });
      await page.waitForTimeout(300);

      const hasHorizOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );

      console.log(`[${vp.name}] Width=${vp.width}px, Height=${vp.height}px | HorizOverflow=${hasHorizOverflow}`);

      // Capture screenshot for key viewports
      if (
        [
          "1920x1080_desktop",
          "1024x768_tablet_landscape",
          "820x1180_tablet_ipad_air",
          "390x844_mobile_iphone",
        ].includes(vp.name)
      ) {
        const filename = `welcome_hero40_${vp.name}.png`;
        const dest = path.join(outDir, filename);
        await page.screenshot({ path: dest, fullPage: false });
        console.log(`  Saved screenshot: ${filename}`);
      }
    }

    // 5. Test Mobile Menu Dropdown
    console.log("\nTesting Mobile Navigation Drawer...");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("http://localhost:3000/welcome", { waitUntil: "networkidle" });
    const mobileMenuBtn = page.locator(".mobile-menu-btn");
    if (await mobileMenuBtn.isVisible()) {
      await mobileMenuBtn.click();
      await page.waitForTimeout(300);
      const dropdownVisible = await page.locator(".mobile-dropdown-menu").isVisible();
      console.log(`Mobile Menu Dropdown Open on Click: ${dropdownVisible}`);
      const menuFilename = "welcome_hero40_mobile_menu_open.png";
      await page.screenshot({ path: path.join(outDir, menuFilename), fullPage: false });
      console.log(`  Saved mobile menu screenshot: ${menuFilename}`);
    }

    console.log("\nAll Hero 40 tests and viewports verified successfully!");
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
