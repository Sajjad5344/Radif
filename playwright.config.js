/* پیکربندی Playwright برای تست‌های مرورگری (test/e2e)
   اجرا: npm run test:e2e   (نیازمند `npx playwright install chromium`)
   — E2E باعث می‌شود فایل‌های spec زیر runner پلی‌رایت فعال شوند؛
     با `npm test` (node --test) همین فایل‌ها بی‌اثرند و پوشهٔ تست را خراب نمی‌کنند. */
process.env.E2E = '1';

module.exports = {
  testDir: './test/e2e',
  timeout: 30000,
  fullyParallel: false,
  use: {
    baseURL: 'http://127.0.0.1:3100',
    // انیمیشن‌های بی‌نهایت (مثل fabDrift) نباید کلیک‌ها را ناپایدار کنند
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node server.js',
    url: 'http://127.0.0.1:3100',
    reuseExistingServer: !process.env.CI,
    env: { PORT: '3100', DATA_DIR: 'data/e2e', SEED_DEMO: '1' },
  },
};
