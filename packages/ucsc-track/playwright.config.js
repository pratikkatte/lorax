import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: process.env.LORAX_UCSC_HOSTED === '1' ? 240_000 : 120_000,
  expect: { timeout: 60_000 },
  workers: 1,
  retries: 0,
  outputDir: '../../integrations/ucsc/artifacts/test-results',
  reporter: [['list'], ['html', { outputFolder: '../../integrations/ucsc/artifacts/playwright-report', open: 'never' }]],
  use: {
    channel: 'chromium',
    baseURL: 'http://127.0.0.1:8000',
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] },
  },
});
