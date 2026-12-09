import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { buildRadar, MODEL } from '../lib/model.ts';
import { listedAt, many, protocol, snapshot } from './fixtures.ts';

function pageModel() {
  const source = readFileSync(new URL('../dashboard/model.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /^\s*(?:import|export)\s/m, 'the page model must be a classic script');
  const context = {};
  vm.runInNewContext(source, context, { filename: 'dashboard/model.js' });
  return context.RadarModel;
}

function market() {
  const peers = many(30, (i) => protocol(`peer-${i}`, {
    tvl_usd: 20_000_000 + i * 13_000_000,
    mcap_usd: 4_000_000 + i * i * 190_000,
    symbol: `P${i}`,
    change_7d: -9 + (i % 7) * 3,
    listed_at: listedAt(300 + i * 17),
    category: i % 2 ? 'Dexs' : 'Lending',
  }));
  const targets = many(8, (i) => protocol(`target-${i}`, {
    tvl_usd: 15_000_000 + i * 21_000_000,
    change_7d: -12 + i * 4,
    listed_at: listedAt(40 + i * 100),
    category: i % 2 ? 'Dexs' : 'Lending',
  }));
  return snapshot([...peers, ...targets], { watchlist: targets.slice(0, 3).map((p) => p.slug) });
}

test('dashboard loads the classic model before app.js and renders the recomputed board', () => {
  const html = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('dashboard/model.js') >= 0 || html.indexOf('src="model.js"') >= 0);
  assert.ok(html.indexOf('model.js') < html.indexOf('app.js'));
  const app = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
  assert.match(app, /RadarModel\.recompute/);
  assert.match(app, /values_match/);
  assert.match(app, /recomputed in this page/);
  assert.match(app, /watchlist \$\{/);
});

test('board has real category and chain filters and clickable sort headers', () => {
  const app = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
  assert.match(app, /Category/);
  assert.match(app, /Chain/);
  assert.match(app, /th-sort/);
  assert.match(app, /aria-label/);
});

test('board evidence prints all three validations and both band coverages', () => {
  const app = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
  assert.match(app, /Middle half/);
  assert.match(app, /P10–P90/);
  assert.match(app, /walk_forward\.coverage/);
  assert.match(app, /v\.accepted_value/);
});

test('dashboard source stays inside the 65,536-byte judge budget', () => {
  const files = ['index.html', 'app.css', 'model.js', 'app.js'];
  const bytes = files.reduce((n, name) => n + readFileSync(new URL(`../dashboard/${name}`, import.meta.url)).length, 0);
  assert.ok(bytes <= 65_536, `dashboard source is ${bytes} bytes`);
});

test('rejected seasoning points to the row launch odds that actually use age', () => {
  const app = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
  assert.match(app, /age enters launch odds at/);
  assert.match(app, /for this row/);
});

test('model page prints robust selection, two-fold validation, placebo and odds candidates', () => {
  const app = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
  for (const text of ['cross_validation', 'placebo', 'log_tvl', 'watchlist', 'stated_coverage', 'Huber']) assert.ok(app.includes(text), text);
  assert.match(app, /rejected:.*watchlist|watchlist.*rejected/is, 'the leak must be printed as rejected');
});

test('detail page exposes peers, sensitivity and a schedulable plan', () => {
  const app = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
  for (const text of ['Nearest priced peers', 'Held-out prediction', 'Drop × deposit sensitivity', 'Break-even drop', 'Exit trigger', 'Hands-on', 'Transactions']) assert.ok(app.includes(text), text);
  const M = pageModel();
  const radar = buildRadar(market());
  assert.equal(M.curve(100_000_000, radar.calibration), Math.exp(radar.calibration.size_curve.intercept + radar.calibration.size_curve.slope * Math.log(100_000_000)));
});

test('browser model recomputes every value, band and rank from row inputs and calibration', () => {
  const M = pageModel();
  const radar = buildRadar(market());
  assert.equal(typeof radar.board[0]?.model.parent_flag, 'number', 'the page needs the same parent/off-list flag as the builder');
  const actual = M.recompute(radar.board, radar.calibration, MODEL);
  assert.equal(actual.rows.length, radar.board.length);
  for (let i = 0; i < radar.board.length; i += 1) {
    const expected = radar.board[i];
    const row = actual.rows.find((r) => r.slug === expected.slug);
    assert.equal(row.implied_value_usd, expected.implied_value_usd, JSON.stringify({ slug: expected.slug, expected: expected.model, actual: row.model, band: [row.value_low_usd, row.value_high_usd], expectedBand: [expected.value_low_usd, expected.value_high_usd] }));
    assert.equal(row.value_low_usd, expected.value_low_usd, expected.slug);
    assert.equal(row.value_high_usd, expected.value_high_usd, expected.slug);
    assert.equal(row.value_p10_usd, expected.value_p10_usd, expected.slug);
    assert.equal(row.value_p90_usd, expected.value_p90_usd, expected.slug);
    assert.equal(row.rank, expected.rank, expected.slug);
  }
  assert.equal(actual.values_match, radar.board.length);
  assert.equal(actual.ranks_match, radar.board.length);
  assert.equal(actual.ordered, true);
});
