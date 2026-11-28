import { chromium } from "@playwright/test";
import path from "path";

const outDir = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

const DESKTOP_VIEWPORTS = [
  { name: "1917x903_user_reference", width: 1917, height: 903 },
  { name: "1920x1080_desktop", width: 1920, height: 1080 },
  { name: "1600x900_laptop_large", width: 1600, height: 900 },
  { name: "1440x900_laptop_standard", width: 1440, height: 900 },
  { name: "1366x768_laptop_common", width: 1366, height: 768 },
  { name: "1280x720_laptop_compact", width: 1280, height: 720 },
];

const RESPONSIVE_VIEWPORTS = [
  { name: "1024x768_tablet_landscape", width: 1024, height: 768 },
  { name: "820x1180_tablet_ipad_air", width: 820, height: 1180 },
  { name: "390x844_mobile_iphone", width: 390, height: 844 },
];

async function main() {
  console.log("================================================================");
  console.log("VERIFYING FIT-TO-SCREEN & RESPONSIVENESS ON PAYMENT REQUESTS PAGE");
  console.log("================================================================");

  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
  } catch {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }

  const context = await browser.newContext({ viewport: { width: 1917, height: 903 } });

  // Login as Store Owner
  const loginRes = await context.request.post("http://localhost:3000/api/auth/login", {
    data: { email: "store@facepay.local", password: "store123" },
    headers: { "Content-Type": "application/json" },
  });
  console.log("Store login status:", loginRes.status());

  const page = await context.newPage();

  // 1. Verify Desktop Fit-to-Screen (Target: 1917x903 and all laptops)
  console.log("\n--- Checking Desktop / Laptop Viewports (Target: 0px page scroll) ---");
  for (const vp of DESKTOP_VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });
    await page.waitForTimeout(500);

    const metrics = await page.evaluate(() => {
      const doc = document.documentElement;
      const body = document.body;
      const innerHeight = window.innerHeight;
      const innerWidth = window.innerWidth;
      const scrollHeight = Math.max(doc.scrollHeight, body.scrollHeight);
      const scrollWidth = Math.max(doc.scrollWidth, body.scrollWidth);
      const hasVerticalScroll = scrollHeight > innerHeight + 1.5;
      const hasHorizontalScroll = scrollWidth > innerWidth + 1.5;

      const mainEl = document.querySelector(".main");
      const leftCard = document.querySelector(".payment-card-left");
      const rightCard = document.querySelector(".payment-card-right");
      const primaryBtn = document.querySelector(".payment-primary-btn");
      const scannerBox = document.querySelector(".scanner-standby-box");

      const leftRect = leftCard ? leftCard.getBoundingClientRect() : null;
      const rightRect = rightCard ? rightCard.getBoundingClientRect() : null;
      const btnRect = primaryBtn ? primaryBtn.getBoundingClientRect() : null;

      return {
        innerHeight,
        scrollHeight,
        hasVerticalScroll,
        scrollOverhang: Math.max(0, scrollHeight - innerHeight),
        hasHorizontalScroll,
        leftBottom: leftRect ? leftRect.bottom : 0,
        rightBottom: rightRect ? rightRect.bottom : 0,
        btnBottom: btnRect ? btnRect.bottom : 0,
        btnVisibleWithinViewport: btnRect ? btnRect.bottom <= innerHeight : false,
        bothCardsWithinViewport: leftRect && rightRect ? Math.max(leftRect.bottom, rightRect.bottom) <= innerHeight : false,
      };
    });

    console.log(
      `[${vp.name} (${vp.width}x${vp.height})] ` +
      `Vertical Scroll: ${metrics.hasVerticalScroll ? "YES (overhang " + metrics.scrollOverhang.toFixed(1) + "px)" : "NO (FIT 100%)"} | ` +
      `Horizontal Scroll: ${metrics.hasHorizontalScroll ? "YES" : "NO"} | ` +
      `Primary Button Visible: ${metrics.btnVisibleWithinViewport} (btnBottom=${metrics.btnBottom.toFixed(1)}px, vpHeight=${metrics.innerHeight}px) | ` +
      `Cards Within Screen: ${metrics.bothCardsWithinViewport}`
    );

    // Save screenshot
    const filename = `store_payments_fit_${vp.name}.png`;
    await page.screenshot({ path: path.join(outDir, filename), fullPage: false });
    console.log(`Saved screenshot: ${filename}`);
  }

  // 2. Test Interactive Preset Chip Clicks
  console.log("\n--- Testing Preset Chips Interaction ---");
  await page.setViewportSize({ width: 1917, height: 903 });
  await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });
  await page.waitForTimeout(400);

  // Click ₹500 chip
  const chip500 = page.locator(".payment-chip:has-text('₹500')");
  await chip500.click();
  await page.waitForTimeout(200);
  const inputVal = await page.locator(".payment-amount-input").inputValue();
  const btnText = await page.locator(".payment-primary-btn").innerText();
  console.log(`Clicked ₹500 chip -> Input value: ${inputVal} | Primary button text: "${btnText}"`);

  // Click ₹5,000 chip
  const chip5000 = page.locator(".payment-chip:has-text('₹5,000')");
  await chip5000.click();
  await page.waitForTimeout(200);
  const inputVal5k = await page.locator(".payment-amount-input").inputValue();
  console.log(`Clicked ₹5,000 chip -> Input value: ${inputVal5k}`);

  // 3. Test Responsive Viewports (Tablet and Mobile)
  console.log("\n--- Checking Responsive Tablet & Mobile Viewports ---");
  for (const vp of RESPONSIVE_VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });
    await page.waitForTimeout(500);

    const hasHorizontalScroll = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 1.5;
    });

    console.log(`[${vp.name} (${vp.width}x${vp.height})] Horizontal Scroll: ${hasHorizontalScroll ? "YES (BUG)" : "NO (OK)"}`);
    const filename = `store_payments_fit_${vp.name}.png`;
    await page.screenshot({ path: path.join(outDir, filename), fullPage: false });
    console.log(`Saved screenshot: ${filename}`);
  }

  await context.close();
  await browser.close();
  console.log("\nFit-to-screen verification completed successfully!");
}

main().catch(console.error);
