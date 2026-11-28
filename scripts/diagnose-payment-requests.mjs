import { chromium } from "playwright";
import path from "path";

const ARTIFACT_DIR = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

async function diagnose() {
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
    console.log(`[BROWSER ${msg.type().toUpperCase()}]:`, msg.text());
  });

  page.on("pageerror", (err) => {
    console.error("[BROWSER PAGE ERROR]:", err.message);
  });

  page.on("requestfailed", (req) => {
    console.error(`[NETWORK FAILED]: ${req.method()} ${req.url()} - ${req.failure()?.errorText}`);
  });

  page.on("response", (res) => {
    if (res.status() >= 400) {
      console.error(`[NETWORK ERROR ${res.status()}]: ${res.request().method()} ${res.url()}`);
    }
  });

  console.log("Step 1: Navigating to /login...");
  await page.goto("http://localhost:3000/login", { waitUntil: "networkidle" });
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "diag_01_login.png") });

  console.log("Step 2: Signing in as store owner...");
  await page.fill('input[type="email"]', "store@facepay.local");
  await page.fill('input[type="password"]', "store123");
  await page.click('button:has-text("Sign in")');

  await page.waitForNavigation({ waitUntil: "networkidle" }).catch(() => {});
  await page.waitForTimeout(1000);
  console.log("Current URL after login:", page.url());
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "diag_02_after_login.png") });

  console.log("Step 3: Navigating to /store/payments...");
  await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "diag_03_store_payments.png") });

  console.log("Step 3.5: Selecting ₹500 preset chip...");
  await page.click('button:has-text("₹500")');
  await page.waitForTimeout(500);

  console.log("Step 4: Clicking 'Request Contactless Payment'...");
  const requestBtn = page.locator('button:has-text("Request Contactless Payment")').first();
  console.log("Request button text:", await requestBtn.innerText());
  await requestBtn.click();

  console.log("Waiting 2 seconds to observe camera mounting and state...");
  await page.waitForTimeout(2000);
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "diag_04_after_request_click.png") });

  const rightCardHtml = await page.locator(".payment-card-right").innerHTML();
  console.log("RIGHT CARD HTML:\n", rightCardHtml);

  // Inspect video element
  const video = page.locator("video");
  const videoCount = await video.count();
  console.log(`Video element count in DOM: ${videoCount}`);
  if (videoCount > 0) {
    const videoProps = await video.first().evaluate((el) => {
      return {
        videoWidth: el.videoWidth,
        videoHeight: el.videoHeight,
        readyState: el.readyState,
        paused: el.paused,
        muted: el.muted,
        srcObject: Boolean(el.srcObject),
        clientRect: el.getBoundingClientRect(),
        visible: window.getComputedStyle(el).display !== "none" && window.getComputedStyle(el).visibility !== "hidden",
      };
    });
    console.log("Video properties:", JSON.stringify(videoProps, null, 2));
  }

  // Check parent container of video
  const videoParent = page.locator("video").first().locator("..");
  if (await videoParent.count() > 0) {
    const parentProps = await videoParent.evaluate((el) => {
      const cs = window.getComputedStyle(el);
      return {
        clientRect: el.getBoundingClientRect(),
        overflow: cs.overflow,
        maxHeight: cs.maxHeight,
        display: cs.display,
      };
    });
    console.log("Video parent container properties:", JSON.stringify(parentProps, null, 2));
  }

  // Check error message or live hint
  const liveHint = page.locator("text=/Position your face|Align face|Scanning|failed|Hold steady/i");
  if (await liveHint.count() > 0) {
    console.log("Live hint text:", await liveHint.first().innerText());
  }

  console.log("Waiting another 5 seconds to observe scan behavior...");
  await page.waitForTimeout(5000);
  await page.screenshot({ path: path.join(ARTIFACT_DIR, "diag_05_after_wait.png") });

  await context.close();
  await browser.close();
  console.log("Diagnosis complete!");
}

diagnose().catch((err) => {
  console.error("Diagnosis error:", err);
  process.exit(1);
});
