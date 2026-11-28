import { chromium } from "playwright";
import path from "path";

const ARTIFACT_DIR = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

const VIEWPORTS = [
  { name: "desktop_1920x1080", width: 1920, height: 1080 },
  { name: "desktop_1440x900", width: 1440, height: 900 },
  { name: "laptop_1280x800", width: 1280, height: 800 },
  { name: "tablet_1024x768", width: 1024, height: 768 },
  { name: "tablet_768x1024", width: 768, height: 1024 },
  { name: "mobile_390x844", width: 390, height: 844 },
  { name: "mobile_360x800", width: 360, height: 800 },
];

async function run() {
  console.log("=== Launching Playwright Verification Suite for Clean Welcome Page ===");
  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
  } catch {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }

  const results = [];

  for (const vp of VIEWPORTS) {
    console.log(`\nTesting viewport: ${vp.name} (${vp.width}x${vp.height})...`);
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

    await page.goto("http://localhost:3000/welcome", { waitUntil: "networkidle", timeout: 20000 });
    await page.waitForTimeout(600);

    // 1. Check for horizontal overflow
    const overflow = await page.evaluate(() => {
      const doc = document.documentElement;
      return {
        scrollWidth: doc.scrollWidth,
        clientWidth: doc.clientWidth,
        hasOverflow: doc.scrollWidth > doc.clientWidth,
      };
    });

    // 2. Check for removed decorative illustrations
    const hasCanvas = (await page.locator("canvas").count()) > 0;
    const hasOpticalScannerGuide = (await page.locator("text='Optical Scanner Guide'").count()) > 0;
    const hasFloatingDots = (await page.locator(".animate-spin").count()) > 0;

    // 3. Check for Heading & Brand
    const hasHeading = (await page.locator("h1:has-text('Your Face.')").count()) > 0;
    const hasPaymentHighlight = (await page.locator("h1 span:has-text('Your Payment.')").count()) > 0;

    // 4. Check for Action buttons
    const hasEnrollUserBtn = (await page.locator("a:has-text('Enroll Face as a User')").count()) > 0;
    const hasRegisterStoreBtn = (await page.locator("a:has-text('Register Store POS Terminal')").count()) > 0;
    const hasExploreBtn = (await page.locator("a:has-text('Explore FacePay')").count()) > 0;

    // 5. Test Interactive Journey Panel tabs
    const step1Tab = page.locator("#journey-tab-0");
    const step2Tab = page.locator("#journey-tab-1");
    const step3Tab = page.locator("#journey-tab-2");
    const hasJourneyTabs = (await step1Tab.count()) > 0 && (await step2Tab.count()) > 0;

    let journeyStepSwitched = false;
    if (hasJourneyTabs) {
      await step2Tab.click();
      await page.waitForTimeout(200);
      const isStep2Selected = (await step2Tab.getAttribute("aria-selected")) === "true";
      const hasStep2Text = (await page.locator("text='Step 02 of 03'").count()) > 0;
      journeyStepSwitched = isStep2Selected && hasStep2Text;
      // return to step 1
      await step1Tab.click();
      await page.waitForTimeout(100);
    }

    // 6. Test FAQ Accordion expand/collapse
    const faqBtn = page.locator("#faq-question-1");
    let faqExpanded = false;
    if ((await faqBtn.count()) > 0) {
      const initialExpanded = (await faqBtn.getAttribute("aria-expanded")) === "true";
      await faqBtn.click();
      await page.waitForTimeout(200);
      const afterClickExpanded = (await faqBtn.getAttribute("aria-expanded")) === "true";
      faqExpanded = initialExpanded !== afterClickExpanded;
    }

    // 7. Check for purple/violet computed styles on headings/buttons
    const hasPurple = await page.evaluate(() => {
      const allElements = document.querySelectorAll("h1, h2, h3, a, button, span, p");
      const purpleColors = ["rgb(128, 84, 214)", "rgb(185, 154, 232)", "rgb(128, 81, 232)", "rgb(147, 51, 234)"];
      for (const el of allElements) {
        const style = window.getComputedStyle(el);
        if (purpleColors.includes(style.color) || purpleColors.includes(style.backgroundColor)) {
          return true;
        }
      }
      return false;
    });

    // 8. Capture Screenshots
    const heroShotPath = path.join(ARTIFACT_DIR, `clean_welcome_${vp.name}_hero.png`);
    const fullShotPath = path.join(ARTIFACT_DIR, `clean_welcome_${vp.name}_fullpage.png`);
    await page.screenshot({ path: heroShotPath, fullPage: false });
    await page.screenshot({ path: fullShotPath, fullPage: true });

    results.push({
      viewport: vp.name,
      dimensions: `${vp.width}x${vp.height}`,
      hasOverflow: overflow.hasOverflow,
      scrollWidth: overflow.scrollWidth,
      clientWidth: overflow.clientWidth,
      consoleErrorsCount: consoleErrors.length,
      hasCanvas,
      hasOpticalScannerGuide,
      hasHeading,
      hasPaymentHighlight,
      hasEnrollUserBtn,
      hasRegisterStoreBtn,
      journeyStepSwitched,
      faqExpanded,
      hasPurple,
    });

    console.log(`  -> Overflow: ${overflow.hasOverflow ? "FAIL" : "PASS"}`);
    console.log(`  -> Console errors: ${consoleErrors.length}`);
    console.log(`  -> Canvas removed: ${!hasCanvas ? "PASS" : "FAIL"}`);
    console.log(`  -> Journey panel interactive: ${journeyStepSwitched ? "PASS" : "FAIL"}`);
    console.log(`  -> FAQ accordion interactive: ${faqExpanded ? "PASS" : "FAIL"}`);
    console.log(`  -> Purple colors detected: ${hasPurple ? "FAIL" : "PASS (none)"}`);

    await context.close();
  }

  // 9. Keyboard Accessibility Test on Journey Panel
  console.log("\nTesting Keyboard Navigation on Journey Panel...");
  const a11yContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const a11yPage = await a11yContext.newPage();
  await a11yPage.goto("http://localhost:3000/welcome", { waitUntil: "networkidle" });
  await a11yPage.focus("#journey-tab-0");
  await a11yPage.keyboard.press("ArrowRight");
  await a11yPage.waitForTimeout(200);
  const tab1Selected = (await a11yPage.locator("#journey-tab-1").getAttribute("aria-selected")) === "true";
  await a11yPage.keyboard.press("ArrowRight");
  await a11yPage.waitForTimeout(200);
  const tab2Selected = (await a11yPage.locator("#journey-tab-2").getAttribute("aria-selected")) === "true";
  await a11yPage.keyboard.press("Home");
  await a11yPage.waitForTimeout(200);
  const tab0SelectedAgain = (await a11yPage.locator("#journey-tab-0").getAttribute("aria-selected")) === "true";
  console.log(`  -> ArrowRight to Tab 1: ${tab1Selected ? "PASS" : "FAIL"}`);
  console.log(`  -> ArrowRight to Tab 2: ${tab2Selected ? "PASS" : "FAIL"}`);
  console.log(`  -> Home to Tab 0: ${tab0SelectedAgain ? "PASS" : "FAIL"}`);
  await a11yContext.close();

  // 10. Test Real Camera & Biometric Portal Routes for Regression
  console.log("\nVerifying real camera/biometric portal routes...");
  const portalContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const portalPage = await portalContext.newPage();
  
  // Test Store Payments POS route
  await portalPage.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle", timeout: 20000 });
  const storeLoaded = (await portalPage.locator("text='Point of Sale'").count()) > 0 || (await portalPage.locator("text='Terminal'").count()) > 0 || (await portalPage.locator("text='Customer Identification'").count()) > 0;
  console.log(`  -> Store Payments Terminal route (/store/payments): ${storeLoaded ? "PASS" : "CHECK"}`);

  // Test Customer Enrollment route
  await portalPage.goto("http://localhost:3000/user/enroll", { waitUntil: "networkidle", timeout: 20000 });
  const enrollLoaded = (await portalPage.locator("text='Face Enrollment'").count()) > 0 || (await portalPage.locator("text='Camera'").count()) > 0 || (await portalPage.locator("button:has-text('Start Camera')").count()) > 0;
  console.log(`  -> Customer Face Enrollment route (/user/enroll): ${enrollLoaded ? "PASS" : "CHECK"}`);

  await portalContext.close();
  await browser.close();

  console.log("\n=== Playwright Verification Results Summary ===");
  console.table(results);
}

run().catch((err) => {
  console.error("Verification script failed:", err);
  process.exit(1);
});
