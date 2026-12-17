// 主要画面のスクリーンショットを verification/ に保存（SHOTS=1 のときだけ実行）
const { test } = require('@playwright/test');
const path = require('path');
const { openApp, ready } = require('./helpers');
const OUT = path.join(__dirname, '..', 'verification');
test.skip(!process.env.SHOTS, 'SHOTS=1 のときだけ撮影');

const cases = [
  ['day', '2026-12-17T12:40:00+09:00', async () => {}],
  ['night-3h-wind', '2026-12-17T21:00:00+09:00', async p => { await p.click('button[data-mode="3h"]'); await p.click('button[data-tab="wind"]'); }],
  ['evening-6h-precip', '2026-12-17T17:10:00+09:00', async p => { await p.click('button[data-mode="6h"]'); await p.click('button[data-tab="precip"]'); }],
];
for (const [name, time, act] of cases) {
  test(name, async ({ page }, info) => {
    await openApp(page, { time });
    await ready(page);
    await act(page);
    await page.screenshot({ path: path.join(OUT, `${name}-${info.project.name}.png`), fullPage: true });
  });
}
