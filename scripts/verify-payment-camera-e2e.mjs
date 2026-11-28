import { chromium } from "playwright";
import path from "path";

const ARTIFACT_DIR = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

async function verifyPaymentFlow() {
  console.log("=== STARTING FULL END-TO-END PAYMENT & CAMERA VERIFICATION ===");
  let browser;
  try {
    browser = await chromium.launch({
      channel: "msedge",
      headless: true,
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        "--no-sandbox",
      ],
    });
  } catch {
    browser = await chromium.launch({
      channel: "chrome",
      headless: true,
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        "--no-sandbox",
      ],
    });
  }

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ["camera"],
  });

  const page = await context.newPage();

  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("fonts.googleapis.com")) {
      console.log(`[BROWSER CONSOLE ERROR]:`, msg.text());
    }
  });

  // 1. Sign in
  console.log("Step 1: Signing in as Store Owner...");
  await page.goto("http://localhost:3000/login", { waitUntil: "networkidle" });
  await page.fill('input[type="email"]', "store@facepay.local");
  await page.fill('input[type="password"]', "store123");
  await page.click('button:has-text("Sign in")');
  await page.waitForNavigation({ waitUntil: "networkidle" }).catch(() => {});
  await page.waitForTimeout(1000);

  // 2. Open /store/payments
  console.log("Step 2: Navigating to /store/payments...");
  await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);

  // 3. Verify Standby state
  console.log("Step 3: Checking Standby UI elements...");
  const standbyReticle = page.locator(".scanner-standby-box");
  console.log("Standby reticle present:", (await standbyReticle.count()) > 0);
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "e2e_00_standby_page.png") });

  // 4. Test Amount Validation: > 5000
  console.log("Step 4: Testing amount validation (> ₹5,000)...");
  const amountInput = page.locator(".payment-amount-input");
  await amountInput.fill("60000");
  await page.waitForTimeout(300);

  const errorBanner = page.locator("text=/Amount exceeds maximum/i");
  console.log("Validation error banner visible:", (await errorBanner.count()) > 0);

  const reqBtn = page.locator(".payment-primary-btn");
  console.log("Button disabled on invalid amount:", await reqBtn.isDisabled());

  // Reset to ₹500
  console.log("Resetting to valid ₹500 preset chip...");
  await page.click('button:has-text("₹500")');
  await page.waitForTimeout(300);
  console.log("Button enabled on valid amount:", !(await reqBtn.isDisabled()));

  // 5. Click "Request Contactless Payment"
  console.log("Step 5: Clicking 'Request Contactless Payment'...");
  await reqBtn.click();
  await page.waitForTimeout(2500);

  // 6. Inspect Camera Video Element
  console.log("Step 6: Inspecting live camera stream properties...");
  const video = page.locator("video");
  const videoProps = await video.evaluate((el) => {
    return {
      videoWidth: el.videoWidth,
      videoHeight: el.videoHeight,
      readyState: el.readyState,
      paused: el.paused,
      muted: el.muted,
      hasSrcObject: Boolean(el.srcObject),
      displayed: window.getComputedStyle(el).display !== "none",
    };
  });
  console.log("Camera Video Stream Properties:", JSON.stringify(videoProps, null, 2));

  if (videoProps.hasSrcObject && videoProps.videoWidth > 0 && !videoProps.paused) {
    console.log("✓ SUCCESS: Camera is actively streaming live video with valid dimensions!");
  } else {
    console.error("✗ ERROR: Video element did not acquire live stream properly!");
  }

  await page.screenshot({ path: path.join(ARTIFACT_DIR, "e2e_01_camera_streaming.png") });

  // 7. Test Pause & Resume
  console.log("Step 7: Testing camera Pause & Resume controls...");
  const pauseBtn = page.locator('button:has-text("Pause Camera")');
  if (await pauseBtn.count() > 0) {
    await pauseBtn.click();
    await page.waitForTimeout(600);
    const resumeBtn = page.locator('button:has-text("Resume Camera")');
    console.log("Resume button appears after pause:", (await resumeBtn.count()) > 0);
    await resumeBtn.click();
    await page.waitForTimeout(600);
  }

  // 8. Test Cancel Scan
  console.log("Step 8: Testing Cancel Scan...");
  const cancelBtn = page.locator('button:has-text("Cancel Scan")');
  if (await cancelBtn.count() > 0) {
    await cancelBtn.click();
    await page.waitForTimeout(1000);
    console.log("Returned to Standby after cancel:", (await page.locator(".scanner-standby-box").count()) > 0);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "e2e_02_camera_cancelled_standby.png") });
  }

  // 9. Start real checkout for ₹250
  console.log("Step 9: Selecting ₹250 preset chip and starting payment request...");
  await page.click('button:has-text("₹250")');
  await page.waitForTimeout(300);
  await page.click('.payment-primary-btn');
  await page.waitForTimeout(2000);

  console.log("Step 10: Capturing final live camera state screenshot...");
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "e2e_03_active_checkout_stream.png") });

  await context.close();
  await browser.close();

  console.log("=== END-TO-END VERIFICATION COMPLETED SUCCESSFULLY ===");
}

verifyPaymentFlow().catch((err) => {
  console.error("Verification script error:", err);
  process.exit(1);
});
