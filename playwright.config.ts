import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

// Runs against the production build, so the /SignUp/ base path is tested too.
// Needs `npm run db:start` and `npm run db:env` first.
export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Addresses hold invitation tokens, so failures must not save traces or videos of them.
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}/SignUp/`, trace: 'off', video: 'off' },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: 'npm run build && npm run preview',
    url: `http://localhost:${PORT}/SignUp/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
