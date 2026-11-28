import { chromium } from "@playwright/test";
import path from "path";

const outDir = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

async function main() {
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

  // Inject a mock activeNotification into the DOM directly to capture the exact layout of the toast
  await page.evaluate(() => {
    const toast = document.createElement("div");
    toast.innerHTML = `
      <div style="position: fixed; top: 84px; right: 24px; z-index: 9999; width: 420px; max-width: calc(100vw - 32px); background: linear-gradient(145deg, #0f172a, #1e293b); color: #ffffff; border-radius: 16px; border: 1px solid rgba(16, 185, 129, 0.4); box-shadow: 0 20px 40px -10px rgba(0, 0, 0, 0.5), 0 0 25px rgba(16, 185, 129, 0.25); overflow: hidden;">
        <div style="background: linear-gradient(90deg, #059669, #10b981); padding: 10px 16px; display: flex; align-items: center; justify-content: space-between; font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span>🔊 FacePay Soundbox • Payment Verified</span>
          </div>
          <span style="opacity: 0.85; cursor: pointer;">✕</span>
        </div>
        <div style="padding: 20px;">
          <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 16px;">
            <div style="width: 48px; height: 48px; border-radius: 50%; background: rgba(16, 185, 129, 0.15); border: 1.5px solid #10b981; display: flex; align-items: center; justify-content: center; color: #10b981; font-size: 24px; flex-shrink: 0;">
              ✓
            </div>
            <div>
              <div style="font-size: 11px; font-weight: 600; color: #94a3b8; text-transform: uppercase;">Payment Received</div>
              <div style="font-size: 28px; font-weight: 800; color: #10b981; letter-spacing: -0.02em; line-height: 1.1;">₹500.00</div>
            </div>
          </div>
          <div style="background: rgba(15, 23, 42, 0.6); border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.08); padding: 12px; display: flex; flex-direction: column; gap: 8px; font-size: 12px; margin-bottom: 16px;">
            <div style="display: flex; justify-content: space-between;"><span style="color: #94a3b8;">Receipt ID:</span><span style="font-weight: 600; font-family: monospace; color: #e2e8f0;">RCP-20261127-A84F2B</span></div>
            <div style="display: flex; justify-content: space-between;"><span style="color: #94a3b8;">Order ID:</span><span style="font-weight: 600; font-family: monospace; color: #cbd5e1;">DMART-2026-00128</span></div>
            <div style="display: flex; justify-content: space-between;"><span style="color: #94a3b8;">Customer:</span><span style="font-weight: 600; color: #e2e8f0;">Shreyash Nilesh Mehta</span></div>
            <div style="display: flex; justify-content: space-between;"><span style="color: #94a3b8;">Store:</span><span style="font-weight: 600; color: #cbd5e1;">D-Mart - Store 001</span></div>
            <div style="display: flex; justify-content: space-between;"><span style="color: #94a3b8;">Time:</span><span style="color: #94a3b8;">01:45:30 PM</span></div>
          </div>
          <div style="display: flex; gap: 10px;">
            <button style="flex: 1; padding: 9px 14px; background: rgba(255, 255, 255, 0.08); border: 1px solid rgba(255, 255, 255, 0.15); color: #f8fafc; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer;">Print Receipt</button>
            <button style="flex: 1; padding: 9px 14px; background: #10b981; border: none; color: #ffffff; border-radius: 8px; font-size: 12px; font-weight: 700; cursor: pointer;">Done</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(toast);
  });

  await page.waitForTimeout(500);
  const dest = path.join(outDir, "18_soundbox_payment_success_toast.png");
  await page.screenshot({ path: dest, fullPage: true });
  console.log(`Saved screenshot: ${dest}`);

  await browser.close();
}

main().catch(console.error);
