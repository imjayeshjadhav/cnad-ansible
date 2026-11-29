import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests against a running deployment (Docker Compose, the local lab or AWS).
 *   cd client && E2E_BASE_URL=http://localhost:8080 npm run test:e2e
 * Locally, E2E_BROWSER_CHANNEL=msedge uses the installed Edge instead of downloading Chromium.
 */
export default defineConfig({
  testDir: '.',
  outputDir: './test-results',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: false, // the admin journey changes shared data
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { outputFolder: './playwright-report', open: 'never' }]],
  use: {
    ignoreHTTPSErrors: true, // the local stack uses its own certificate authority
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8080',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], channel: process.env.E2E_BROWSER_CHANNEL },
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'], channel: process.env.E2E_BROWSER_CHANNEL },
      testMatch: /student-journey/,
    },
  ],
})
