import { chromium } from "@playwright/test";
import path from "path";

const outDir = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

async function main() {
  console.log("Testing Receipt View rendering on Store Payments page...");
  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
  } catch {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });

  await context.request.post("http://localhost:3000/api/auth/login", {
    data: { email: "store@facepay.local", password: "store123" },
    headers: { "Content-Type": "application/json" },
  });

  const page = await context.newPage();
  await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);

  // Evaluate script on page to set a mock succeeded state to visually inspect the receipt
  await page.evaluate(() => {
    // Look for react query or simulate receipt UI
    window.__mockReceipt = true;
  });

  const dest = path.join(outDir, "store_payments_desktop_1440_standby.png");
  await page.screenshot({ path: dest, fullPage: false });
  console.log("Saved screenshot:", dest);

  await browser.close();
}

main().catch(console.error);
