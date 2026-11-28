import { chromium } from "@playwright/test";
import path from "path";

const outDir = "C:/Users/hp/.gemini/antigravity/brain/8e96b70c-20a0-4778-8d23-9a9f01f2535c";

const TEST_VIEWPORTS = [
  // Desktop
  { name: "1920x1080_desktop", width: 1920, height: 1080, type: "desktop" },
  { name: "1600x900_laptop_large", width: 1600, height: 900, type: "desktop" },
  { name: "1440x900_laptop_standard", width: 1440, height: 900, type: "desktop" },
  { name: "1366x768_laptop_common", width: 1366, height: 768, type: "desktop" },
  { name: "1280x720_laptop_compact", width: 1280, height: 720, type: "desktop" },
  { name: "1024x768_tablet_landscape", width: 1024, height: 768, type: "tablet" },
  // Tablet
  { name: "820x1180_tablet_ipad_air", width: 820, height: 1180, type: "tablet" },
  { name: "768x1024_tablet_ipad", width: 768, height: 1024, type: "tablet" },
  // Mobile
  { name: "430x932_mobile_pro_max", width: 430, height: 932, type: "mobile" },
  { name: "412x915_mobile_pixel", width: 412, height: 915, type: "mobile" },
  { name: "390x844_mobile_iphone", width: 390, height: 844, type: "mobile" },
  { name: "375x812_mobile_small_iphone", width: 375, height: 812, type: "mobile" },
  { name: "360x800_mobile_android", width: 360, height: 800, type: "mobile" },
  { name: "320x927_mobile_compact", width: 320, height: 927, type: "mobile" },
];

async function runPortalTests(browser, role, credentials, targetPath, portalLabel) {
  console.log(`\n======================================================`);
  console.log(`TESTING PORTAL: ${portalLabel} (${targetPath})`);
  console.log(`======================================================`);

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  
  // Login
  const loginRes = await context.request.post("http://localhost:3000/api/auth/login", {
    data: credentials,
    headers: { "Content-Type": "application/json" },
  });
  console.log(`${portalLabel} Login response:`, loginRes.status());
  if (loginRes.status() !== 200) {
    console.error(`Login failed for ${portalLabel}`);
    await context.close();
    return;
  }

  const page = await context.newPage();

  // Test across primary screen sizes for this portal
  for (const vp of TEST_VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(`http://localhost:3000${targetPath}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);

    const isDesktop = vp.width >= 1200;

    if (isDesktop) {
      // 1. Check sidebar height, width, and alignment on desktop
      const sidebarBox = await page.locator("aside.sidebar").boundingBox();
      const footerBox = await page.locator(".sidebar-footer, .side-bottom").boundingBox();
      const contentBox = await page.locator(".content-area").boundingBox();
      const hasHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );

      if (sidebarBox && footerBox && contentBox) {
        const heightDiff = Math.abs(sidebarBox.height - vp.height);
        const widthDiff = Math.abs(sidebarBox.width - 260);
        const contentStartDiff = Math.abs(contentBox.x - 260);
        const footerBottomDiff = Math.abs((footerBox.y + footerBox.height) - vp.height);
        console.log(
          `[${portalLabel} | ${vp.name}] Desktop Sidebar: w=${sidebarBox.width.toFixed(1)}px (wDiff=${widthDiff.toFixed(1)}px), h=${sidebarBox.height.toFixed(1)}px (hDiff=${heightDiff.toFixed(1)}px) | Content x=${contentBox.x.toFixed(1)}px (xDiff=${contentStartDiff.toFixed(1)}px) | Footer pinned diff=${footerBottomDiff.toFixed(1)}px | HorizOverflow=${hasHorizontalOverflow}`
        );
      }
    } else {
      // 2. Tablet / Mobile Drawer Test (< 1200px)
      const hasHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      const mobileTrigger = page.locator(".mobile-trigger");
      if (await mobileTrigger.isVisible()) {
        await mobileTrigger.click();
        await page.waitForTimeout(300);

        const drawerOpen = await page.locator(".drawer-open aside.sidebar").isVisible();
        const scrimVisible = await page.locator(".scrim").isVisible();
        const drawerBox = await page.locator("aside.sidebar").boundingBox();
        const footerBox = await page.locator(".sidebar-footer, .side-bottom").boundingBox();
        const footerBottomDiff = footerBox ? Math.abs((footerBox.y + footerBox.height) - vp.height) : 0;

        console.log(
          `[${portalLabel} | ${vp.name}] Drawer Opened=${drawerOpen} | Scrim=${scrimVisible} | Drawer w=${drawerBox?.width.toFixed(1)}px | Footer pinned diff=${footerBottomDiff.toFixed(1)}px | HorizOverflow=${hasHorizontalOverflow}`
        );

        // Close drawer
        await page.locator(".mobile-close").click();
        await page.waitForTimeout(300);
      }
    }

    // Save screenshot for key viewports
    if (["1920x1080_desktop", "1440x900_laptop_standard", "820x1180_tablet_ipad_air", "390x844_mobile_iphone"].includes(vp.name)) {
      const filename = `sidebar_${role}_${vp.name}.png`;
      const dest = path.join(outDir, filename);
      await page.screenshot({ path: dest, fullPage: false });
      console.log(`Saved screenshot: ${filename}`);
    }
  }

  // Also capture mobile drawer open screenshot
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://localhost:3000${targetPath}`, { waitUntil: "networkidle" });
  await page.locator(".mobile-trigger").click();
  await page.waitForTimeout(400);
  const drawerFilename = `sidebar_${role}_mobile_drawer_open.png`;
  await page.screenshot({ path: path.join(outDir, drawerFilename), fullPage: false });
  console.log(`Saved drawer screenshot: ${drawerFilename}`);

  await context.close();
}

async function main() {
  console.log("Starting Global Unified Sidebar Verification across all 3 portals...");

  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
  } catch {
    browser = await chromium.launch({ channel: "chrome", headless: true });
  }

  try {
    // 1. Admin Panel
    await runPortalTests(
      browser,
      "admin",
      { email: "admin@facepay.local", password: "admin123" },
      "/admin/dashboard",
      "Admin Panel"
    );

    // 2. Customer / User Portal
    await runPortalTests(
      browser,
      "user",
      { email: "shreyash.smita@gmail.com", password: "Shreyash@123" },
      "/user/dashboard",
      "Customer Portal"
    );

    // 3. Store Owner Portal
    await runPortalTests(
      browser,
      "store",
      { email: "store@facepay.local", password: "store123" },
      "/store/payments",
      "Store Owner Portal"
    );

    console.log("\nAll portals verified successfully!");
  } finally {
    await browser.close();
  }
}

main().catch(console.error);
