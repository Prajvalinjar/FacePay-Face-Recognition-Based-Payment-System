import { chromium } from "playwright";
import path from "path";

const ARTIFACT_DIR = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

const VIEWPORTS = [
  { name: "desktop_1920x1080", width: 1920, height: 1080 },
  { name: "desktop_1600x900", width: 1600, height: 900 },
  { name: "desktop_1440x900", width: 1440, height: 900 },
  { name: "laptop_1280x800", width: 1280, height: 800 },
  { name: "tablet_1024x768", width: 1024, height: 768 },
  { name: "tablet_768x1024", width: 768, height: 1024 },
  { name: "mobile_390x844", width: 390, height: 844 },
  { name: "mobile_360x800", width: 360, height: 800 },
];

async function main() {
  console.log("Starting comprehensive Playwright verification for FacePay Welcome Page Redesign...");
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
      if (msg.type() === "error" && !msg.text().includes("ERR_NAME_NOT_RESOLVED")) {
        consoleErrors.push(msg.text());
      }
    });

    try {
      await page.goto("http://localhost:3000/welcome", { waitUntil: "networkidle", timeout: 15000 });
      await page.waitForTimeout(600);

      // 1. Check for horizontal overflow
      const overflow = await page.evaluate(() => {
        const docEl = document.documentElement;
        return {
          scrollWidth: docEl.scrollWidth,
          clientWidth: docEl.clientWidth,
          hasOverflow: docEl.scrollWidth > docEl.clientWidth,
        };
      });

      // 2. Verify Key Elements
      const hasCanvas = (await page.locator("canvas[aria-label*='3D Biometric']").count()) > 0;
      const hasEyebrow = (await page.locator("text=NEXT-GEN BIOMETRIC PAYMENT INFRASTRUCTURE").count()) > 0;
      const hasHeading = (await page.locator("h1:has-text('Your Face.')").count()) > 0;
      const hasPaymentTeal = (await page.locator("h1 span:has-text('Your Payment.')").count()) > 0;
      
      // 3 Action Buttons
      const hasUserCta = (await page.locator("a:has-text('Enroll Face as a User')").count()) > 0;
      const hasStoreCta = (await page.locator("a:has-text('Register Store POS Terminal')").count()) > 0;
      const hasExploreCta = (await page.locator("a:has-text('Explore FacePay')").count()) > 0;

      // 4 Floating Cards in Hero
      const hasCardRecognition = (await page.locator("text=FACE RECOGNITION").count()) > 0;
      const hasCardArcFace = (await page.locator("text=ARCFACE").count()) > 0;
      const hasCardLiveness = (await page.locator("text=LIVE LIVENESS").count()) > 0;
      const hasCardSecureIdentity = (await page.locator("text=SECURE IDENTITY").count()) > 0;

      // Hero Information Strip
      const hasInfoStripAuth = (await page.locator("text=Facial Biometric Authentication").count()) > 0;
      const hasInfoStripEmbed = (await page.locator("text=512-Dimensional Face Embeddings").count()) > 0;
      const hasInfoStripLiveness = (await page.locator("text=Liveness Verification").count()) > 0;
      const hasInfoStripLedger = (await page.locator("text=Secure Transaction Ledger").count()) > 0;

      // Platform Capabilities Section
      const hasFeaturesTitle = (await page.locator("text=Everything You Need for Smarter Payments").count()) > 0;

      // How It Works
      const hasWorkflow = (await page.locator("#how-it-works").count()) > 0;
      const hasStep1 = (await page.locator("text=Enroll Your Face").count()) > 0;
      const hasStep2 = (await page.locator("text=Verify Your Identity").count()) > 0;
      const hasStep3 = (await page.locator("text=Complete Your Payment").count()) > 0;

      // Customer and Merchant Section
      const hasCustomerCard = (await page.locator("text=For Customers").count()) > 0;
      const hasStoreCard = (await page.locator("text=For Store Owners").count()) > 0;

      // Other Sections
      const hasEnrollment = (await page.locator("#enrollment").count()) > 0;
      const hasIdentification = (await page.locator("#identification").count()) > 0;
      const hasSecurity = (await page.locator("#security").count()) > 0;
      const hasSecurityTitle = (await page.locator("text=Security at the Core of Every Payment").count()) > 0;
      const hasBenefits = (await page.locator("#benefits").count()) > 0;
      const hasFaq = (await page.locator("#faq").count()) > 0;
      const hasFooter = (await page.locator("footer").count()) > 0;

      // Test FAQ Accordion click
      const faqItem1 = page.locator("#faq button").first();
      await faqItem1.click();
      await page.waitForTimeout(150);

      // Mobile Menu Toggle test
      if (vp.width < 1024) {
        const menuBtn = page.locator("button[aria-label*='navigation menu']").first();
        if (await menuBtn.isVisible()) {
          await menuBtn.click();
          await page.waitForTimeout(200);
          if (vp.name === "mobile_390x844") {
            const menuPath = path.join(ARTIFACT_DIR, "welcome_redesign_mobile_menu_open.png");
            await page.screenshot({ path: menuPath });
            console.log(`Saved mobile menu screenshot: ${menuPath}`);
          }
          await menuBtn.click(); // Close
          await page.waitForTimeout(200);
        }
      }

      // Capture screenshot
      const shotPath = path.join(ARTIFACT_DIR, `welcome_redesign_${vp.name}.png`);
      await page.screenshot({ path: shotPath });
      console.log(`Saved viewport screenshot: ${shotPath}`);

      if (vp.name === "desktop_1440x900") {
        const fullpagePath = path.join(ARTIFACT_DIR, "welcome_redesign_fullpage_1440x900.png");
        await page.screenshot({ path: fullpagePath, fullPage: true });
        console.log(`Saved fullpage screenshot: ${fullpagePath}`);
      }

      results.push({
        viewport: vp.name,
        width: vp.width,
        height: vp.height,
        hasOverflow: overflow.hasOverflow,
        scrollWidth: overflow.scrollWidth,
        clientWidth: overflow.clientWidth,
        hasCanvas,
        hasEyebrow,
        hasHeading,
        hasPaymentTeal,
        hasUserCta,
        hasStoreCta,
        hasExploreCta,
        floatingCards: {
          recognition: hasCardRecognition,
          arcFace: hasCardArcFace,
          liveness: hasCardLiveness,
          secureIdentity: hasCardSecureIdentity,
        },
        infoStrip: {
          auth: hasInfoStripAuth,
          embed: hasInfoStripEmbed,
          liveness: hasInfoStripLiveness,
          ledger: hasInfoStripLedger,
        },
        featuresSection: hasFeaturesTitle,
        workflow: {
          section: hasWorkflow,
          step1: hasStep1,
          step2: hasStep2,
          step3: hasStep3,
        },
        rolesSection: {
          customer: hasCustomerCard,
          store: hasStoreCard,
        },
        securityTitle: hasSecurityTitle,
        sections: {
          enrollment: hasEnrollment,
          identification: hasIdentification,
          security: hasSecurity,
          benefits: hasBenefits,
          faq: hasFaq,
          footer: hasFooter,
        },
        consoleErrors: consoleErrors.length,
      });
    } catch (err) {
      console.error(`Error verifying ${vp.name}:`, err);
      results.push({ viewport: vp.name, error: err.message });
    } finally {
      await context.close();
    }
  }

  await browser.close();
  console.log("\n--- Verification Results ---");
  console.log(JSON.stringify(results, null, 2));

  const anyOverflow = results.some((r) => r.hasOverflow);
  const anyError = results.some((r) => r.consoleErrors > 0 || r.error);
  if (anyOverflow || anyError) {
    console.error("FAIL: Issues detected during verification.");
    process.exit(1);
  } else {
    console.log("SUCCESS: All viewports passed with 0 overflow and 0 errors!");
  }
}

main();
