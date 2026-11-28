import { chromium } from "@playwright/test";
import path from "path";

const outDir = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

const VIEWPORTS = [
  { name: "1920x1080_desktop", width: 1920, height: 1080 },
  { name: "1901x870_user_screen", width: 1901, height: 870 },
  { name: "1600x900_laptop_large", width: 1600, height: 900 },
  { name: "1440x900_laptop_standard", width: 1440, height: 900 },
  { name: "1366x768_laptop_common", width: 1366, height: 768 },
  { name: "1280x720_laptop_compact", width: 1280, height: 720 },
  { name: "1024x768_tablet_landscape", width: 1024, height: 768 },
  { name: "820x1180_tablet_ipad_air", width: 820, height: 1180 },
  { name: "768x1024_tablet_ipad", width: 768, height: 1024 },
  { name: "430x932_mobile_pro_max", width: 430, height: 932 },
  { name: "390x844_mobile_iphone", width: 390, height: 844 },
  { name: "360x800_mobile_android", width: 360, height: 800 },
];

async function main() {
  console.log("Starting FacePay Store Owner Portal Payment Requests Verification...");

  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
  } catch {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });

  // Login as Store Owner
  const loginRes = await context.request.post("http://localhost:3000/api/auth/login", {
    data: { email: "store@facepay.local", password: "store123" },
    headers: { "Content-Type": "application/json" },
  });
  console.log("Store login status:", loginRes.status());

  const page = await context.newPage();

  // Test across all viewports
  for (const vp of VIEWPORTS) {
    console.log(`Testing viewport: ${vp.name} (${vp.width}x${vp.height})...`);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);

    // Measure alignment: title left vs left card left
    const titleBox = await page.locator("h1:has-text('Payment Requests')").boundingBox();
    const leftCard = await page.locator(".payment-requests-grid > div").first().boundingBox();
    const rightCard = await page.locator(".payment-requests-grid > div").nth(1).boundingBox();

    if (titleBox && leftCard) {
      console.log(
        `[${vp.name}] Alignment check: Title left=${titleBox.x.toFixed(1)}px | Left card left=${leftCard.x.toFixed(1)}px | Diff=${Math.abs(titleBox.x - leftCard.x).toFixed(1)}px`
      );
    }
    if (leftCard && rightCard && vp.width >= 1100) {
      console.log(
        `[${vp.name}] Side-by-side vertical alignment: Left card top=${leftCard.y.toFixed(1)}px | Right card top=${rightCard.y.toFixed(1)}px | Diff=${Math.abs(leftCard.y - rightCard.y).toFixed(1)}px`
      );
    }

    const filename = `store_payments_${vp.name}.png`;
    const dest = path.join(outDir, filename);
    await page.screenshot({ path: dest, fullPage: false });
    console.log(`Saved screenshot: ${filename}`);
  }

  // Interactive check: Click ₹500 chip, verify amount input updates, and trigger request
  console.log("Testing interaction on 1440x900...");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);

  const chip500 = page.locator("button:has-text('₹500')");
  if (await chip500.count()) {
    await chip500.click();
    console.log("Clicked ₹500 chip");
    await page.waitForTimeout(300);
    const amountVal = await page.locator("input[type='number']").inputValue();
    console.log("Amount input value after clicking ₹500:", amountVal);
  }

  const createBtn = page.locator("button:has-text('Request Contactless Payment')");
  if (await createBtn.count()) {
    await createBtn.click();
    console.log("Clicked Request Contactless Payment button...");
    await page.waitForTimeout(2000);
    const activeScanDest = path.join(outDir, "store_payments_active_scan_1440.png");
    await page.screenshot({ path: activeScanDest, fullPage: false });
    console.log("Saved active scan screenshot:", activeScanDest);
  }

  console.log("All viewport tests and interactions completed successfully!");
  await browser.close();
}

main().catch(console.error);
