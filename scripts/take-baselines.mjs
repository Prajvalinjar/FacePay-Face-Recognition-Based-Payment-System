import { chromium } from "playwright";
import path from "path";

const ARTIFACT_DIR = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

async function run() {
  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
  } catch {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }

  // Desktop baseline
  const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const deskPage = await deskCtx.newPage();
  await deskPage.goto("http://localhost:3000/welcome", { waitUntil: "networkidle", timeout: 20000 });
  await deskPage.waitForTimeout(1000);
  await deskPage.screenshot({ path: path.join(ARTIFACT_DIR, "baseline_desktop_1440x900.png"), fullPage: false });
  await deskPage.screenshot({ path: path.join(ARTIFACT_DIR, "baseline_fullpage_1440x900.png"), fullPage: true });
  await deskCtx.close();

  // Mobile baseline
  const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mobPage = await mobCtx.newPage();
  await mobPage.goto("http://localhost:3000/welcome", { waitUntil: "networkidle", timeout: 20000 });
  await mobPage.waitForTimeout(1000);
  await mobPage.screenshot({ path: path.join(ARTIFACT_DIR, "baseline_mobile_390x844.png"), fullPage: false });
  await mobCtx.close();

  await browser.close();
  console.log("Baseline screenshots saved successfully!");
}

run().catch((err) => {
  console.error("Baseline capture failed:", err);
  process.exit(1);
});
