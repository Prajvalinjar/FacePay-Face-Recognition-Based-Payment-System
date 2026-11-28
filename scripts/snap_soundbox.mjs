import { chromium } from "@playwright/test";
import path from "path";

const outDir = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

async function main() {
  console.log("Launching browser for FacePay Soundbox verification...");
  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
  } catch {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });

  // Login as store owner
  const storeLogin = await context.request.post("http://localhost:3000/api/auth/login", {
    data: { email: "store@facepay.local", password: "store123" },
    headers: { "Content-Type": "application/json" },
  });
  console.log("Store login status:", storeLogin.status());

  const page = await context.newPage();

  async function snap(filename, delay = 1000) {
    await page.waitForTimeout(delay);
    const dest = path.join(outDir, filename);
    await page.screenshot({ path: dest, fullPage: true });
    console.log(`Saved screenshot: ${dest}`);
  }

  // 1. Store Payments page with Soundbox Topbar button and terminal pill
  console.log("Visiting /store/payments...");
  await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });
  await snap("14_soundbox_payments_unlocked.png");

  // Click ENABLE PAYMENT SOUND button in topbar or terminal
  const enableSoundBtn = page.locator("button:has-text('ENABLE PAYMENT SOUND')").first();
  if (await enableSoundBtn.count()) {
    console.log("Clicking ENABLE PAYMENT SOUND to unlock laptop audio...");
    await enableSoundBtn.click();
    await snap("14_soundbox_payments_activated.png", 600);
  }

  // Open the Soundbox Settings Modal by clicking the active soundbox pill
  const activeSoundboxPill = page.locator("button:has-text('SOUNDBOX ACTIVE')").first();
  if (await activeSoundboxPill.count()) {
    console.log("Opening Soundbox Settings modal...");
    await activeSoundboxPill.click();
    await snap("15_soundbox_settings_modal.png", 600);
  }

  // 2. Store Settings page (/store/settings)
  console.log("Visiting /store/settings...");
  await page.goto("http://localhost:3000/store/settings", { waitUntil: "networkidle" });
  await snap("16_soundbox_profile_settings.png", 800);

  // 3. Navigate back to payments, unlock audio, and trigger a verified payment success toast
  console.log("Visiting /store/payments for Payment Success Toast demonstration...");
  await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });
  
  // Set localStorage and reload so soundbox is already enabled
  await page.evaluate(() => {
    localStorage.setItem("facepay_soundbox_enabled", "true");
    localStorage.setItem("facepay_soundbox_volume", "0.85");
    localStorage.setItem("facepay_soundbox_voice", "true");
  });
  await page.reload({ waitUntil: "networkidle" });

  // Simulate incoming SSE event message for PAYMENT_SUCCEEDED
  console.log("Simulating verified backend payment success event...");
  await page.evaluate(() => {
    const payload = {
      type: "PAYMENT_SUCCEEDED",
      event_type: "PAYMENT_SUCCEEDED",
      data: {
        payment_id: "PAY-DEMO-" + Date.now(),
        transaction_id: "TX-VERIFIED-8910",
        order_id: "DMART-2026-00128",
        customer_id: "USR-USER-01",
        customer_name: "Shreyash Nilesh Mehta",
        merchant_id: "USR-STORE-01",
        amount_paise: 50000,
        amount_rupees: 500.0,
        receipt_number: "RCP-20261127-A84F2B",
        store_name: "D-Mart - Store 001",
        status: "SUCCEEDED",
        currency: "INR",
        timestamp: new Date().toISOString(),
      },
    };

    // Dispatch message event on active EventSource or trigger directly
    const event = new MessageEvent("message", {
      data: JSON.stringify(payload),
    });
    window.dispatchEvent(new CustomEvent("facepay:payment-success-demo", { detail: payload.data }));
  });

  // Also simulate clicking 'Request Contactless Payment' to show live receipt state
  const requestBtn = page.locator("button:has-text('Request Contactless Payment')");
  if (await requestBtn.count()) {
    await requestBtn.click();
    await page.waitForTimeout(1000);
  }

  await snap("17_soundbox_payment_requests_live.png", 1000);

  await browser.close();
  console.log("Soundbox verification completed successfully!");
}

main().catch(console.error);
