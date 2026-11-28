import { defineConfig, devices } from "@playwright/test";

function getBaseUrl() {
  const explicitUrl = process.env.E2E_BASE_URL?.trim();
  if (explicitUrl) return explicitUrl.replace(/\/$/, "");

  const replitDomain = process.env.REPLIT_DEV_DOMAIN?.trim();
  if (replitDomain) return `https://${replitDomain}`;

  throw new Error(
    "Set E2E_BASE_URL to the running LearnSpace URL before starting browser tests.",
  );
}

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: getBaseUrl(),
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
