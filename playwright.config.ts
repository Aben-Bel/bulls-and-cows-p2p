import { defineConfig } from '@playwright/test';

const RELAY_PORT = 8787;
const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/bulls-and-cows-p2p/`,
    // Locally use installed Chrome (a firewall may block the bundled test browser's WebRTC); CI uses bundled Chromium.
    channel: process.env.CI ? undefined : 'chrome',
    trace: 'retain-on-failure',
    // Test-only: use plain local IPs instead of mDNS names so two headless contexts can always reach each other.
    launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] },
  },
  webServer: [
    { command: 'node scripts/relay.mjs', port: RELAY_PORT, env: { RELAY_PORT: String(RELAY_PORT) }, reuseExistingServer: false },
    {
      command: `vite build --outDir dist-e2e ${process.env.E2E_NOMINIFY ? "--minify false" : ""} && vite preview --outDir dist-e2e --port ${PORT} --strictPort`,
      port: PORT,
      env: { VITE_SIGNAL_URL: `ws://127.0.0.1:${RELAY_PORT}` },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
