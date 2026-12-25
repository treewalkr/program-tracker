import { defineConfig, devices } from "@playwright/test";
import { API_ORIGIN, TIME_ZONE, WEB_ORIGIN, WEB_PORT } from "./env";

/**
 * Browser tests at phone size: the built web app, the real API and a throwaway Postgres database.
 * `bun run e2e` runs WebKit (what an iPhone uses), as CI does before a deploy. For Chromium:
 * `bunx playwright test -c e2e --project=chromium`.
 *
 * Files end in `.e2e.ts`, so `bun test` never picks them up.
 */
export default defineConfig({
  testDir: ".",
  testMatch: "*.e2e.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: WEB_ORIGIN,
    locale: "en-US",
    timezoneId: TIME_ZONE,
    actionTimeout: 10_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    { name: "webkit", use: { ...devices["iPhone 13"] } },
    { name: "chromium", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      // --no-env-file: Bun would fill in whatever isn't set here from the root .env.local (see serve-api.ts)
      command: "bun --no-env-file serve-api.ts",
      url: `${API_ORIGIN}/health`,
      env: { TZ: TIME_ZONE },
      reuseExistingServer: false,
    },
    {
      // same-origin /v1, as behind the Worker in production
      command: `bun run build && bun run preview --port ${WEB_PORT} --strictPort`,
      cwd: "../apps/web",
      url: WEB_ORIGIN,
      env: { API_PROXY_TARGET: API_ORIGIN, PUBLIC_API_MODE: "live", PUBLIC_API_URL: WEB_ORIGIN },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
