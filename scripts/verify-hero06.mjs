import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const ARTIFACT_DIR = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

const VIEWPORTS = [
  // Desktop
  { name: "desktop_1920x1080", width: 1920, height: 1080 },
  { name: "desktop_1600x900", width: 1600, height: 900 },
  { name: "desktop_1440x900", width: 1440, height: 900 },
  { name: "laptop_1366x768", width: 1366, height: 768 },
  // Tablet
  { name: "tablet_1024x768", width: 1024, height: 768 },
  { name: "tablet_820x1180", width: 820, height: 1180 },
  { name: "tablet_768x1024", width: 768, height: 1024 },
  // Mobile
  { name: "mobile_430x932", width: 430, height: 932 },
  { name: "mobile_390x844", width: 390, height: 844 },
  { name: "mobile_375x812", width: 375, height: 812 },
  { name: "mobile_360x800", width: 360, height: 800 },
  { name: "mobile_320x927", width: 320, height: 927 },
];

async function main() {
  console.log("Starting Playwright verification for Originkit Hero 06 on /welcome...");
  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
  } catch {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }
  const results = [];

  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    const consoleErrors = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        console.log(`Console error on ${vp.name}:`, msg.text());
        consoleErrors.push(msg.text());
      }
    });

    try {
      await page.goto("http://localhost:3000/welcome", { waitUntil: "networkidle", timeout: 15000 });
      await page.waitForTimeout(1000); // Allow animations to settle

      // Check for horizontal overflow
      const overflow = await page.evaluate(() => {
        const docEl = document.documentElement;
        return {
          scrollWidth: docEl.scrollWidth,
          clientWidth: docEl.clientWidth,
          hasOverflow: docEl.scrollWidth > docEl.clientWidth,
        };
      });

      // Verify essential Hero 06 elements
      const hasEyebrow = await page.locator("text=FACE BIOMETRIC PAYMENT EXPERIENCE").count() > 0;
      const hasHeading = await page.locator("h1:has-text('Your Face. Your Identity.')").count() > 0;
      const hasTealHeading = await page.locator("h1:has-text('Your Payment.')").count() > 0;
      const hasUserCta = await page.locator("a:has-text('Enroll Face as a User')").count() > 0;
      const hasStoreCta = await page.locator("a:has-text('Register Store POS Terminal')").count() > 0;
      const hasExploreCta = await page.locator("a:has-text('Explore FacePay')").count() > 0;
      const hasLens = await page.locator("img[alt='FacePay Biometric Camera Sensor']").count() > 0;
      const hasCanvas = await page.locator("canvas").count() > 0;

      // Capture screenshot for key viewports
      const screenshotViewports = [
        "desktop_1920x1080",
        "desktop_1440x900",
        "laptop_1366x768",
        "tablet_1024x768",
        "tablet_820x1180",
        "mobile_390x844",
        "mobile_320x927",
      ];

      if (screenshotViewports.includes(vp.name)) {
        const screenshotPath = path.join(ARTIFACT_DIR, `hero06_${vp.name}.png`);
        await page.screenshot({ path: screenshotPath, fullPage: false });
        console.log(`Saved screenshot: ${screenshotPath}`);
      }

      // Test mobile menu if on mobile
      let mobileMenuTested = false;
      if (vp.width <= 768) {
        const menuBtn = page.locator("button[aria-label='Open menu']");
        if (await menuBtn.isVisible()) {
          await menuBtn.click();
          await page.waitForTimeout(300);
          const menuOpen = await page.locator("nav ul.flex-col").first().isVisible();
          if (vp.name === "mobile_390x844") {
            const menuScreenshot = path.join(ARTIFACT_DIR, `hero06_mobile_menu_open.png`);
            await page.screenshot({ path: menuScreenshot });
            console.log(`Saved mobile menu screenshot: ${menuScreenshot}`);
          }
          // Close menu
          const closeBtn = page.locator("button[aria-label='Close menu']");
          if (await closeBtn.isVisible()) {
            await closeBtn.click();
            await page.waitForTimeout(200);
          }
          mobileMenuTested = true;
        }
      }

      results.push({
        viewport: vp.name,
        width: vp.width,
        height: vp.height,
        hasOverflow: overflow.hasOverflow,
        scrollWidth: overflow.scrollWidth,
        clientWidth: overflow.clientWidth,
        hasEyebrow,
        hasHeading,
        hasTealHeading,
        hasUserCta,
        hasStoreCta,
        hasExploreCta,
        hasLens,
        hasCanvas,
        consoleErrors: consoleErrors.length,
        mobileMenuTested,
      });

      console.log(`[PASS] ${vp.name} (${vp.width}x${vp.height}) - Overflow: ${overflow.hasOverflow}, Errors: ${consoleErrors.length}`);
    } catch (err) {
      console.error(`[FAIL] ${vp.name}:`, err.message);
      results.push({
        viewport: vp.name,
        error: err.message,
      });
    } finally {
      await context.close();
    }
  }

  // Full page screenshot at 1440x900
  const fullPageContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const fullPage = await fullPageContext.newPage();
  await fullPage.goto("http://localhost:3000/welcome", { waitUntil: "networkidle" });
  await fullPage.waitForTimeout(1000);
  const fullScreenshotPath = path.join(ARTIFACT_DIR, "hero06_fullpage_1440x900.png");
  await fullPage.screenshot({ path: fullScreenshotPath, fullPage: true });
  console.log(`Saved full page screenshot: ${fullScreenshotPath}`);
  await fullPageContext.close();

  await browser.close();
  console.log("\nSummary of all viewports:");
  console.table(results);
}

main().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
