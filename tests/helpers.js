// テスト共通: API を固定データに差し替え、時刻を固定してアプリを開く
const fs = require('fs');
const path = require('path');
const FX = path.join(__dirname, 'fixtures');
const read = f => fs.readFileSync(path.join(FX, f), 'utf8');
const json = f => JSON.parse(read(f));

// 固定データの取得時刻（2026-12-17 12:40 JST）
const NOW = '2026-12-17T12:40:00+09:00';

/**
 * @param {import('@playwright/test').Page} page
 * @param {{time?:string, warning?:object, amedasFail?:boolean, omFail?:boolean, jmaFail?:boolean, patch?:(name:string,data:any)=>any}} [opt]
 */
async function openApp(page, opt = {}) {
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));

  // リスナー・タイマーの数を数える
  await page.addInitScript(() => {
    const c = { listeners: 0, intervals: 0, timeouts: 0 };
    window.__counts = c;
    const add = EventTarget.prototype.addEventListener;
    const rem = EventTarget.prototype.removeEventListener;
    EventTarget.prototype.addEventListener = function (...a) { c.listeners++; return add.apply(this, a); };
    EventTarget.prototype.removeEventListener = function (...a) { c.listeners--; return rem.apply(this, a); };
    const si = window.setInterval, ci = window.clearInterval;
    window.setInterval = function (...a) { c.intervals++; return si.apply(this, a); };
    window.clearInterval = function (...a) { c.intervals--; return ci.apply(this, a); };
  });

  const patch = opt.patch || ((_, d) => d);
  const fulfillJson = (route, name, file) =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(patch(name, json(file))) });

  await page.route('https://www.jma.go.jp/bosai/forecast/data/forecast/**', r =>
    opt.jmaFail ? r.fulfill({ status: 500, body: '' }) : fulfillJson(r, 'forecast', 'forecast.json'));
  await page.route('https://www.jma.go.jp/bosai/warning/data/r8/**', r =>
    opt.warning ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(opt.warning) }) : fulfillJson(r, 'warning', 'warning.json'));
  await page.route('https://www.jma.go.jp/bosai/forecast/data/overview_forecast/**', r => fulfillJson(r, 'overview', 'overview.json'));
  await page.route('https://www.jma.go.jp/bosai/amedas/data/latest_time.txt', r =>
    opt.amedasFail ? r.fulfill({ status: 500, body: '' }) : r.fulfill({ status: 200, contentType: 'text/plain', body: read('latest_time.txt') }));
  await page.route('https://www.jma.go.jp/bosai/amedas/data/map/**', r =>
    opt.amedasFail ? r.fulfill({ status: 500, body: '' }) : fulfillJson(r, 'amedas', 'amedas_map.json'));
  await page.route('https://api.open-meteo.com/**', r => {
    if (opt.omFail) return r.fulfill({ status: 500, body: '' });
    const jma = r.request().url().includes('models=jma_seamless');
    return fulfillJson(r, jma ? 'om_jma' : 'om_best', jma ? 'om_jma.json' : 'om_best.json');
  });

  await page.clock.setFixedTime(new Date(opt.time || NOW));
  await page.goto('/index.html');
  return errors;
}

/** 描画完了（週間の行が出るまで）を待つ */
async function ready(page) {
  await page.waitForFunction(() => document.querySelectorAll('#week .wrow').length > 0);
}

module.exports = { openApp, ready, json, read, NOW };
