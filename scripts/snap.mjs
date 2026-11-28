import { chromium } from "@playwright/test";
import path from "path";

const outDir = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

async function main() {
  console.log("Launching browser for Payment Requests verification...");
  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
  } catch {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }

  const storeContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });

  const storeLogin = await storeContext.request.post("http://localhost:3000/api/auth/login", {
    data: { email: "store@facepay.local", password: "store123" },
    headers: { "Content-Type": "application/json" },
  });
  console.log("Store login response:", storeLogin.status());

  const page = await storeContext.newPage();

  async function snap(filename, delay = 1500) {
    await page.waitForTimeout(delay);
    const dest = path.join(outDir, filename);
    await page.screenshot({ path: dest, fullPage: true });
    console.log(`Saved screenshot: ${dest}`);
  }

  // 1. Desktop 1440px - Standby
  console.log("Navigating to http://localhost:3000/store/payments (Desktop Standby)...");
  await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });
  await snap("07_store_payments.png");

  // Select quick chip ₹850
  console.log("Selecting ₹850 preset chip...");
  const chip850 = page.locator("button:has-text('₹850')");
  if (await chip850.count()) {
    await chip850.click();
    await snap("07_store_payments_chip_selected.png", 500);
  }

  // Click Request Contactless Payment button to trigger active scanning state
  console.log("Clicking Request Contactless Payment...");
  const requestBtn = page.locator("button:has-text('Request Contactless Payment')");
  if (await requestBtn.count()) {
    await requestBtn.click();
    // Wait for session creation & scanner frame to mount
    await snap("07_store_payments_awaiting_scan.png", 2500);
  }

  // 2. Tablet 1024px
  console.log("Resizing to Tablet 1024x768...");
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });
  await snap("13_tablet_store_payments.png");

  // 3. Mobile 390px
  console.log("Resizing to Mobile 390x844...");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });
  await snap("11_mobile_store_payments.png");

  console.log("Finished all payment requests verification captures successfully!");
  await browser.close();
}

main().catch(console.error);
