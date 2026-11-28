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
  console.log("=== Launching Playwright Verification Suite for Refined Green/Teal Hero ===");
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

    // 1. Horizontal Overflow Check
    const overflow = await page.evaluate(() => {
      const doc = document.documentElement;
      return {
        scrollWidth: doc.scrollWidth,
        clientWidth: doc.clientWidth,
        hasOverflow: doc.scrollWidth > doc.clientWidth,
      };
    });

    // 2. Elements & Eyebrow Check
    const hasEyebrow = (await page.locator("text='NEXT-GEN BIOMETRIC PAYMENT INFRASTRUCTURE'").count()) > 0;
    const hasHeading = (await page.locator("h1:has-text('Your Face. Your Identity.')").count()) > 0;
    const hasPaymentHighlight = (await page.locator("h1 span:has-text('Your Payment.')").count()) > 0;

    // 3. CTA Routes Check
    const enrollUserBtn = page.locator("a:has-text('Enroll Face as a User')").first();
    const registerStoreBtn = page.locator("a:has-text('Register Store POS Terminal')").first();
    const exploreBtn = page.locator("a:has-text('Explore FacePay')").first();

    const enrollUserHref = (await enrollUserBtn.count()) > 0 ? await enrollUserBtn.getAttribute("href") : "";
    const registerStoreHref = (await registerStoreBtn.count()) > 0 ? await registerStoreBtn.getAttribute("href") : "";
    const exploreHref = (await exploreBtn.count()) > 0 ? await exploreBtn.getAttribute("href") : "";

    // 4. Feature Pills Check
    const hasFaceRecPill = (await page.locator("text='Face Recognition'").count()) > 0;
    const hasLivenessPill = (await page.locator("text='Live Liveness Detection'").count()) > 0;
    const hasLedgerPill = (await page.locator("text='Secure Payment Ledger'").count()) > 0;

    // 5. Biometric Identity Card Check
    const hasPassCard = (await page.locator("text='FacePay Pass'").count()) > 0;
    const hasCardDemo = (await page.locator("text='Demo Card'").count()) > 0;
    const hasCardCipher = (await page.locator("text='AES-256-GCM'").count()) > 0;

    // 6. SYNCED SHARED STATE TEST:
    // Left process indicator button for VERIFY -> updates right panel
    let syncLeftToRightPass = false;
    let syncRightToLeftPass = false;
    let disabledBoundsPass = false;

    const verifyBtn = page.locator("button:has-text('02 VERIFY')");
    if ((await verifyBtn.count()) > 0) {
      await verifyBtn.click();
      await page.waitForTimeout(200);
      const isStep2InPanel = (await page.locator("text='Step 02 of 03'").count()) > 0;
      const isTab2Selected = (await page.locator("#journey-tab-1").getAttribute("aria-selected")) === "true";
      syncLeftToRightPass = isStep2InPanel && isTab2Selected;

      // Click Right Tab 1 -> updates left indicator
      await page.locator("#journey-tab-0").click();
      await page.waitForTimeout(200);
      const isStep1InPanel = (await page.locator("text='Step 01 of 03'").count()) > 0;
      const isStep1BtnActive = (await page.locator("button:has-text('01 ENROLL')").getAttribute("class")).includes("bg-[#E6F7F3]");
      syncRightToLeftPass = isStep1InPanel && isStep1BtnActive;

      // Test Previous button disabled on Step 1
      const prevBtn = page.locator("button:has-text('Previous')");
      const isPrevDisabled = await prevBtn.isDisabled();

      // Go to Step 3
      await page.locator("button:has-text('03 PAY')").click();
      await page.waitForTimeout(200);
      const nextBtn = page.locator("button:has-text('Next Step')");
      const isNextDisabled = await nextBtn.isDisabled();
      disabledBoundsPass = isPrevDisabled && isNextDisabled;

      // Reset to Step 1
      await page.locator("button:has-text('01 ENROLL')").click();
      await page.waitForTimeout(100);
    }

    // 7. Check for Purple/Violet Computed Styles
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
    const heroShotPath = path.join(ARTIFACT_DIR, `refined_hero_${vp.name}.png`);
    const fullShotPath = path.join(ARTIFACT_DIR, `refined_fullpage_${vp.name}.png`);
    await page.screenshot({ path: heroShotPath, fullPage: false });
    await page.screenshot({ path: fullShotPath, fullPage: true });

    results.push({
      viewport: vp.name,
      dimensions: `${vp.width}x${vp.height}`,
      hasOverflow: overflow.hasOverflow,
      consoleErrorsCount: consoleErrors.length,
      hasEyebrow,
      hasHeading,
      enrollUserHref,
      registerStoreHref,
      syncLeftToRightPass,
      syncRightToLeftPass,
      disabledBoundsPass,
      hasPassCard,
      hasPurple,
    });

    console.log(`  -> Overflow: ${overflow.hasOverflow ? "FAIL" : "PASS"}`);
    console.log(`  -> Console errors: ${consoleErrors.length}`);
    console.log(`  -> Left -> Right Synced: ${syncLeftToRightPass ? "PASS" : "FAIL"}`);
    console.log(`  -> Right -> Left Synced: ${syncRightToLeftPass ? "PASS" : "FAIL"}`);
    console.log(`  -> Previous/Next disabled at ends: ${disabledBoundsPass ? "PASS" : "FAIL"}`);
    console.log(`  -> Purple colors detected: ${hasPurple ? "FAIL" : "PASS (none)"}`);

    await context.close();
  }

  // 9. Keyboard Accessibility & 3D Tilt Check on Desktop
  console.log("\nTesting Keyboard Navigation & 3D Tilt Interaction...");
  const a11yContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const a11yPage = await a11yContext.newPage();
  await a11yPage.goto("http://localhost:3000/welcome", { waitUntil: "networkidle" });
  
  // Test ArrowRight, ArrowLeft, Home, End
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

  // Test Mouse Tilt on Identity Card
  const identityCard = a11yPage.locator("text='FacePay Pass'").locator("xpath=ancestor::div[contains(@class, 'rounded-2xl bg-white')]");
  if ((await identityCard.count()) > 0) {
    const box = await identityCard.boundingBox();
    if (box) {
      await a11yPage.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.8);
      await a11yPage.waitForTimeout(100);
      const transformStyle = await identityCard.evaluate((el) => el.style.transform);
      console.log(`  -> Identity Card tilt transform active: ${transformStyle.includes("perspective") ? "PASS" : "FAIL"} (${transformStyle})`);
    }
  }

  await a11yContext.close();
  await browser.close();

  console.log("\n=== Playwright Verification Results Summary ===");
  console.table(results);
}

run().catch((err) => {
  console.error("Verification script failed:", err);
  process.exit(1);
});
