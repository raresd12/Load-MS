import { defineConfig, devices } from "@playwright/test";

const isCI = Boolean(process.env.CI);
const PORT = 4179;
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

// The app is built into .e2e/dist and served with the netlify.toml headers
// (tests/e2e/server.js). Computers use the installed Edge; only CI downloads
// browsers.
export default defineConfig({
  testDir: "tests/e2e",
  outputDir: ".e2e/results",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: isCI ? 2 : 4,
  timeout: 60_000,
  expect: { timeout: isCI ? 10_000 : 5_000 },
  reporter: isCI
    ? [["github"], ["list"], ["html", { outputFolder: ".e2e/report", open: "never" }]]
    : [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: "en-US",
    timezoneId: "Europe/Bucharest",
    contextOptions: { reducedMotion: "reduce" },
    // Recording makes the long tests about four times slower.
    trace: isCI ? "on-first-retry" : "off",
    screenshot: "only-on-failure",
  },
  projects: isCI
    ? [
        { name: "chromium", use: { ...devices["Desktop Chrome"], ...PHONE } },
        { name: "webkit", use: { ...devices["iPhone 15"], ...PHONE } },
      ]
    : [{ name: "edge", use: { ...devices["Desktop Edge"], ...PHONE, channel: "msedge" } }],
  webServer: {
    command: `node tests/e2e/server.js ${PORT}`,
    port: PORT,
    reuseExistingServer: false,
    stdout: "pipe",
    timeout: 180_000,
  },
});
