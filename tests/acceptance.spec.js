// 受け入れテスト（docs/DESIGN.md「完了の定義」1〜10 に対応）
const { test, expect } = require('@playwright/test');
const { openApp, ready, json, NOW } = require('./helpers');

const om = json('om_jma.json');
const amedas = json('amedas_map.json')['35426'];
const COL = '#htable .hcol';

let errors;
test.afterEach(async () => {
  expect(errors, 'コンソールエラー').toEqual([]);
});

// r8 形式の警報データで、山形市の kinds を差し替える（最初の電文に kinds、他は「なし」）
function cityWarn(kinds) {
  const w = json('warning.json');
  w.forEach((e, i) => e.warning.class20Items.forEach(it => {
    if (it.areaCode === '0620100') it.kinds = i === 0 && kinds.length ? kinds : [{ status: '発表警報・注意報はなし' }];
  }));
  return w;
}

test.describe('初回描画', () => {
  test('DoD1: ①〜⑥と天気概況がすべて描画される', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    await expect(page.locator('#err')).toBeHidden();
    await expect(page.locator('#c-temp')).not.toHaveText('–');
    await expect(page.locator('#obs [data-obs]')).toHaveCount(4);
    await expect(page.locator('#warns .tag').first()).toBeVisible();
    expect(await page.locator(COL).count()).toBeGreaterThan(0);
    await expect(page.locator('#chart path').first()).toBeAttached();
    expect(await page.locator('#week .wrow').count()).toBeGreaterThanOrEqual(7);
    await expect(page.locator('#life [data-life]')).toHaveCount(4);
    await expect(page.locator('#overview')).not.toBeEmpty();
  });

  test('ヒーロー: アメダスの気温、最高=暖色/最低=寒色', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    await expect(page.locator('#c-temp')).toHaveText(`${Math.round(amedas.temp[0])}°`);
    await expect(page.locator('#c-hilo .hi')).toBeVisible();
    await expect(page.locator('#c-hilo .lo')).toBeVisible();
    await expect(page.locator('#hero-icon svg')).toBeVisible();
  });

  test('DoD2: 観測値タイルにアメダスの値と実況時刻', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    await expect(page.locator('#obs-time')).toContainText('実況 12:30');
    await expect(page.locator('[data-obs="humidity"] .v')).toContainText(String(amedas.humidity[0]));
    await expect(page.locator('[data-obs="pressure"] .v')).toContainText(String(Math.round(amedas.pressure[0])));
    // 風向 0 は静穏
    await expect(page.locator('[data-obs="wind"]')).toContainText('静穏');
    await expect(page.locator('[data-obs="wind"] .v')).toContainText(String(amedas.wind[0]));
    const sr = om.daily.sunrise[0].slice(11).replace(/^0/, '');
    await expect(page.locator('[data-obs="sun"] .v')).toContainText(sr);
  });
});

test.describe('② 警報', () => {
  test('注意報チップがページ上部（時間別の表より上）に出る', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    await expect(page.locator('#warns .tag')).toContainText(['雷注意報']);
    await expect(page.locator('#warns .tag.warning')).toHaveCount(0);
    const w = await page.locator('#warns').boundingBox();
    const h = await page.locator('#htable').boundingBox();
    expect(w.y).toBeLessThan(h.y);
  });

  test('警報・注意報なし', async ({ page }) => {
    errors = await openApp(page, { warning: cityWarn([]) });
    await ready(page);
    await expect(page.locator('#warns')).toContainText('発表中の警報・注意報はありません');
  });

  test('警報は赤系クラス', async ({ page }) => {
    errors = await openApp(page, { warning: cityWarn([{ code: '03', status: '発表' }]) });
    await ready(page);
    await expect(page.locator('#warns .tag.warning')).toContainText('大雨警報');
  });
});

test.describe('③ 時間別の表', () => {
  test('DoD4: 1時間毎は48列、先頭は「今」、日付ラベル付き', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    await expect(page.locator(COL)).toHaveCount(48);
    await expect(page.locator(`${COL} .ht`).first()).toHaveText('今');
    await expect(page.locator('#hlabels [data-row="precip"]')).toHaveText('降水');
    await expect(page.locator(`${COL} .hday`).filter({ hasText: '18日(金)' })).toHaveCount(1);
    await expect(page.locator('button[data-mode="1h"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('風向き矢印 = 風向 + 180°', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    const base = om.hourly.time.indexOf('2026-12-17T12:00');
    for (const k of [0, 5, 20]) {
      const dir = om.hourly.wind_direction_10m[base + k];
      const deg = await page.locator(COL).nth(k).locator('.warr').getAttribute('data-deg');
      expect(Number(deg)).toBe((dir + 180) % 360);
    }
  });

  test('北風（0°）で矢印が下向き（180°）', async ({ page }) => {
    errors = await openApp(page, {
      patch: (n, d) => { if (n === 'om_jma') d.hourly.wind_direction_10m = d.hourly.wind_direction_10m.map(() => 0); return d; },
    });
    await ready(page);
    await expect(page.locator(`${COL} .warr`).first()).toHaveAttribute('data-deg', '180');
  });

  test('DoD4: 3時間毎と今日・明日の切り替え', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    await page.locator('button[data-mode="3h"]').click();
    await expect(page.locator('button[data-mode="3h"]')).toHaveAttribute('aria-pressed', 'true');
    const n3 = await page.locator(COL).count();
    expect(n3).toBeGreaterThanOrEqual(30);
    expect(n3).toBeLessThanOrEqual(40);
    // 先頭列 12時: 12,13,14時の降水合計
    const base = om.hourly.time.indexOf('2026-12-17T12:00');
    const sum = om.hourly.precipitation.slice(base, base + 3).reduce((a, b) => a + b, 0);
    const expected = sum >= 10 ? String(Math.round(sum)) : String(Math.round(sum * 10) / 10);
    await expect(page.locator(`${COL} .hp`).first()).toHaveText(expected + 'ミリ');

    await page.locator('button[data-mode="6h"]').click();
    await expect(page.locator('#hlabels [data-row="precip"]')).toHaveText('降水確率');
    await expect(page.locator(COL)).toHaveCount(6);
    await expect(page.locator(`${COL} .hv`).first()).toContainText('〜');
    await expect(page.locator(`${COL} .hp`).first()).toContainText('%');

    await page.locator('button[data-mode="1h"]').click();
    await expect(page.locator(COL)).toHaveCount(48);
    await expect(page.locator('#hlabels [data-row="precip"]')).toHaveText('降水');
  });
});

test.describe('④ グラフ', () => {
  async function scrub(page) {
    const b = await page.locator('#chartwrap').boundingBox();
    await page.locator('#chartwrap').dispatchEvent('pointerdown', { clientX: b.x + b.width * 0.4, clientY: b.y + b.height / 2, pointerType: 'mouse', buttons: 1 });
    await expect(page.locator('#tip')).toBeVisible();
    return page.locator('#tip').innerText();
  }

  test('DoD5: 気温タブ（初期）でなぞると気温と体感', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    await expect(page.locator('button[data-tab="temp"]')).toHaveAttribute('aria-selected', 'true');
    const t = await scrub(page);
    expect(t).toMatch(/-?\d+°/);
    expect(t).toContain('体感');
  });

  test('DoD5: 降水量タブは棒グラフ、なぞるとミリ', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    await page.locator('button[data-tab="precip"]').click();
    await expect(page.locator('button[data-tab="precip"]')).toHaveAttribute('aria-selected', 'true');
    const bars = await page.locator('#chart rect.bar').count();
    expect(bars).toBe(25);
    expect(await scrub(page)).toContain('ミリ');
  });

  test('DoD5: 風タブは折れ線と矢印、なぞるとm/s', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    await page.locator('button[data-tab="wind"]').click();
    await expect(page.locator('button[data-tab="wind"]')).toHaveAttribute('aria-selected', 'true');
    expect(await page.locator('#chart .warr').count()).toBeGreaterThan(0);
    expect(await scrub(page)).toContain('m/s');
  });
});

test.describe('⑤ 週間予報', () => {
  test('各行に降水・最低（寒色）・最高（暖色）', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    const rows = page.locator('#week .wrow');
    const n = await rows.count();
    for (let i = 0; i < n; i++) {
      await expect(rows.nth(i).locator('.lo')).toBeVisible();
      await expect(rows.nth(i).locator('.hi')).toBeVisible();
      await expect(rows.nth(i).locator('.wp')).toBeAttached();
    }
    await expect(page.locator('.whead')).toContainText('降水');
  });

  test('DoD6: タップでグラフ見出しと表の位置が連動', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    const rows = page.locator('#week .wrow');
    const tableScroll = () => page.locator('#htable').evaluate(e => e.scrollLeft);
    const colLeft = (label) => page.evaluate(l => {
      const t = document.getElementById('htable');
      const c = [...t.querySelectorAll('.hcol')].find(x => x.dataset.date === l && x.dataset.first === '1');
      return c ? Math.min(c.offsetLeft - t.querySelector('.hcol').offsetLeft, t.scrollWidth - t.clientWidth) : null;
    }, label);

    // 明日（18日）: 1時間毎のまま 18日0時へ
    await rows.nth(1).click();
    await expect(page.locator('#h-title')).toContainText('18日');
    await expect(page.locator('button[data-mode="1h"]')).toHaveAttribute('aria-pressed', 'true');
    expect(Math.abs((await tableScroll()) - (await colLeft('2026-12-18')))).toBeLessThanOrEqual(2);

    // 4日目（20日）: 48時間の範囲外 → 3時間毎に切り替え
    await rows.nth(3).click();
    await expect(page.locator('#h-title')).toContainText('20日');
    await expect(page.locator('button[data-mode="3h"]')).toHaveAttribute('aria-pressed', 'true');
    expect(Math.abs((await tableScroll()) - (await colLeft('2026-12-20')))).toBeLessThanOrEqual(2);

    // 7日目（23日）: 3時間毎でも範囲外 → 表は動かない
    const before = await tableScroll();
    await rows.nth(6).click();
    await expect(page.locator('#h-title')).toContainText('23日');
    await expect(page.locator('button[data-mode="3h"]')).toHaveAttribute('aria-pressed', 'true');
    expect(await tableScroll()).toBe(before);

    // 今日: 先頭へ戻る
    await rows.nth(0).click();
    await expect(page.locator('#h-title')).toContainText('今日');
    expect(await tableScroll()).toBe(0);
  });

  test('全行をタップすると選択状態が移る', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    const rows = page.locator('#week .wrow');
    const n = await rows.count();
    for (let i = 0; i < n; i++) {
      await rows.nth(i).click();
      await expect(rows.nth(i)).toHaveClass(/sel/);
      await expect(page.locator('#week .wrow.sel')).toHaveCount(1);
    }
  });
});

test.describe('⑥ 生活指数', () => {
  test('DoD7: 判定関数 lifeIndex の全分岐', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    const r = await page.evaluate(() => {
      const L = window.lifeIndex;
      const b = { precipSum: 0, popMax: 0, humAvg: 50, humMin: 70, tMax: 10, uvMax: 1, dryWarning: false };
      const f = o => L({ ...b, ...o });
      return {
        laundry: [f({ precipSum: 0.5 }).laundry, f({ popMax: 50 }).laundry, f({ humAvg: 75 }).laundry, f({ tMax: 4 }).laundry,
                  f({ humAvg: 59 }).laundry, f({ humAvg: 65 }).laundry],
        dry: [f({ humMin: 39 }).dry, f({ humMin: 45 }).dry, f({ humMin: 55 }).dry, f({ humMin: 60 }).dry, f({ humMin: 80, dryWarning: true }).dry],
        uv: [f({ uvMax: 2.9 }).uv, f({ uvMax: 3 }).uv, f({ uvMax: 6 }).uv, f({ uvMax: 8 }).uv, f({ uvMax: 11 }).uv],
        wear: [f({ tMax: 25 }).wear, f({ tMax: 20 }).wear, f({ tMax: 16 }).wear, f({ tMax: 12 }).wear, f({ tMax: 8 }).wear, f({ tMax: 7 }).wear],
        missing: L({ precipSum: null, popMax: null, humAvg: null, humMin: null, tMax: null, uvMax: null, dryWarning: false }),
      };
    });
    expect(r.laundry).toEqual(['部屋干し', '部屋干し', '乾きにくい', '乾きにくい', 'よく乾く', '乾く']);
    expect(r.dry).toEqual(['かなり乾燥', '乾燥', 'やや乾燥', 'うるおい', 'かなり乾燥']);
    expect(r.uv).toEqual(['弱い', '中程度', '強い', '非常に強い', '極端に強い']);
    expect(r.wear).toEqual(['半袖', '長袖シャツ', '薄手の上着', 'セーター', 'コート', '厚手コート']);
    expect(r.missing).toEqual({ laundry: '--', dry: '--', uv: '--', wear: '--' });
  });

  test('16時台は「今日」、19時は「明日」', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    await expect(page.locator('#life-title')).toHaveText('生活指数（今日）');
    for (const k of ['laundry', 'dry', 'uv', 'wear'])
      await expect(page.locator(`[data-life="${k}"] .v`)).not.toBeEmpty();
  });

  test('19時は明日の値', async ({ page }) => {
    errors = await openApp(page, { time: '2026-12-17T19:00:00+09:00' });
    await ready(page);
    await expect(page.locator('#life-title')).toHaveText('生活指数（明日）');
  });
});

test.describe('頑丈さ', () => {
  test('DoD3: アメダス失敗でも他は描画、タイルは「--」、気温はOpen-Meteo', async ({ page }) => {
    errors = await openApp(page, { amedasFail: true });
    // 取得失敗はネットワークエラーとしてコンソールに出ることがあるので除外
    await ready(page);
    errors = errors.filter(e => !/Failed to load resource/.test(e));
    await expect(page.locator('#err')).toBeHidden();
    await expect(page.locator('#c-temp')).toHaveText(`${Math.round(om.current.temperature_2m)}°`);
    for (const k of ['humidity', 'pressure', 'wind'])
      await expect(page.locator(`[data-obs="${k}"] .v`)).toHaveText('--');
    await expect(page.locator('[data-obs="sun"] .v')).not.toHaveText('--');
    await expect(page.locator(COL)).toHaveCount(48);
  });

  test('気象庁予報の取得失敗でエラーカード', async ({ page }) => {
    errors = await openApp(page, { jmaFail: true });
    await expect(page.locator('#err')).toBeVisible();
    errors = errors.filter(e => !/Failed to load resource/.test(e));
  });

  test('DoD10: 自動更新を3回してもリスナー・タイマーが増えない', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    await page.locator('button[data-mode="3h"]').click();
    const c0 = await page.evaluate(() => ({ ...window.__counts }));
    let t = new Date(NOW).getTime();
    for (let i = 0; i < 3; i++) {
      t += 11 * 60 * 1000;
      await page.clock.setFixedTime(new Date(t));
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForFunction(n => window.__loads >= n, i + 2);
    }
    await ready(page);
    const c1 = await page.evaluate(() => ({ ...window.__counts }));
    expect(c1.listeners).toBe(c0.listeners);
    expect(c1.intervals).toBe(c0.intervals);
    // 再描画後も選んだモードを保つ
    await expect(page.locator('button[data-mode="3h"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('DoD8: 横はみ出しなし', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    const r = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const over = [...document.querySelectorAll('.card, .hero, #obs, #warns')]
        .filter(e => e.getBoundingClientRect().right > vw + 1).map(e => e.className || e.id);
      return { sw: document.documentElement.scrollWidth, vw, over };
    });
    expect(r.over).toEqual([]);
    expect(r.sw).toBeLessThanOrEqual(r.vw);
  });
});

// ---- レッドチームで見つかった不具合の回帰テスト ----
test.describe('回帰', () => {
  const fc = json('forecast.json');

  test('深夜0時台のヒーローは「今日」の天気（前日ではない）', async ({ page }) => {
    errors = await openApp(page, { time: '2026-12-18T00:30:00+09:00' });
    await ready(page);
    const ts0 = fc[0].timeSeries[0];
    const area = ts0.areas.find(a => a.area.name === '村山');
    const i = ts0.timeDefines.findIndex(t => t.startsWith('2026-12-18'));
    const exp = area.weathers[i].replace(/　/g, ' ').split(' 所により')[0];
    await expect(page.locator('#c-desc')).toHaveText(exp);
  });

  test('17時発表で今日の最高が無くても「--」にならない（時間別の最大で補う）', async ({ page }) => {
    errors = await openApp(page, {
      time: '2026-12-17T17:30:00+09:00',
      patch: (n, d) => {
        if (n !== 'forecast') return d;
        const t = d[0].timeSeries[2];
        const keep = t.timeDefines.map((x, i) => x.startsWith('2026-12-18') ? i : -1).filter(i => i >= 0);
        t.timeDefines = keep.map(i => t.timeDefines[i]);
        t.areas.forEach(a => { a.temps = keep.map(i => a.temps[i]); });
        return d;
      },
    });
    await ready(page);
    const exp = Math.round(Math.max(...om.hourly.time.map((t, i) => t.startsWith('2026-12-17') ? om.hourly.temperature_2m[i] : -99)));
    await expect(page.locator('#c-hilo .hi')).toHaveText(`${exp}°`);
    await expect(page.locator('#week .wrow').first().locator('.hi')).toHaveText(`${exp}°`);
  });

  test('気温の欠損(null)を0°として描かない', async ({ page }) => {
    errors = await openApp(page, {
      patch: (n, d) => {
        if (n !== 'om_jma') return d;
        for (let i = 10; i <= 19; i++) { d.hourly.temperature_2m[i] = null; d.hourly.apparent_temperature[i] = null; }
        d.hourly.temperature_2m.length = 150; // 途中で切れる
        return d;
      },
    });
    await ready(page);
    const html = await page.locator('#chart').innerHTML();
    expect(html).not.toContain('NaN');
    // 12時の点（null）はラベルなし、なぞると「--」
    const b = await page.locator('#chartwrap').boundingBox();
    await page.locator('#chartwrap').dispatchEvent('pointerdown', { clientX: b.x + 2, clientY: b.y + 20, pointerType: 'mouse', buttons: 1 });
    await expect(page.locator('#tip')).toContainText('--');
    await expect(page.locator('#htable .hcol').first().locator('.hv')).toHaveText('--');
  });

  test('自動更新が失敗しても、次に表示したとき再試行して回復する', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    const t0 = new Date(NOW).getTime();
    await page.route('https://www.jma.go.jp/bosai/forecast/data/forecast/**', r => r.fulfill({ status: 503, body: '' }));
    await page.clock.setFixedTime(new Date(t0 + 11 * 60000));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('#err')).toBeVisible();
    await page.unroute('https://www.jma.go.jp/bosai/forecast/data/forecast/**');
    await page.clock.setFixedTime(new Date(t0 + 14 * 60000));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('#err')).toBeHidden();
    await expect(page.locator('#updated')).toHaveText('12:54 更新');
    errors = errors.filter(e => !/Failed to load resource/.test(e));
  });

  test('エラーカードをタップすると再読み込み', async ({ page }) => {
    errors = await openApp(page, { jmaFail: true });
    await expect(page.locator('#err')).toBeVisible();
    await page.unroute('https://www.jma.go.jp/bosai/forecast/data/forecast/**');
    const { json: j } = require('./helpers');
    await page.route('https://www.jma.go.jp/bosai/forecast/data/forecast/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(j('forecast.json')) }));
    await page.locator('#err').click();
    await ready(page);
    await expect(page.locator('#err')).toBeHidden();
    errors = errors.filter(e => !/Failed to load resource/.test(e));
  });

  test('なぞり中にタブを切り替えると吹き出しが消える', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    const b = await page.locator('#chartwrap').boundingBox();
    await page.locator('#chartwrap').dispatchEvent('pointerdown', { clientX: b.x + b.width / 2, clientY: b.y + 20, pointerType: 'mouse', buttons: 1 });
    await expect(page.locator('#tip')).toBeVisible();
    await page.locator('button[data-tab="wind"]').click();
    await expect(page.locator('#tip')).toBeHidden();
  });

  test('最低が最高を超えない（出典が混ざっても逆転しない）', async ({ page }) => {
    errors = await openApp(page, { patch: (n, d) => { if (n === 'om_jma') d.hourly.temperature_2m = d.hourly.temperature_2m.map(v => v + 10); return d; } });
    await ready(page);
    const hi = parseInt(await page.locator('#c-hilo .hi').innerText());
    const lo = parseInt(await page.locator('#c-hilo .lo').innerText());
    expect(lo).toBeLessThanOrEqual(hi);
    const widths = await page.locator('#week .bar > div').evaluateAll(es => es.map(e => e.getBoundingClientRect().width));
    widths.forEach(w => expect(w).toBeGreaterThanOrEqual(3.5));
  });

  test('最高=最低の日もレンジバーが見える', async ({ page }) => {
    errors = await openApp(page, { patch: (n, d) => {
      if (n === 'forecast') d[1].timeSeries[1].areas.forEach(a => { a.tempsMax = a.tempsMax.map(v => v === '' ? '' : '-12'); a.tempsMin = a.tempsMin.map(v => v === '' ? '' : '-12'); });
      return d; } });
    await ready(page);
    const widths = await page.locator('#week .bar > div').evaluateAll(es => es.map(e => e.getBoundingClientRect().width));
    widths.forEach(w => expect(w).toBeGreaterThanOrEqual(3.5));
  });

  test('今日・明日表示で -20° でも列からはみ出さない', async ({ page }) => {
    errors = await openApp(page, { patch: (n, d) => { if (n === 'om_jma') d.hourly.temperature_2m = d.hourly.temperature_2m.map(() => -20.4); return d; } });
    await ready(page);
    await page.locator('button[data-mode="6h"]').click();
    const over = await page.locator('#htable .hcol .hv').evaluateAll(es => es.filter(e => e.scrollWidth > e.clientWidth).length);
    expect(over).toBe(0);
  });

  test('風向きが欠損なら矢印を出さない', async ({ page }) => {
    errors = await openApp(page, { patch: (n, d) => { if (n === 'om_jma') d.hourly.wind_direction_10m = d.hourly.wind_direction_10m.map(() => null); return d; } });
    await ready(page);
    await expect(page.locator('#htable .warr')).toHaveCount(0);
    await page.locator('button[data-tab="wind"]').click();
    await expect(page.locator('#chart .warr')).toHaveCount(0);
  });

  test('週間の降水確率が短くても「undefined」を出さない', async ({ page }) => {
    errors = await openApp(page, { patch: (n, d) => { if (n === 'forecast') d[1].timeSeries[0].areas[0].pops.length = 3; return d; } });
    await ready(page);
    await expect(page.locator('#week')).not.toContainText('undefined');
  });

  test('best_match の形が崩れていても画面全体は落ちない', async ({ page }) => {
    errors = await openApp(page, { patch: (n, d) => { if (n === 'om_best') { delete d.hourly.precipitation_probability; delete d.daily; } return d; } });
    await ready(page);
    await expect(page.locator('#err')).toBeHidden();
    await expect(page.locator('[data-life="uv"] .v')).toHaveText('--');
  });

  test('古いデータでも「今日」は1行だけ、過去の日は出さない', async ({ page }) => {
    errors = await openApp(page, { time: '2026-12-21T10:00:00+09:00' });
    await ready(page);
    await expect(page.locator('#week .wrow .wd', { hasText: '今日' })).toHaveCount(1);
    await expect(page.locator('#week')).not.toContainText('18日');
  });

  test('日没後は晴れでも月のアイコン（日の入り 16:20）', async ({ page }) => {
    errors = await openApp(page, { patch: (n, d) => { if (n === 'om_jma') d.hourly.weather_code = d.hourly.weather_code.map(() => 0); return d; } });
    await ready(page);
    const col = h => page.locator('#htable .hcol').nth(h - 12).locator('.hic');
    expect(await col(15).innerHTML()).toContain('#ffd479');
    expect(await col(16).innerHTML()).toContain('#f4f1e8');
  });

  test('自動更新で時刻が進んでも、見ていた列の位置を保つ', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    const keyAtLeft = () => page.evaluate(() => {
      const t = document.getElementById('htable'), cols = [...t.querySelectorAll('.hcol')];
      return cols[Math.round(t.scrollLeft / cols[0].offsetWidth)].dataset.key;
    });
    await page.locator('#htable').evaluate(e => { e.scrollLeft = 10 * 46; });
    const before = await keyAtLeft();
    await page.clock.setFixedTime(new Date(new Date(NOW).getTime() + 80 * 60000));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(() => window.__loads >= 2);
    expect(await keyAtLeft()).toBe(before);
  });

  test('特別警報は先頭に、専用の色で', async ({ page }) => {
    errors = await openApp(page, { warning: cityWarn([{ code: '14', status: '発表' }, { code: '33', status: '発表' }]) });
    await ready(page);
    await expect(page.locator('#warns .tag').first()).toHaveText('大雨特別警報');
    await expect(page.locator('#warns .tag.special')).toHaveCount(1);
  });

  test('ファビコンを指定している', async ({ page }) => {
    errors = await openApp(page);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', 'icon.png');
  });
});

// ---- レッドチーム2周目の回帰テスト ----
test.describe('回帰2', () => {
  test('取得先が応答しなくても、タイムアウト後に他の部分を描画する', async ({ page }) => {
    await page.addInitScript(() => { window.__fetchTimeout = 600; });
    errors = await openApp(page);
    await page.unroute('https://www.jma.go.jp/bosai/amedas/data/latest_time.txt');
    await page.route('https://www.jma.go.jp/bosai/amedas/data/latest_time.txt', () => {}); // 応答しない
    await page.reload();
    await ready(page);
    await expect(page.locator('#err')).toBeHidden();
    await expect(page.locator('[data-obs="humidity"] .v')).toHaveText('--');
    await expect(page.locator('#obs-time')).toHaveText('実況なし');
  });

  test('空とアイコンの昼夜が一致する（日の出前は夜）', async ({ page }) => {
    errors = await openApp(page, {
      time: '2026-12-17T06:00:00+09:00',
      patch: (n, d) => { if (n === 'forecast') d[0].timeSeries[0].areas.forEach(a => { a.weatherCodes[0] = '100'; }); return d; },
    });
    await ready(page);
    await expect(page.locator('#sky')).toHaveAttribute('data-phase', 'night');
    expect(await page.locator('#hero-icon').innerHTML()).toContain('#f4f1e8'); // 月
  });

  test('空の状態: 昼・夕（日の入り前後）・夜', async ({ page }) => {
    for (const [t, ph] of [['12:40', 'day'], ['16:00', 'dusk'], ['16:50', 'dusk'], ['17:10', 'night']]) {
      errors = await openApp(page, { time: `2026-12-17T${t}:00+09:00` });
      await ready(page);
      await expect(page.locator('#sky')).toHaveAttribute('data-phase', ph);
    }
  });

  test('週間の「今日」は短期予報（新しい発表）の天気を使う', async ({ page }) => {
    errors = await openApp(page, {
      time: '2026-12-18T09:00:00+09:00',
      patch: (n, d) => {
        if (n === 'forecast') { const ts = d[0].timeSeries[0]; const i = ts.timeDefines.findIndex(t => t.startsWith('2026-12-18')); ts.areas.forEach(a => { a.weatherCodes[i] = '100'; }); }
        return d;
      },
    });
    await ready(page);
    expect(await page.locator('#week .wrow').first().locator('.wi').innerHTML()).toContain('#ffd479');
    expect(await page.locator('#hero-icon').innerHTML()).toContain('#ffd479');
  });

  test('daily の一部が欠けても落ちない', async ({ page }) => {
    errors = await openApp(page, { patch: (n, d) => {
      if (n === 'om_best') delete d.daily.uv_index_max;
      if (n === 'om_jma') { delete d.daily.sunrise; delete d.daily.sunset; }
      return d; } });
    await ready(page);
    await expect(page.locator('#err')).toBeHidden();
    await expect(page.locator('[data-life="uv"] .v')).toHaveText('--');
    await expect(page.locator('[data-obs="sun"] .v')).toHaveText('--');
  });

  test('幅320pxでタブが折り返さず、文字がはみ出さない', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    errors = await openApp(page, { patch: (n, d) => { if (n === 'amedas') d['35426'].pressure = [1023.4, 0]; return d; } });
    await ready(page);
    await page.locator('button[data-tab="precip"]').click();
    const hs = await page.locator('.tabs button').evaluateAll(es => es.map(e => e.getBoundingClientRect().height));
    hs.forEach(h => expect(h).toBeLessThanOrEqual(34));
    const over = await page.evaluate(() => [...document.querySelectorAll('#life .v, #obs .v')]
      .filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent));
    expect(over).toEqual([]);
  });

  test('高さだけ変わっても吹き出しは消えない', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    const b = await page.locator('#chartwrap').boundingBox();
    await page.locator('#chartwrap').dispatchEvent('pointerdown', { clientX: b.x + b.width / 2, clientY: b.y + 20, pointerType: 'mouse', buttons: 1 });
    await expect(page.locator('#tip')).toBeVisible();
    const vp = page.viewportSize();
    await page.setViewportSize({ width: vp.width, height: vp.height - 60 });
    await page.waitForTimeout(100);
    await expect(page.locator('#tip')).toBeVisible();
  });

  test('エラーカードは Enter でも再読み込みできる', async ({ page }) => {
    errors = await openApp(page, { jmaFail: true });
    await expect(page.locator('#err')).toBeVisible();
    await page.unroute('https://www.jma.go.jp/bosai/forecast/data/forecast/**');
    await page.route('https://www.jma.go.jp/bosai/forecast/data/forecast/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(json('forecast.json')) }));
    await page.locator('#err').focus();
    await page.keyboard.press('Enter');
    await ready(page);
    await expect(page.locator('#err')).toBeHidden();
    errors = errors.filter(e => !/Failed to load resource/.test(e));
  });
});

// ---- レッドチーム3周目の回帰テスト ----
test.describe('回帰3', () => {
  test('本文の受信が止まっても、タイムアウト後に描画する', async ({ page }) => {
    await page.addInitScript(() => {
      window.__fetchTimeout = 500;
      const f = window.fetch;
      window.fetch = function (u, o) {
        if (String(u).includes('overview_forecast')) return Promise.resolve(new Response(new ReadableStream({ start() {} }), { status: 200 }));
        return f.call(this, u, o);
      };
    });
    errors = await openApp(page);
    await ready(page);
    await expect(page.locator('#err')).toBeHidden();
    await expect(page.locator('#overview')).toHaveText('取得できませんでした');
  });

  test('2回目の描画に失敗したら「更新」時刻は前回のまま', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    await page.route('https://api.open-meteo.com/**', r => {
      const jma = r.request().url().includes('models=jma_seamless');
      const d = json(jma ? 'om_jma.json' : 'om_best.json');
      if (jma) d.hourly.time = [];
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(d) });
    });
    await page.clock.setFixedTime(new Date(new Date(NOW).getTime() + 15 * 60000));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('#err')).toBeVisible();
    await expect(page.locator('#updated')).toHaveText('12:40 更新');
  });

  test('初回失敗時: 空は季節に合った昼夜、上段は「取得失敗」', async ({ page }) => {
    errors = await openApp(page, { jmaFail: true, time: '2026-12-17T06:00:00+09:00' });
    await expect(page.locator('#err')).toBeVisible();
    await expect(page.locator('#sky')).toHaveAttribute('data-phase', 'night');
    await expect(page.locator('#obs-time')).toHaveText('取得失敗');
    errors = errors.filter(e => !/Failed to load resource/.test(e));
  });

  test('日の出入りが無くても空とアイコンの昼夜が一致', async ({ page }) => {
    const clear = (n, d) => {
      if (n === 'om_jma') { delete d.daily; d.hourly.weather_code = d.hourly.weather_code.map(() => 0); }
      if (n === 'forecast') d[0].timeSeries[0].areas.forEach(a => { a.weatherCodes = a.weatherCodes.map(() => '100'); });
      return d;
    };
    errors = await openApp(page, { time: '2026-12-17T17:30:00+09:00', patch: clear });
    await ready(page);
    await expect(page.locator('#sky')).toHaveAttribute('data-phase', 'night');
    expect(await page.locator('#hero-icon').innerHTML()).toContain('#f4f1e8');
  });

  test('日没直前はヒーローと「今」の列がどちらも太陽', async ({ page }) => {
    errors = await openApp(page, {
      time: '2026-12-17T16:10:00+09:00',
      patch: (n, d) => {
        if (n === 'om_jma') d.hourly.weather_code = d.hourly.weather_code.map(() => 0);
        if (n === 'forecast') d[0].timeSeries[0].areas.forEach(a => { a.weatherCodes = a.weatherCodes.map(() => '100'); });
        return d;
      },
    });
    await ready(page);
    expect(await page.locator('#hero-icon').innerHTML()).toContain('#ffd479');
    expect(await page.locator('#htable .hcol').first().locator('.hic').innerHTML()).toContain('#ffd479');
  });
});

// ---- レッドチーム4周目の回帰テスト ----
test.describe('回帰4', () => {
  const sunny = (n, d) => {
    if (n === 'om_jma') d.hourly.weather_code = d.hourly.weather_code.map(() => 0);
    if (n === 'forecast') d[0].timeSeries[0].areas.forEach(a => { a.weatherCodes = a.weatherCodes.map(() => '100'); });
    return d;
  };
  test('3時間毎の「今」の列と吹き出しもヒーローと同じ昼夜', async ({ page }) => {
    errors = await openApp(page, { time: '2026-12-17T16:10:00+09:00', patch: sunny });
    await ready(page);
    await page.locator('button[data-mode="3h"]').click();
    expect(await page.locator('#htable .hcol').first().locator('.hic').innerHTML()).toContain('#ffd479');
    const b = await page.locator('#chartwrap').boundingBox();
    await page.locator('#chartwrap').dispatchEvent('pointerdown', { clientX: b.x + 2, clientY: b.y + 20, pointerType: 'mouse', buttons: 1 });
    expect(await page.locator('#tip').innerHTML()).toContain('#ffd479');
  });

  const bad = () => {
    const kindsObj = json('warning.json'); kindsObj.forEach(e => e.warning.class20Items.forEach(it => { if (it.areaCode === '0620100') it.kinds = {}; }));
    const noCity = json('warning.json'); noCity.forEach(e => { e.warning.class20Items = e.warning.class20Items.filter(it => it.areaCode !== '0620100'); });
    const stale = json('warning.json'); stale.forEach(e => { e.reportDatetime = '2026-05-28T09:48:00+09:00'; });
    return [['旧形式（オブジェクト）', { areaTypes: [] }], ['空配列', []], ['class20Items なし', [{ warning: {} }]],
      ['kinds がオブジェクト', kindsObj], ['山形市が無い', noCity], ['30日以上更新なし', stale]];
  };
  for (const [name, w] of bad()) {
    test(`警報JSONの形崩れ・古さ（${name}）は「取得できませんでした」、全体は描画`, async ({ page }) => {
      errors = await openApp(page, { warning: w });
      await ready(page);
      await expect(page.locator('#err')).toBeHidden();
      await expect(page.locator('#warns')).toHaveText('警報・注意報を取得できませんでした');
    });
  }

  test('取得失敗時に上段が中黒から始まらない', async ({ page }) => {
    errors = await openApp(page, { jmaFail: true });
    await expect(page.locator('#err')).toBeVisible();
    expect((await page.locator('.hero .upd').innerText()).trim()).toBe('取得失敗');
    errors = errors.filter(e => !/Failed to load resource/.test(e));
  });

  test('今日の日の出入りが null ならタイルは「--」', async ({ page }) => {
    errors = await openApp(page, { patch: (n, d) => { if (n === 'om_jma') { d.daily.sunrise[0] = null; d.daily.sunset[0] = null; } return d; } });
    await ready(page);
    await expect(page.locator('[data-obs="sun"] .v')).toHaveText('--');
  });
});

// ---- レッドチーム5周目の回帰テスト（警報を新形式 r8 へ移行） ----
test.describe('回帰5', () => {
  test('既定の固定データ（r8）から雷注意報を読む', async ({ page }) => {
    errors = await openApp(page);
    await ready(page);
    await expect(page.locator('#warns .tag')).toHaveText(['雷注意報']);
  });

  test('危険警報は特別警報の次、警報より前に、専用の色で', async ({ page }) => {
    errors = await openApp(page, { warning: cityWarn([{ code: '12', status: '発表' }, { code: '05', status: '継続' }, { code: '43', status: '発表' }, { code: '39', status: '発表' }]) });
    await ready(page);
    await expect(page.locator('#warns .tag')).toHaveText(['土砂災害特別警報', '大雨危険警報', '暴風警報', '大雪注意報']);
    await expect(page.locator('#warns .tag.danger')).toHaveCount(1);
    await expect(page.locator('#warns .tag.special')).toHaveCount(1);
  });

  test('解除・「なし」・未知のコードは出さない', async ({ page }) => {
    errors = await openApp(page, { warning: cityWarn([{ code: '14', status: '解除' }, { status: '発表警報・注意報はなし' }, { code: '99', status: '発表' }]) });
    await ready(page);
    await expect(page.locator('#warns')).toHaveText('発表中の警報・注意報はありません');
  });

  test('複数の電文にまたがる警報をまとめる（重複なし）', async ({ page }) => {
    const w = cityWarn([]);
    w[0].warning.class20Items.find(it => it.areaCode === '0620100').kinds = [{ code: '06', status: '発表' }];
    w[3].warning.class20Items.find(it => it.areaCode === '0620100').kinds = [{ code: '14', status: '発表' }, { code: '06', status: '継続' }];
    errors = await openApp(page, { warning: w });
    await ready(page);
    await expect(page.locator('#warns .tag')).toHaveText(['大雪警報', '雷注意報']);
  });

  test('乾燥注意報（新形式）で生活指数の乾燥が「かなり乾燥」（湿度が高くても）', async ({ page }) => {
    const wet = (n, d) => { if (n === 'om_jma') d.hourly.relative_humidity_2m = d.hourly.relative_humidity_2m.map(() => 90); return d; };
    errors = await openApp(page, { patch: wet });
    await ready(page);
    await expect(page.locator('[data-life="dry"] .v')).toHaveText('うるおい');
    errors = await openApp(page, { patch: wet, warning: cityWarn([{ code: '21', status: '発表' }]) });
    await ready(page);
    await expect(page.locator('[data-life="dry"] .v')).toHaveText('かなり乾燥');
  });

  test('日の出入りが文字列でなくても落ちない', async ({ page }) => {
    errors = await openApp(page, { patch: (n, d) => { if (n === 'om_jma') d.daily.sunrise[0] = 1765920000; return d; } });
    await ready(page);
    await expect(page.locator('#err')).toBeHidden();
    await expect(page.locator('[data-obs="sun"] .v')).toHaveText('--');
  });
});

// ---- レッドチーム6周目の回帰テスト ----
test.describe('回帰6', () => {
  test('class20Items の無い電文や null の電文は読み飛ばす', async ({ page }) => {
    const w = cityWarn([{ code: '03', status: '発表' }]);
    w.push({ reportDatetime: '2026-12-17T10:00:00+09:00', dataTypeCode: 'VPWW57', warning: { class10Items: [] } }, { reportDatetime: '2026-12-17T10:00:00+09:00', warning: null }, null);
    errors = await openApp(page, { warning: w });
    await ready(page);
    await expect(page.locator('#warns .tag')).toHaveText(['大雨警報']);
  });

  test('同じ現象は最も高い段階だけ（大雨危険警報と大雨警報・注意報 → 危険警報のみ、暴風と強風 → 暴風）', async ({ page }) => {
    errors = await openApp(page, { warning: cityWarn([{ code: '10', status: '発表' }, { code: '03', status: '継続' }, { code: '43', status: '発表' }, { code: '15', status: '発表' }, { code: '05', status: '発表' }, { code: '14', status: '発表' }]) });
    await ready(page);
    await expect(page.locator('#warns .tag')).toHaveText(['大雨危険警報', '暴風警報', '雷注意報']);
  });

  test('状態が欠けていても表示、数値コードも読む', async ({ page }) => {
    errors = await openApp(page, { warning: cityWarn([{ code: '06' }, { code: 14, status: '発表' }]) });
    await ready(page);
    await expect(page.locator('#warns .tag')).toHaveText(['大雪警報', '雷注意報']);
  });
});

// ---- レッドチーム7周目の回帰テスト ----
test.describe('回帰7', () => {
  test('朝（週間が今日始まり）でも明日の行は短期予報の最高・最低・降水確率', async ({ page }) => {
    const patch = (n, d) => {
      if (n !== 'forecast') return d;
      const w = d[1];
      w.timeSeries[0].timeDefines = w.timeSeries[0].timeDefines.map(t => t.replace(/2026-12-(\d\d)/, (m, dd) => `2026-12-${String(+dd - 1).padStart(2, '0')}`));
      w.timeSeries[1].timeDefines = w.timeSeries[0].timeDefines.slice();
      const a = w.timeSeries[1].areas[0];
      a.tempsMax = ['', '15', '5', '3', '5', '6', '7']; a.tempsMin = ['', '9', '-1', '-1', '-2', '-2', '-2'];
      w.timeSeries[0].areas[0].pops = ['', '10', '80', '40', '40', '30', '30'];
      return d;
    };
    errors = await openApp(page, { patch, time: '2026-12-17T07:00:00+09:00' });
    await ready(page);
    const tmw = page.locator('#week .wrow').nth(1);
    await expect(tmw.locator('.hi')).not.toHaveText('15°');
    await expect(tmw.locator('.lo')).not.toHaveText('9°');
    await expect(tmw.locator('.wp')).not.toHaveText('10%');
    // 3日目は週間の値
    await expect(page.locator('#week .wrow').nth(2).locator('.hi')).toHaveText('5°');
  });

  test('数値の警報コード（3, 5）を 03, 05 として読む', async ({ page }) => {
    errors = await openApp(page, { warning: cityWarn([{ code: 3, status: '発表' }, { code: 10, status: '発表' }, { code: 5, status: '発表' }]) });
    await ready(page);
    await expect(page.locator('#warns .tag')).toHaveText(['大雨警報', '暴風警報']);
  });

  test('class20Items がオブジェクト・kinds の要素が文字列なら「取得できませんでした」', async ({ page }) => {
    const a = json('warning.json'); a[5].warning.class20Items = {};
    const b = json('warning.json'); b[5].warning.class20Items.find(it => it.areaCode === '0620100').kinds = ['14'];
    for (const w of [a, b]) {
      errors = await openApp(page, { warning: w });
      await ready(page);
      await expect(page.locator('#warns')).toHaveText('警報・注意報を取得できませんでした');
    }
  });
});

// ---- レッドチーム8周目の回帰テスト ----
test.describe('回帰8', () => {
  test('アメダスの気温だけ欠測なら「気温は予報値」と明記', async ({ page }) => {
    errors = await openApp(page, { patch: (n, d) => { if (n === 'amedas') d['35426'].temp = [null, 1]; return d; } });
    await ready(page);
    await expect(page.locator('#obs-time')).toHaveText('実況 12:30（気温は予報値）');
    await expect(page.locator('[data-obs="humidity"] .v')).not.toHaveText('--');
  });

  test('kinds の要素が配列・山形市の kinds が空なら「取得できませんでした」', async ({ page }) => {
    const empty = json('warning.json'); empty.forEach(e => e.warning.class20Items.forEach(it => { if (it.areaCode === '0620100') it.kinds = []; }));
    for (const w of [cityWarn([[]]), empty]) {
      errors = await openApp(page, { warning: w });
      await ready(page);
      await expect(page.locator('#warns')).toHaveText('警報・注意報を取得できませんでした');
    }
  });
});
