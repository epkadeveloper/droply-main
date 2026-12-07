import { defineConfig, devices } from "@playwright/test";

const WEB = "http://localhost:3100";

/** Builds and starts the one-port server, then drives two real browsers against it. */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: WEB,
    trace: "retain-on-failure",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
      // Test machines often can't resolve the mDNS names that hide local addresses.
      args: ["--disable-features=WebRtcHideLocalIpsWithMdns"],
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run build && npm start",
    url: `${WEB}/api/health`,
    env: {
      PORT: "3100",
      NEXT_PUBLIC_APP_URL: WEB,
      STUN_URL: "",
      RATE_CREATE_PER_MINUTE: "1000",
      RATE_JOIN_PER_MINUTE: "1000",
      MAX_CONNECTIONS_PER_IP: "100",
    },
    timeout: 300_000,
    reuseExistingServer: false,
  },
});
