import { defineConfig, devices } from '@playwright/test';

/**
 * TrafficFlow Pro 端到端浏览器自动化测试配置 (Playwright E2E)。
 * 运行方式：先启动前后端服务，再在 frontend/ 目录执行 `npm run test:e2e`。
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: 0,
  workers: 1,
  timeout: 45_000,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'on-first-retry',
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
