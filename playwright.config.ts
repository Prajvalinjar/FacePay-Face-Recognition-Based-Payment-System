import { defineConfig, devices } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";
const port = 3186;
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 35000,
  workers: 2,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:" + port,
    trace: "retain-on-failure",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    {
      name: "mobile",
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: "npm run start -- -H 127.0.0.1 -p " + port,
    url: "http://127.0.0.1:" + port,
    timeout: 60000,
    reuseExistingServer: false,
    env: {
      PALMPASS_MODE: "mock",
      PALMPASS_DB: join(tmpdir(), "palmpass-e2e-" + process.pid + ".sqlite"),
    },
  },
});
