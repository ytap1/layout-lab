import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';

const SYSTEM_CHROME_MAC = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const useSystemChrome =
  !process.env.CI &&
  process.platform === 'darwin' &&
  fs.existsSync(SYSTEM_CHROME_MAC);

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: process.env.CI ? 2 : 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: {
    timeout: 8_000,
  },
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never' }]]
    : [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    acceptDownloads: true,
    screenshot: 'only-on-failure',
    trace: 'on-first-retry',
    launchOptions: useSystemChrome ? { executablePath: SYSTEM_CHROME_MAC } : {},
  },
  projects: [
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 2,
      },
      testIgnore: /mobile-layout\.spec\.js/,
    },
    {
      name: 'mobile',
      use: {
        ...devices['Pixel 7'],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
      },
      testMatch: /mobile-layout\.spec\.js/,
    },
  ],
  webServer: {
    command: 'node tests/helpers/static-server.mjs 4173',
    url: 'http://127.0.0.1:4173/',
    reuseExistingServer: !process.env.CI,
    timeout: 15_000,
  },
});
