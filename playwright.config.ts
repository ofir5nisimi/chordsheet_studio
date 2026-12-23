import { defineConfig } from '@playwright/test';

/** Run `npm run build` first: the tests open the built app. */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 5,
  timeout: 20_000,
  reporter: 'line',
  use: { channel: 'chrome', viewport: { width: 1480, height: 1000 }, trace: 'off', actionTimeout: 4000 },
});
