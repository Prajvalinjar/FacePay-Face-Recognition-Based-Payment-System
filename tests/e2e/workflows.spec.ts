import { test, expect, type Page } from "@playwright/test";
async function enter(page: Page, role: "Admin" | "Store owner" | "User") {
  await page.goto("/login");
  await page.getByRole("button", { name: role, exact: true }).click();
  await expect(page).toHaveURL(/dashboard$/);
}
test("overview and responsive layout", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "System overview" }),
  ).toBeVisible();
  await page.getByLabel("Dashboard period").selectOption("30");
  await expect(page.getByRole("img", { name: /30 days/ })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByLabel("Toggle color theme").click();
  expect(await page.locator("html").getAttribute("data-theme")).toBe("dark");
});
test("register, sign in, edit profile and deny admin access", async ({
  page,
}) => {
  const email = "e2e-" + crypto.randomUUID() + "@example.test";
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Workflow Member");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("Password-test-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("link", { name: "Go to sign in" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("Password-test-123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/user\/dashboard/);
  await page.goto("/user/profile");
  await page.getByLabel("Full name").fill("Updated Member");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile updated.")).toBeVisible();
  await page.goto("/admin/users");
  await expect(
    page.getByRole("heading", { name: "Access restricted" }),
  ).toBeVisible();
});
test("enrollment advances after consent and review of three samples", async ({
  page,
}) => {
  await enter(page, "User");
  await page.goto("/user/enroll");
  await expect(
    page.getByRole("button", { name: "Start enrollment" }),
  ).toBeDisabled();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Start enrollment" }).click();
  await page.getByLabel("Auto-submit stream").uncheck();
  for (let i = 0; i < 3; i++) {
    await page.getByRole("button", { name: "Use simulated sample" }).click();
    await page.getByRole("button", { name: "Submit sample" }).click();
  }
  await expect(
    page.getByRole("heading", { name: "Face Enrollment Successful" }),
  ).toBeVisible();
});
test("scanner permission denial, network failure, retry, match and unknown result", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => {
          throw new DOMException("Denied", "NotAllowedError");
        },
        enumerateDevices: async () => [],
      },
    }),
  );
  await enter(page, "Store owner");
  await page.goto("/store/identify");
  await page.getByRole("button", { name: "Start camera" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "permission denied",
  );
  await page.getByText("Use simulated sample").click();
  await page.route("**/api/identification", (route) => route.abort("failed"));
  await page.getByText("Submit for identification").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Network unavailable",
  );
  await page.unroute("**/api/identification");
  await page.getByText("Retry submission").click();
  await expect(page.getByText("Matched", { exact: true })).toBeVisible();
  await page.getByText("Start another scan").click();
  await page.getByLabel("Simulated response").selectOption("Unknown");
  await page.getByText("Use simulated sample").click();
  await page.getByText("Submit for identification").click();
  await expect(
    page.getByRole("heading", { name: "Unknown user" }),
  ).toBeVisible();
});
test("admin creates, filters and deactivates a scanner", async ({ page }) => {
  const name = "Test scanner " + crypto.randomUUID().slice(0, 8);
  await enter(page, "Admin");
  await page.goto("/admin/devices");
  await page.getByRole("button", { name: "Add device" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByLabel("Description").fill("Development RGB");
  await dialog.getByLabel("Assigned store").selectOption("STR-101");
  await dialog.getByText("Save record").click();
  await expect(dialog).not.toBeVisible();
  await page.getByLabel("Search Devices").fill(name);
  await page.getByRole("button", { name: "Edit " + name }).click();
  await dialog.getByLabel("Status").selectOption("Inactive");
  await dialog.getByText("Save record").click();
  await expect(dialog).not.toBeVisible();
  await page.getByLabel("Filter status").selectOption("Inactive");
  await expect(page.getByRole("cell", { name: "Inactive" })).toBeVisible();
});
test("unauthenticated deep links and failed directory request", async ({
  page,
}) => {
  await page.goto("/admin/users");
  await expect(page).toHaveURL(/login\?next=/);
  await enter(page, "Admin");
  await page.route("**/api/records/users?**", (r) =>
    r.fulfill({
      status: 503,
      json: { message: "Directory service unavailable" },
    }),
  );
  await page.goto("/admin/users");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Directory service unavailable",
  );
  await page.unroute("**/api/records/users?**");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("table")).toBeVisible();
});
test("overview and sign-in pass automated accessibility rules", async ({
  page,
}) => {
  const { default: AxeBuilder } = await import("@axe-core/playwright");
  for (const path of ["/", "/login"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      results.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target),
      })),
    ).toEqual([]);
  }
});
test("navigation opens the profile, and logging out protects a direct route", async ({
  page,
}, info) => {
  await enter(page, "User");
  if (info.project.name === "mobile")
    await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "My profile" }).click();
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
  if (info.project.name === "mobile")
    await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/login$/);
  await page.goto("/user/profile");
  await expect(page).toHaveURL(/login\?next=/);
});
test("development camera captures a video frame, reviews it and stops the track", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext("2d")!;
      const paint = () => {
        ctx.fillStyle = "#303030";
        ctx.fillRect(0, 0, 320, 480);
        ctx.fillStyle = "#d7d7d7";
        ctx.fillRect(320, 0, 320, 480);
      };
      const stream = canvas.captureStream(12);
      paint();
      const timer = setInterval(() => {
        if (!stream.active) clearInterval(timer);
        else paint();
      }, 100);
      Object.defineProperty(window, "testVideoTrack", {
        configurable: true,
        value: stream.getVideoTracks()[0],
      });
      return stream;
    };
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia, enumerateDevices: async () => [] },
    });
  });
  await enter(page, "Store owner");
  await page.goto("/store/identify");
  await page.getByRole("button", { name: "Start camera" }).click();
  await page.getByRole("button", { name: "Capture image" }).click();
  await expect(
    page.getByRole("img", { name: "Captured face image" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as Window & { testVideoTrack?: MediaStreamTrack }).testVideoTrack
          ?.readyState,
    ),
  ).toBe("ended");
  await page.getByRole("button", { name: "Retake" }).click();
  await expect(
    page.getByRole("button", { name: "Start camera" }),
  ).toBeVisible();
});
