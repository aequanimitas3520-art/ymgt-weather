// 本物のAPIに当てる確認（LIVE=1 のときだけ）
const { test, expect } = require('@playwright/test');
test.skip(!process.env.LIVE, 'LIVE=1 のときだけ実行');
test('本物のAPIで初回描画', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('/index.html');
  await page.waitForFunction(() => document.querySelectorAll('#week .wrow').length > 0, null, { timeout: 15000 });
  await expect(page.locator('#err')).toBeHidden();
  await expect(page.locator('#obs-time')).toContainText('実況');
  expect(await page.locator('#htable .hcol').count()).toBe(48);
  await expect(page.locator('#life [data-life]')).toHaveCount(4);
  expect(errors).toEqual([]);
});
