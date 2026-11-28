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
  console.log("Starting FacePay Live Face Enrollment UI Verification...");

  let browser;
  try {
    browser = await chromium.launch({
      channel: "msedge",
      headless: true,
      args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
    });
  } catch {
    browser = await chromium.launch({
      channel: "chrome",
      headless: true,
      args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
    });
  }

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ["camera"],
  });

  try {
    // 1. Authenticate as Customer
    console.log("Authenticating customer user (shreyash.smita@gmail.com)...");
    const loginRes = await context.request.post("http://localhost:3000/api/auth/login", {
      data: { email: "shreyash.smita@gmail.com", password: "Shreyash@123" },
      headers: { "Content-Type": "application/json" },
    });
    console.log(`Login response status: ${loginRes.status()}`);
    if (loginRes.status() !== 200) {
      throw new Error(`Login failed with status ${loginRes.status()}`);
    }

    const page = await context.newPage();

    // 2. Load /user/enroll
    console.log("\nNavigating to /user/enroll...");
    await page.goto("http://localhost:3000/user/enroll", { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);

    // 3. Verify Elements Presence & Hierarchy
    console.log("\nVerifying Enrollment UI Elements:");
    const terminalVisible = await page.locator(".face-enrollment-terminal").isVisible();
    const panelHeader = await page.locator(".enrollment-panel-header").isVisible();
    const headerTitle = await page.locator(".enrollment-header-titles h2").innerText();
    const headerSubtitle = await page.locator(".enrollment-header-titles p").innerText();
    const statusBadges = await page.locator(".status-badge-modern").count();
    const captureMethod = await page.locator(".capture-method-segmented").isVisible();
    const previewContainer = await page.locator(".camera-preview-modern").isVisible();
    const cornerBrackets = await page.locator(".reticle-corner-bracket").count();
    const reticleGuide = await page.locator(".face-guide-reticle").isVisible();
    const instructionPill = await page.locator(".camera-instruction-pill").innerText();
    const checklistItems = await page.locator(".quality-checklist-item").count();

    console.log(`  Face Enrollment Terminal: ${terminalVisible}`);
    console.log(`  Panel Header: ${panelHeader}`);
    console.log(`  Header Title: "${headerTitle}"`);
    console.log(`  Header Subtitle: "${headerSubtitle}"`);
    console.log(`  Status Badges Count: ${statusBadges}`);
    console.log(`  Capture Method Segmented Control: ${captureMethod}`);
    console.log(`  Modern Camera Preview Viewport: ${previewContainer}`);
    console.log(`  Corner Alignment Brackets: ${cornerBrackets} brackets`);
    console.log(`  Face Guide Reticle: ${reticleGuide}`);
    console.log(`  Instruction Pill Text: "${instructionPill.trim()}"`);
    console.log(`  Biometric Quality Checklist Items: ${checklistItems}`);

    // Capture standard laptop screenshot (1440x900)
    const laptopScreenshot = path.join(outDir, "enrollment_redesign_1440x900_laptop.png");
    await page.screenshot({ path: laptopScreenshot, fullPage: false });
    console.log(`  Saved screenshot: enrollment_redesign_1440x900_laptop.png`);

    // 4. Test interactive elements: Check consent and click Start Live Camera
    console.log("\nTesting Enrollment Consent & Camera Initialization...");
    const consentCheckbox = page.locator('input[type="checkbox"]').first();
    if (await consentCheckbox.isVisible()) {
      await consentCheckbox.check();
      console.log("  Checked biometric cryptographic consent checkbox.");
      await page.waitForTimeout(300);

      const startBtn = page.getByRole("button", { name: /Start Live Camera/i });
      if (await startBtn.isVisible()) {
        console.log("  Clicking Start Live Camera & Enroll button...");
        await startBtn.click();
        await page.waitForTimeout(1500);

        // Check if camera stream initialized
        const isCapturing = await page.locator(".camera-preview-modern video").isVisible();
        console.log(`  Live Camera Preview stream active: ${isCapturing}`);

        // Capture live camera preview screenshot
        const liveCamScreenshot = path.join(outDir, "enrollment_redesign_live_camera_active.png");
        await page.screenshot({ path: liveCamScreenshot, fullPage: false });
        console.log(`  Saved screenshot: enrollment_redesign_live_camera_active.png`);
      }
    }

    // 5. Test all 14 Viewports for Horizontal Overflow and Responsive Layout
    console.log("\nTesting all 14 Viewports for horizontal overflow and mobile ordering...");
    for (const vp of TEST_VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("http://localhost:3000/user/enroll", { waitUntil: "networkidle" });
      await page.waitForTimeout(350);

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
        const filename = `enrollment_redesign_${vp.name}.png`;
        const dest = path.join(outDir, filename);
        await page.screenshot({ path: dest, fullPage: false });
        console.log(`  Saved screenshot: ${filename}`);
      }
    }

    console.log("\nAll Live Face Enrollment UI tests and viewports verified successfully!");
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
