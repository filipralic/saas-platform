import { defineConfig, devices } from '@playwright/test';

const API_PORT = 3100;
const WEB_PORT = 5174;
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? 'postgres://localhost:5432/saas_e2e';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false, // tests share one seeded database
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npx tsx e2e/start-api.ts',
      url: `http://localhost:${API_PORT}/api/health`,
      env: {
        DATABASE_URL,
        PORT: String(API_PORT),
        SESSION_SECRET: 'e2e-session-secret-at-least-32-characters!!',
        LOG_LEVEL: 'warn',
      },
      timeout: 60_000,
      reuseExistingServer: false,
    },
    {
      command: `npm run dev -w apps/web -- --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      env: { API_URL: `http://localhost:${API_PORT}` },
      timeout: 60_000,
      reuseExistingServer: false,
    },
  ],
});
