import fs from 'node:fs';
import { chromium, defineConfig, devices } from '@playwright/test';

function resolveChromiumLaunchOptions():
  | { executablePath: string; args: string[] }
  | undefined {
  const envExecutablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
  if (envExecutablePath && fs.existsSync(envExecutablePath)) {
    return {
      executablePath: envExecutablePath,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    };
  }

  let bundledExists = false;
  try {
    bundledExists = fs.existsSync(chromium.executablePath());
  } catch {
    bundledExists = false;
  }

  const systemChromePath = '/usr/bin/google-chrome';
  if (!bundledExists && fs.existsSync(systemChromePath)) {
    return {
      executablePath: systemChromePath,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    };
  }

  return undefined;
}

const chromiumLaunchOptions = resolveChromiumLaunchOptions();

const config = defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(chromiumLaunchOptions ? { launchOptions: chromiumLaunchOptions } : {}),
      },
    },
  ],
});

export default config;
