import { defineConfig, devices } from '@playwright/test';
import { randomUUID } from 'node:crypto';

function port(value: string) {
  if (!/^\d+$/.test(value) || Number(value) < 1024 || Number(value) > 65535) {
    throw new Error('Use an unprivileged local TCP port for browser tests.');
  }
  return value;
}

const apiPort = port(process.env.E2E_API_PORT ?? '3193');
const clientPort = port(process.env.E2E_CLIENT_PORT ?? '5189');
const api = 'http://127.0.0.1:' + apiPort;
const baseURL = 'http://127.0.0.1:' + clientPort;
const chromium = process.env.E2E_CHROMIUM_PATH;

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: { timeout: 7_000 },
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: 'e2e-report', open: 'never' }]],
  use: {
    baseURL,
    ...devices['Desktop Chrome'],
    launchOptions: chromium ? { executablePath: chromium } : {},
    screenshot: 'only-on-failure',
    // Traces include session tokens and request bodies. Keep recording opt-in.
    trace: process.env.E2E_TRACE === '1' ? 'retain-on-failure' : 'off',
  },
  webServer: [
    {
      command: 'node --import tsx ../e2e/api.ts',
      cwd: './server',
      url: api + '/readyz',
      reuseExistingServer: false,
      env: {
        NODE_ENV: 'test', PORT: apiPort, FRONTEND_URL: baseURL,
        JWT_SECRET: randomUUID(), SMTP_HOST: '', REQUIRE_EMAIL_VERIFICATION: 'false', ALLOW_REGISTRATION: 'true',
        SENTRY_DSN: '', OTEL_EXPORTER_OTLP_ENDPOINT: '',
      },
      timeout: 90_000,
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port ' + clientPort + ' --strictPort',
      cwd: './client',
      url: baseURL,
      reuseExistingServer: false,
      env: { VITE_API_TARGET: api, VITE_SENTRY_DSN: '' },
    },
  ],
});
