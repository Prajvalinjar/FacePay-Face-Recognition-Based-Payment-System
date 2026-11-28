import { chromium } from "playwright";
import path from "path";

const ARTIFACT_DIR = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

const SECTIONS = [
  { name: "01_navbar", selector: "header" },
  { name: "02_hero", selector: "section:has(h1)" },
  { name: "03_how_it_works", selector: "#how-it-works" },
  { name: "04_features", selector: "#features" },
  { name: "05_roles", selector: "#roles" },
  { name: "06_enrollment", selector: "#face-enrollment" },
  { name: "07_identification", selector: "#identification" },
  { name: "08_security", selector: "#security" },
  { name: "09_benefits", selector: "#benefits" },
  { name: "10_faq", selector: "#faq" },
  { name: "11_cta_banner", selector: "section:has(h2:text('Ready to experience'))" },
  { name: "12_footer", selector: "footer" },
];

async function captureSectionBaselines() {
  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
  } catch {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }

  // Desktop
  const deskContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const deskPage = await deskContext.newPage();
  await deskPage.goto("http://localhost:3000/welcome", { waitUntil: "networkidle", timeout: 25000 });
  await deskPage.waitForTimeout(1000);

  for (const sec of SECTIONS) {
    try {
      const el = deskPage.locator(sec.selector).first();
      if (await el.count() > 0) {
        await el.screenshot({ path: path.join(ARTIFACT_DIR, `baseline_desktop_${sec.name}.png`) });
      }
    } catch (e) {
      console.warn(`Could not capture desktop ${sec.name}:`, e.message);
    }
  }
  await deskContext.close();

  // Mobile
  const mobContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mobPage = await mobContext.newPage();
  await mobPage.goto("http://localhost:3000/welcome", { waitUntil: "networkidle", timeout: 25000 });
  await mobPage.waitForTimeout(1000);

  for (const sec of SECTIONS) {
    try {
      const el = mobPage.locator(sec.selector).first();
      if (await el.count() > 0) {
        await el.screenshot({ path: path.join(ARTIFACT_DIR, `baseline_mobile_${sec.name}.png`) });
      }
    } catch (e) {
      console.warn(`Could not capture mobile ${sec.name}:`, e.message);
    }
  }
  await mobContext.close();
  await browser.close();

  console.log("All section baseline screenshots captured successfully!");
}

captureSectionBaselines().catch((err) => {
  console.error("Baseline capture error:", err);
  process.exit(1);
});
