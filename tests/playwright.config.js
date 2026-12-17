// @ts-check
const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.js/,
  timeout: 20000,
  expect: { timeout: 3000 },
  reporter: [['list']],
  use: { baseURL: 'http://localhost:8643', locale: 'ja-JP', timezoneId: 'Asia/Tokyo' },
  webServer: {
    command: 'python3 -m http.server 8643',
    cwd: '..',
    url: 'http://localhost:8643/index.html',
    reuseExistingServer: true,
  },
  projects: [
    { name: 'mobile', use: { viewport: { width: 375, height: 812 }, hasTouch: true } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  ],
});
