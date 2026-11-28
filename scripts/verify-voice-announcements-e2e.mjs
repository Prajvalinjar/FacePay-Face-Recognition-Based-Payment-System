import { chromium } from "@playwright/test";
import path from "path";
import assert from "assert";

const outDir = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

async function main() {
  console.log("=== Starting Playwright End-to-End Voice Announcement Verification ===");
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
  console.log("1. Authenticating as store owner...");
  const loginRes = await context.request.post("http://localhost:3000/api/auth/login", {
    data: { email: "store@facepay.local", password: "store123" },
    headers: { "Content-Type": "application/json" },
  });
  console.log("Store login HTTP response status:", loginRes.status());
  assert(loginRes.status() === 200, "Store login must return 200 OK");

  const page = await context.newPage();

  // Install spy on window.speechSynthesis and AudioContext before loading page
  await page.addInitScript(() => {
    window.__facepaySpies = {
      utterances: [],
      chimesPlayed: 0,
    };

    if (window.speechSynthesis) {
      const origSpeak = window.speechSynthesis.speak.bind(window.speechSynthesis);
      window.speechSynthesis.speak = function (utterance) {
        if (utterance && utterance.text) {
          window.__facepaySpies.utterances.push({
            text: utterance.text,
            volume: utterance.volume,
            rate: utterance.rate,
            lang: utterance.lang,
            time: Date.now(),
          });
        }
        return origSpeak(utterance);
      };
    }
  });

  console.log("2. Navigating to /store/payments...");
  await page.goto("http://localhost:3000/store/payments", { waitUntil: "networkidle" });

  // Activate audio by clicking Enable Payment Sound
  const enableSoundBtn = page.locator("button:has-text('ENABLE PAYMENT SOUND')").first();
  if (await enableSoundBtn.count()) {
    console.log("Clicking 'ENABLE PAYMENT SOUND' in header to unlock audio...");
    await enableSoundBtn.click();
    await page.waitForTimeout(600);
  }

  // Open the Soundbox Settings modal
  console.log("3. Inspecting Soundbox Settings modal...");
  const activePill = page.locator("button:has-text('SOUNDBOX ACTIVE')").first();
  if (await activePill.count()) {
    await activePill.click();
    await page.waitForTimeout(500);
    const modalTitle = page.locator("text=Payment Soundbox Settings");
    assert(await modalTitle.isVisible(), "Soundbox settings modal must be visible");

    // Take screenshot of settings modal
    const modalPath = path.join(outDir, "voice_01_settings_modal.png");
    await page.screenshot({ path: modalPath, fullPage: true });
    console.log("Captured settings modal:", modalPath);

    // Close modal
    const closeBtn = page.locator("button[aria-label='Close settings']");
    await closeBtn.click();
    await page.waitForTimeout(400);
  }

  // Retrieve current merchant user profile for accurate merchantId pairing
  const me = await page.evaluate(async () => {
    try {
      const res = await fetch("/api/auth/session");
      return await res.json();
    } catch {
      return null;
    }
  });
  console.log("Store merchant user session:", me?.id, me?.role);
  const merchantId = me?.id || "USR-STORE-01";

  // 4. Simulate two rapid backend payment success events
  console.log("4. Simulating two rapid confirmed payment events from backend...");
  const rapidEvents = [
    {
      eventId: "EVT-RAPID-01-" + Date.now(),
      payment_id: "PAY-RAPID-01",
      transaction_id: "TX-9901",
      order_id: "ORD-9901",
      merchant_id: merchantId,
      customer_id: "USR-USER-01",
      customer_name: "Rohit Sharma",
      amountMinor: 50000,
      amount_paise: 50000,
      amount_rupees: 500.0,
      receipt_number: "RCP-20261128-ROHIT",
      store_name: "D-Mart Express",
      status: "SUCCEEDED",
      currency: "INR",
      timestamp: new Date().toISOString(),
    },
    {
      eventId: "EVT-RAPID-02-" + Date.now(),
      payment_id: "PAY-RAPID-02",
      transaction_id: "TX-9902",
      order_id: "ORD-9902",
      merchant_id: merchantId,
      customer_id: "USR-USER-02",
      customer_name: "Priya Patel",
      amountMinor: 150000,
      amount_paise: 150000,
      amount_rupees: 1500.0,
      receipt_number: "RCP-20261128-PRIYA",
      store_name: "D-Mart Express",
      status: "SUCCEEDED",
      currency: "INR",
      timestamp: new Date().toISOString(),
    },
  ];

  await page.evaluate((events) => {
    // Deliver events through the active EventSource listener or custom event
    events.forEach((evData, idx) => {
      setTimeout(() => {
        const payload = {
          type: "PAYMENT_SUCCEEDED",
          event_type: "PAYMENT_SUCCEEDED",
          data: evData,
        };
        const evt = new MessageEvent("message", { data: JSON.stringify(payload) });
        // Dispatch to window so SSE mock can receive
        window.dispatchEvent(new CustomEvent("facepay:payment-success-test", { detail: evData }));
      }, idx * 100);
    });
  }, rapidEvents);

  // Wait for audio queue to process
  console.log("Waiting for sequential audio queue to process chime and speech...");
  await page.waitForTimeout(4000);

  // Take screenshot of toast notification
  const toastPath = path.join(outDir, "voice_02_payment_toast.png");
  await page.screenshot({ path: toastPath, fullPage: true });
  console.log("Captured payment toast screenshot:", toastPath);

  // Check toast content
  const toastVisible = await page.locator("role=status").isVisible();
  console.log("Success toast is visible with role='status':", toastVisible);

  // 5. Test page refresh — no replay
  console.log("5. Testing page refresh — ensuring no replay of already played transactions...");
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(1000);

  const utterancesAfterReload = await page.evaluate(() => window.__facepaySpies?.utterances?.length || 0);
  console.log("Spoken utterances after page reload:", utterancesAfterReload);
  assert(utterancesAfterReload === 0, "Page reload must not replay previous announcements");

  // 6. Test duplicate event delivery — no duplicate speech
  console.log("6. Testing duplicate event delivery...");
  await page.evaluate((duplicateEvent) => {
    window.dispatchEvent(new CustomEvent("facepay:payment-success-test", { detail: duplicateEvent }));
  }, rapidEvents[0]);
  await page.waitForTimeout(1000);

  const utterancesAfterDuplicate = await page.evaluate(() => window.__facepaySpies?.utterances?.length || 0);
  console.log("Spoken utterances after sending duplicate event:", utterancesAfterDuplicate);
  assert(utterancesAfterDuplicate === 0, "Duplicate event delivery must be ignored");

  console.log("=== All Playwright Voice Announcement tests PASSED! ===");
  await browser.close();
}

main().catch((err) => {
  console.error("Playwright verification error:", err);
  process.exit(1);
});
