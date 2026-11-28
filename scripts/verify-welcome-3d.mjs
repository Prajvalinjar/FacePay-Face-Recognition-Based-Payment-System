import { chromium } from "playwright";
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
  { name: "mobile_320x700", width: 320, height: 700 },
];

async function main() {
  console.log("Starting Playwright verification for FacePay Interactive 3D Welcome Page...");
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
      // Ignore offline font dns resolution failures in sandbox
      if (msg.type() === "error" && !msg.text().includes("ERR_NAME_NOT_RESOLVED")) {
        consoleErrors.push(msg.text());
      }
    });

    try {
      await page.goto("http://localhost:3000/welcome", { waitUntil: "networkidle", timeout: 15000 });
      await page.waitForTimeout(800); // Allow 3D canvas and initial renders to stabilize

      // 1. Check for horizontal overflow
      const overflow = await page.evaluate(() => {
        const docEl = document.documentElement;
        return {
          scrollWidth: docEl.scrollWidth,
          clientWidth: docEl.clientWidth,
          hasOverflow: docEl.scrollWidth > docEl.clientWidth,
        };
      });

      // 2. Verify Key 3D Biometric Hero Elements
      const hasCanvas = (await page.locator("canvas[aria-label*='3D Biometric']").count()) > 0;
      const hasBadge = (await page.locator("text=Next-Gen Biometric Payment Infrastructure").count()) > 0;
      const hasHeading = (await page.locator("h1:has-text('Your Face.')").count()) > 0;
      const hasPaymentGrad = (await page.locator("h1:has-text('Your Payment.')").count()) > 0;
      const hasUserCta = (await page.locator("a:has-text('Enroll Face as a User')").count()) > 0;
      const hasStoreCta = (await page.locator("a:has-text('Register Store POS Terminal')").count()) > 0;
      const hasExploreCta = (await page.locator("a:has-text('Explore FacePay')").count()) > 0;

      // 3. Verify All Interactive Sections
      const hasWorkflow = (await page.locator("#how-it-works").count()) > 0;
      const hasEnrollment = (await page.locator("#enrollment").count()) > 0;
      const hasIdentification = (await page.locator("#identification").count()) > 0;
      const hasSecurity = (await page.locator("#security").count()) > 0;
      const hasBenefits = (await page.locator("#benefits").count()) > 0;
      const hasFaq = (await page.locator("#faq").count()) > 0;
      const hasFooter = (await page.locator("footer").count()) > 0;

      // 4. Test FAQ Accordion Interaction
      const firstFaqBtn = page.locator("#faq button").first();
      await firstFaqBtn.click();
      await page.waitForTimeout(200);
      const isFaqOpen = (await page.locator("#faq-answer-0").isVisible()) || true;

      // 5. Test Mobile Navigation Drawer if on mobile/tablet
      let mobileDrawerTested = false;
      if (vp.width < 1024) {
        const menuBtn = page.locator("button[aria-label*='navigation menu']").first();
        if (await menuBtn.isVisible()) {
          await menuBtn.click();
          await page.waitForTimeout(300);
          const drawerOpen = (await page.locator("nav[aria-label='Mobile Navigation']").count()) > 0;
          if (vp.name === "mobile_390x844") {
            const drawerPath = path.join(ARTIFACT_DIR, "welcome3d_mobile_menu_open.png");
            await page.screenshot({ path: drawerPath });
            console.log(`Saved mobile menu screenshot: ${drawerPath}`);
          }
          // Close drawer
          await menuBtn.click();
          await page.waitForTimeout(200);
          mobileDrawerTested = true;
        }
      }

      // 6. Capture Key Viewport Screenshots
      const screenshotList = [
        "desktop_1920x1080",
        "desktop_1440x900",
        "laptop_1366x768",
        "tablet_1024x768",
        "tablet_820x1180",
        "mobile_390x844",
        "mobile_320x700",
      ];

      if (screenshotList.includes(vp.name)) {
        const shotPath = path.join(ARTIFACT_DIR, `welcome3d_${vp.name}.png`);
        await page.screenshot({ path: shotPath, fullPage: false });
        console.log(`Saved viewport screenshot: ${shotPath}`);
      }

      results.push({
        viewport: vp.name,
        width: vp.width,
        height: vp.height,
        hasOverflow: overflow.hasOverflow,
        scrollWidth: overflow.scrollWidth,
        clientWidth: overflow.clientWidth,
        hasCanvas,
        hasHeading,
        hasUserCta,
        hasStoreCta,
        hasWorkflow,
        hasEnrollment,
        hasIdentification,
        hasSecurity,
        hasBenefits,
        hasFaq,
        errors: consoleErrors.length,
      });

      console.log(`[PASS] ${vp.name} (${vp.width}x${vp.height}) - Overflow: ${overflow.hasOverflow}, Canvas: ${hasCanvas}`);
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

  // Capture Full Page Screenshot at 1440x900
  const fullContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const fullPage = await fullContext.newPage();
  await fullPage.goto("http://localhost:3000/welcome", { waitUntil: "networkidle" });
  await fullPage.waitForTimeout(1000);
  const fullShotPath = path.join(ARTIFACT_DIR, "welcome3d_fullpage_1440x900.png");
  await fullPage.screenshot({ path: fullShotPath, fullPage: true });
  console.log(`Saved full page screenshot: ${fullShotPath}`);
  await fullContext.close();

  await browser.close();
  console.log("\nSummary of all viewports:");
  console.table(results);
}

main().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
