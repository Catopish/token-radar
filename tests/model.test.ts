import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listedAt, many, protocol, snapshot } from './fixtures.ts';
import {
  ALL_ODDS,
  ALL_TERMS,
  MODEL,
  NO_TERMS,
  ageDays,
  buildBoard,
  buildRadar,
  calibrate,
  fitIssuance,
  fitSizeCurve,
  growthMultiplier,
  impliedValue,
  isRankable,
  rocAuc,
  seasoningMultiplier,
  tokenStatus,
  validateModel,
} from '../lib/model.ts';
import * as model from '../lib/model.ts';

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const cut4 = (n: number) => Math.abs(n * 1e4 - Math.round(n * 1e4)) < 1e-6;

/** A full odds-term set, every flag off unless named: keeps every candidate literal in one place. */
const oddsTerms = (on: Partial<Record<'age' | 'growth' | 'log_tvl' | 'category' | 'chains' | 'parent' | 'watchlist', boolean>>) => ({
  age: false,
  growth: false,
  log_tvl: false,
  category: false,
  chains: false,
  parent: false,
  watchlist: false,
  ...on,
});

/**
 * A synthetic market with priced peers on a power curve, growth in the cap, a few wild peers for the
 * robust fit, and pre-token records whose size, category and watchlist membership all carry a signal.
 */
function candidateMarket() {
  const peers = many(48, (i) => {
    const tvl = 10_000_000 * (1 + (i % 12)) ** 1.4;
    const change = -10 + (i % 9);
    const cap = Math.round(20_000 * tvl ** 0.55 * Math.exp(0.04 * change) * (i % 11 === 0 ? 12 : 1));
    return protocol(`peer-${i}`, {
      tvl_usd: tvl,
      mcap_usd: cap,
      symbol: `P${i}`,
      change_7d: change,
      listed_at: listedAt(600 + (i % 30) * 10),
      category: i % 2 === 0 ? 'Dexs' : 'Lending',
      chains: Array.from({ length: 1 + (i % 6) }, (_, k) => `Chain${k}`),
    });
  });
  const pre = many(48, (i) =>
    protocol(`pre-${i}`, {
      tvl_usd: 8_000_000 + i * 1_500_000,
      change_7d: -18 + (i % 13),
      listed_at: listedAt(10 + (i % 12) * 20),
      category: i % 3 === 0 ? 'Risk Curators' : i % 2 === 0 ? 'Dexs' : 'Lending',
      chains: Array.from({ length: 1 + (i % 5) }, (_, k) => `Chain${k}`),
    }),
  );
  // Every pre-token record above the $50M floor is on the watchlist but the last four, so an
  // off-watchlist record above the floor is rare and marks a record the rule left out.
  const above = pre.filter((p) => p.tvl_usd >= 50_000_000);
  return snapshot([...peers, ...pre], { watchlist: above.slice(0, Math.max(0, above.length - 4)).map((p) => p.slug) });
}

let candidateSnapshotCache: ReturnType<typeof candidateMarket> | null = null;
const candidateSnapshot = () => (candidateSnapshotCache ??= candidateMarket());
let candidateValidationCache: ReturnType<typeof validateModel> | null = null;
const candidateValidation = () => (candidateValidationCache ??= validateModel(candidateSnapshot()));

/** A small priced market, enough for two deterministic calls without paying for the large fixture twice. */
function smallMarket(count = 24) {
  const peers = many(count, (i) => {
    const tvl = 10_000_000 * (1 + (i % 8)) ** 1.3;
    return protocol(`peer-${i}`, {
      tvl_usd: tvl,
      mcap_usd: Math.round(30_000 * tvl ** 0.6 * (i % 9 === 0 ? 3 : 1)),
      symbol: `P${i}`,
      change_7d: -6 + (i % 7),
      listed_at: listedAt(500 + (i % 20) * 10),
      category: i % 2 === 0 ? 'Dexs' : 'Lending',
      chains: Array.from({ length: 1 + (i % 4) }, (_, k) => `Chain${k}`),
    });
  });
  const pre = many(count, (i) =>
    protocol(`pre-${i}`, { tvl_usd: 12_000_000 + i * 2_000_000, change_7d: -12 + (i % 9), listed_at: listedAt(20 + (i % 10) * 20) }),
  );
  return snapshot([...peers, ...pre], { watchlist: pre.filter((p) => p.tvl_usd >= 50_000_000).map((p) => p.slug) });
}

test('tokenStatus: live when any token field is recorded, pre-token only when all three are null', () => {
  assert.equal(tokenStatus(protocol('none')), 'pre-token');
  assert.equal(tokenStatus(protocol('symbol', { symbol: 'AAA' })), 'live');
  assert.equal(tokenStatus(protocol('gecko', { gecko_id: 'aaa' })), 'live');
  assert.equal(tokenStatus(protocol('mcap', { mcap_usd: 1 })), 'live');
});

test('isRankable: the watchlist own rule without its floor', () => {
  assert.equal(isRankable(protocol('plain')), true);
  assert.equal(isRankable(protocol('pool', { category: 'Staking Pool' })), true);
  assert.equal(isRankable(protocol('cross', { category: 'Cross Chain Bridge' })), true);
  assert.equal(isRankable(protocol('token', { symbol: 'X' })), false);
  for (const category of ['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']) {
    assert.equal(isRankable(protocol('cat', { category })), false, category);
  }
  assert.equal(isRankable(protocol('v2', { name: 'Thing V2' })), false);
  assert.equal(isRankable(protocol('v10', { name: 'thing v10.1' })), false);
  assert.equal(isRankable(protocol('ten', { name: 'thing 2.0' })), false);
  assert.equal(isRankable(protocol('wrapped', { name: 'Wrapped Thing' })), false);
  assert.equal(isRankable(protocol('staked', { name: 'Thing STAKED SOL' })), false);
  assert.equal(isRankable(protocol('staking', { name: 'Stark BTC Staking' })), false);
  for (const name of ['Binance staked ETH', 'Coinbase Wrapped BTC', 'Bybit Something', 'Kraken Thing', 'Bitget X', 'OKX X', 'Bitfinex X', 'Gemini X']) {
    assert.equal(isRankable(protocol('ex', { name })), false, name);
  }
  assert.equal(isRankable(protocol('not-an-exchange', { name: 'Binancee Finance' })), true);
  assert.equal(isRankable(protocol('word-inside', { name: 'Unwrapped Finance' })), true);
  assert.equal(isRankable(protocol('not-a-version', { name: 'Dex 2' })), true);
});

test('ageDays: whole days between the snapshot date and the listing, null without a listing', () => {
  assert.equal(ageDays('2026-11-14', '2026-11-14'), 0);
  assert.equal(ageDays('2026-11-14', '2026-08-16'), 90);
  assert.equal(ageDays('2026-11-14', '2027-01-01'), 0);
  assert.equal(ageDays('2026-11-14', null), null);
  assert.equal(ageDays('2026-11-14', 'not a date'), null);
});

test('calibrate: the flat multiple is the median peer ratio and the fallback when there are no peers', () => {
  const snap = snapshot([
    protocol('a', { tvl_usd: 100, mcap_usd: 10, symbol: 'A' }),
    protocol('b', { tvl_usd: 100, mcap_usd: 20, symbol: 'B' }),
    protocol('c', { tvl_usd: 100, mcap_usd: 60, symbol: 'C' }),
    protocol('new', { tvl_usd: 100 }),
  ]);
  const cal = calibrate(snap);
  assert.equal(cal.peer_count, 3);
  near(cal.global_multiple, 0.2);
  const zero = calibrate(snapshot([protocol('a', { tvl_usd: 0, mcap_usd: 10, symbol: 'A' }), protocol('b')]));
  assert.equal(zero.peer_count, 0);
  assert.equal(zero.global_multiple, zero.fallback_multiple);
  assert.equal(zero.size_curve.peers, 0);
});

test('calibrate: category is a shrunk adjustment on the size curve, and an unread category is 1', () => {
  const rows = [
    ...many(20, (i) => protocol(`dex-${i}`, { category: 'Dexs', tvl_usd: 10_000_000 * (1 + i), mcap_usd: 2 * (10_000_000 * (1 + i)), symbol: `D${i}` })),
    ...many(20, (i) => protocol(`lend-${i}`, { category: 'Lending', tvl_usd: 10_000_000 * (1 + i), mcap_usd: 0.5 * (10_000_000 * (1 + i)), symbol: `L${i}` })),
    protocol('new-thin', { category: 'Risk Curators', tvl_usd: 50_000_000 }),
  ];
  const cal = calibrate(snapshot(rows));
  assert.ok(cal.categoryOf('Dexs').factor > 1.4, `Dexs factor ${cal.categoryOf('Dexs').factor}`);
  assert.ok(cal.categoryOf('Lending').factor < 0.7, `Lending factor ${cal.categoryOf('Lending').factor}`);
  assert.equal(cal.categoryOf('Risk Curators').factor, 1);
  assert.equal(cal.categoryOf(null).factor, 1);
  assert.ok(cal.categoryOf('Dexs').peers === 20);
  assert.ok(cal.size_curve.slope > 0.5 && cal.size_curve.slope < 1.5, `slope ${cal.size_curve.slope}`);
});

test('calibrate: a protocol with no TVL or no market cap is no peer, and a zero or negative cap never reaches the band', () => {
  const snap = snapshot([
    ...many(5, (i) => protocol(`p-${i}`, { category: 'Dexs', tvl_usd: 100, mcap_usd: 20 + i, symbol: `P${i}` })),
    protocol('zero', { category: 'Dexs', tvl_usd: 100, mcap_usd: 0, symbol: 'Z' }),
    protocol('negative', { category: 'Dexs', tvl_usd: 100, mcap_usd: -1, symbol: 'N' }),
  ]);
  const cal = calibrate(snap);
  assert.equal(cal.categoryOf('Dexs').peers, 5);
  assert.ok(cal.band.low > 0, `band low ${cal.band.low}`);
  assert.ok(cal.peer_sample.every((p) => p.mcap_usd > 0));
});

test('calibrate: the market baseline is the median seven-day change of every protocol that reports one', () => {
  const snap = snapshot([
    protocol('a', { change_7d: -10 }),
    protocol('b', { change_7d: -4 }),
    protocol('c', { change_7d: -8 }),
    protocol('d', { change_7d: null }),
    protocol('e', { change_7d: 4000 }),
    protocol('f', { change_7d: -8 }),
  ]);
  near(calibrate(snap).market_change_7d, -8);
  assert.equal(calibrate(snapshot([protocol('a', { change_7d: null })])).market_change_7d, 0);
});

test('growthMultiplier: growth is read against the market own week, clamped, and neutral when unreported', () => {
  const cal = calibrate(snapshot([protocol('a', { change_7d: -8 })]));
  near(growthMultiplier(-8, cal), 1);
  near(growthMultiplier(2, cal), 1.05);
  near(growthMultiplier(-58, cal), 0.75);
  near(growthMultiplier(4448, cal), 1.5);
  near(growthMultiplier(null, cal), 1);
});

test('seasoningMultiplier: a listing earns full weight over its first year and half weight on the day it is listed', () => {
  const cal = calibrate(snapshot([protocol('a', { listed_at: listedAt(1000) })]));
  near(seasoningMultiplier(0, cal), 0.5);
  near(seasoningMultiplier(182.5, cal), 0.75);
  near(seasoningMultiplier(365, cal), 1);
  near(seasoningMultiplier(4000, cal), 1);
});

test('calibrate: the cohort table counts, per 270 days of listing age, how many protocols record no token', () => {
  const rows = [
    ...many(100, (i) => protocol(`c0-${i}`, { symbol: i < 40 ? 'T' : null, listed_at: listedAt(100 + (i % 50)) })),
    ...many(100, (i) => protocol(`c1-${i}`, { symbol: i < 80 ? 'T' : null, listed_at: listedAt(400 + (i % 50)) })),
    protocol('too-young', { listed_at: listedAt(10) }),
    protocol('bridge', { category: 'Bridge', listed_at: listedAt(120) }),
  ];
  const cal = calibrate(snapshot(rows));
  assert.deepEqual(
    cal.cohorts.map((c) => [c.from_age_days, c.to_age_days, c.total, c.pre_token]),
    [
      [0, 90, 1, 1],
      [90, 360, 100, 60],
      [360, null, 100, 20],
    ],
  );
  near(cal.cohorts[1]!.share, 0.6);
  assert.equal(cal.cohort_days, 270);
});

test('impliedValue: value-if-launched recomputes from the row inputs, and the odds then set the printed value', () => {
  const peers = many(30, (i) => protocol(`peer-${i}`, { tvl_usd: 10_000_000 * (1 + i), mcap_usd: 5_000_000 * (1 + i), symbol: `P${i}`, change_7d: i - 10, listed_at: listedAt(500 + i) }));
  const cal = calibrate(snapshot(peers));
  const row = protocol('x', { tvl_usd: 123_456_789, change_7d: 3.4567, listed_at: listedAt(500), category: 'Dexs' });
  const v = impliedValue(row, '2026-11-14', cal, MODEL, ALL_TERMS, ALL_ODDS);
  for (const key of ['peer_multiple', 'category_factor', 'growth_multiplier', 'seasoning', 'issuance_odds'] as const) assert.ok(cut4(v[key]), `${key} ${v[key]}`);
  const half = (n: number) => Math.floor(n + 0.5);
  assert.equal(v.value_if_launched_usd, half(half(row.tvl_usd * v.peer_multiple) * v.growth_multiplier * v.seasoning * v.category_factor));
  assert.equal(v.implied_value_usd, Math.max(1, half(v.value_if_launched_usd * v.issuance_odds)));
  assert.ok(v.value_low_usd >= 1 && v.value_low_usd <= v.implied_value_usd && v.value_high_usd >= v.implied_value_usd);
  near(v.growth_pct, Math.round((3.4567 - cal.market_change_7d) * 1e4) / 1e4);
});

test('impliedValue: a dust row still prints a positive dollar band, never a $0 lower bound', () => {
  const cal = calibrate(snapshot(many(10, (i) => protocol(`d-${i}`, { tvl_usd: 10_000_000 * (1 + i), mcap_usd: 2_000_000 * (1 + i), symbol: `D${i}` }))));
  const v = impliedValue(protocol('dust', { tvl_usd: 0.000001 }), '2026-11-14', cal);
  assert.ok(v.value_low_usd >= 1, `dollar low ${v.value_low_usd}`);
  assert.ok(v.value_high_usd >= v.value_low_usd);
});

test('buildBoard: covers every watchlist slug and ranks 1..N by implied value, ties by slug', () => {
  const snap = snapshot(
    [
      protocol('small', { tvl_usd: 10_000_000, listed_at: listedAt(100) }),
      protocol('big', { tvl_usd: 800_000_000, listed_at: listedAt(100) }),
      protocol('bbb-tie', { tvl_usd: 40_000_000, listed_at: listedAt(100) }),
      protocol('aaa-tie', { tvl_usd: 40_000_000, listed_at: listedAt(100) }),
      protocol('on-list-bridge', { category: 'Bridge', tvl_usd: 70_000_000, listed_at: listedAt(100) }),
      protocol('live', { symbol: 'T', tvl_usd: 900_000_000 }),
      protocol('versioned', { name: 'Thing V2', tvl_usd: 999_000_000 }),
    ],
    { watchlist: ['small', 'on-list-bridge'] },
  );
  const board = buildBoard(snap, MODEL, NO_TERMS, ALL_ODDS);
  assert.deepEqual(board.map((r) => r.slug), ['big', 'on-list-bridge', 'aaa-tie', 'bbb-tie', 'small']);
  assert.deepEqual(board.map((r) => r.rank), [1, 2, 3, 4, 5]);
  assert.equal(board[2]!.implied_value_usd, board[3]!.implied_value_usd);
  for (let i = 1; i < board.length; i++) assert.ok(board[i]!.implied_value_usd <= board[i - 1]!.implied_value_usd);
  assert.ok(board.every((r) => Number.isSafeInteger(r.implied_value_usd) && r.implied_value_usd > 0 && r.implied_value_usd <= 1e14));
  assert.deepEqual(board.filter((r) => r.on_watchlist).map((r) => r.slug).sort(), ['on-list-bridge', 'small']);
});

test('buildRadar: live rows sort by cap and set-aside rows say why each was left out', () => {
  const snap = snapshot([
    protocol('live-small', { symbol: 'S', mcap_usd: 10, tvl_usd: 5 }),
    protocol('live-big', { symbol: 'B', mcap_usd: 500, tvl_usd: 5 }),
    protocol('live-nomcap', { symbol: 'N', mcap_usd: null, tvl_usd: 5 }),
    protocol('live-zero', { symbol: 'Z', mcap_usd: 0, tvl_usd: 5 }),
    protocol('versioned', { name: 'Thing V2' }),
    protocol('lst', { category: 'Liquid Staking' }),
    protocol('exchange', { category: 'CEX' }),
    protocol('kraken', { name: 'Kraken Thing' }),
    protocol('plain'),
  ]);
  const { live, setAside } = buildRadar(snap);
  assert.deepEqual(live.map((r) => r.slug), ['live-big', 'live-small', 'live-nomcap', 'live-zero']);
  assert.equal(live.find((r) => r.slug === 'live-zero')!.mcap_usd, null);
  assert.deepEqual(
    setAside.map((r) => [r.slug, r.reason]).sort(),
    [
      ['exchange', 'exchange'],
      ['kraken', 'exchange'],
      ['lst', 'derived'],
      ['versioned', 'versioned'],
    ],
  );
});

test('buildBoard: every row carries the snapshot fields, the odds inputs and a finished farm plan', () => {
  const snap = snapshot([protocol('a', { chains: ['Solana', 'Eclipse'], category: 'Dexs', listed_at: listedAt(300) })], { watchlist: ['a'] });
  const [row] = buildBoard(snap);
  assert.ok(row);
  assert.equal(row.name, 'a');
  assert.deepEqual(row.chains, ['Solana', 'Eclipse']);
  assert.equal(row.category, 'Dexs');
  assert.equal(row.age_days, 300);
  assert.deepEqual(row.tvl_twins, []);
  assert.ok(row.model.issuance_odds > 0 && row.model.issuance_odds < 1);
  assert.ok(row.odds_applied.includes('age'));
  assert.ok(row.farm_steps.length >= 3 && row.farm_steps.length <= 12);
  for (const step of row.farm_steps) {
    assert.ok(step.trim().length >= 20 && step.length <= 600, `${step.length}: ${step}`);
    assert.match(step, /Cost: .+\. Time: .+\.$/);
    assert.doesNotMatch(step, /NaN|undefined/);
  }
});

test('buildBoard: two pre-token records whose TVL matches to a tenth of a per cent are flagged as twins', () => {
  const board = buildBoard(
    snapshot([
      protocol('twin-a', { tvl_usd: 100_000_000, listed_at: listedAt(400) }),
      protocol('twin-b', { tvl_usd: 100_080_000, listed_at: listedAt(400) }),
      protocol('apart', { tvl_usd: 100_200_000, listed_at: listedAt(400) }),
      protocol('live-twin', { tvl_usd: 100_060_000, symbol: 'T' }),
    ]),
    MODEL,
    NO_TERMS,
    ALL_ODDS,
  );
  assert.deepEqual(Object.fromEntries(board.map((r) => [r.slug, r.tvl_twins])), {
    'twin-a': ['twin-b'],
    apart: [],
    'twin-b': ['twin-a'],
  });
});

test('buildBoard: the same protocols in another order give the same board and every shown number is cut to four decimals', () => {
  const rows = many(60, (i) =>
    protocol(`p-${i}`, {
      tvl_usd: (i * 7_654_321) % 900_000_000,
      change_7d: (i % 11) - 7,
      listed_at: listedAt((i * 97) % 1400),
      category: ['Dexs', 'Lending', 'RWA', 'Risk Curators'][i % 4] ?? null,
      symbol: i % 5 === 0 ? 'T' : null,
      mcap_usd: i % 5 === 0 ? 50_000_000 + i : null,
    }),
  );
  const forward = buildBoard(snapshot(rows, { watchlist: ['p-1', 'p-2'] }), MODEL, ALL_TERMS, ALL_ODDS);
  const backward = buildBoard(snapshot([...rows].reverse(), { watchlist: ['p-2', 'p-1'] }), MODEL, ALL_TERMS, ALL_ODDS);
  assert.equal(JSON.stringify(forward), JSON.stringify(backward));
  for (const row of forward) {
    for (const key of ['peer_multiple', 'peer_median', 'category_factor', 'growth_multiplier', 'seasoning', 'issuance_odds'] as const) {
      assert.ok(cut4(row.model[key]), `${row.slug} ${key} ${row.model[key]}`);
    }
  }
});

test('rocAuc: scores positive records against negatives, counting a tied score as half a win', () => {
  const scores = [
    { score: 0.9, label: 1 }, { score: 0.8, label: 1 }, { score: 0.4, label: 1 },
    { score: 0.7, label: 0 }, { score: 0.2, label: 0 }, { score: 0.4, label: 0 },
  ];
  assert.equal(rocAuc(scores), 0.8333);
  assert.equal(rocAuc(scores.map((r) => ({ ...r, label: 1 - r.label }))), 0.1667);
});

test('validateModel: the size curve is tested against the flat multiple, and the odds are scored on their own log loss', () => {
  const peers = many(100, (i) => {
    const tvl = 10_000_000 * (1 + (i % 12)) ** 1.4;
    return protocol(`peer-${i}`, {
      tvl_usd: tvl,
      mcap_usd: Math.round(20_000 * tvl ** 0.55 * (i % 7 === 0 ? 0.75 : i % 5 === 0 ? 1.3 : 1)),
      symbol: `P${i}`,
      change_7d: -2 + (i % 9),
      listed_at: listedAt(600 + (i % 40) * 10),
      category: ['Dexs', 'Lending', 'RWA'][i % 3] ?? null,
    });
  });
  const pre = many(100, (i) =>
    protocol(`pre-${i}`, { tvl_usd: 8_000_000 + i * 90_000, change_7d: -18 + (i % 13), listed_at: listedAt(10 + (i % 12) * 20), category: ['Dexs', 'Lending', 'RWA'][i % 3] ?? null }),
  );
  const v = validateModel(snapshot([...peers, ...pre]));
  assert.equal(v.peers, 100);
  assert.deepEqual(v.value_tests.map((t) => t.term), ['size', 'robust', 'category', 'growth', 'seasoning']);
  const size = v.value_tests[0]!;
  assert.equal(size.status, 'kept');
  assert.ok(size.candidate < size.baseline, `${size.candidate} !< ${size.baseline}`);
  assert.ok(v.accepted_value.includes('size'));
  assert.deepEqual(v.odds.tests.map((t) => t.term), ['age', 'growth', 'log_tvl', 'category', 'chains', 'parent', 'watchlist']);
  assert.ok(v.odds.accepted.includes('age'));
  assert.ok(v.odds.final_logloss < v.odds.baseline_logloss);
  assert.ok(v.odds.auc !== null && v.odds.auc >= 0 && v.odds.auc <= 1);
  assert.ok(cut4(v.odds.auc!));
  assert.ok(v.miss_factor > 1 && v.coverage >= 0 && v.coverage <= 1);
});

test('combinedParentFlag: only a parent record is flagged; watchlist membership is not an odds feature', () => {
  const snap = snapshot(
    [
      protocol('child', { name: 'Thing V2', tvl_usd: 1_000_000 }),
      protocol('base', { name: 'Thing', tvl_usd: 100_000_000 }),
      protocol('off', { tvl_usd: 60_000_000 }),
      protocol('on', { tvl_usd: 60_000_000 }),
      protocol('below', { tvl_usd: 10_000_000 }),
    ],
    { watchlist: ['on'] },
  );
  const at = (slug: string) => snap.protocols.find((p) => p.slug === slug)!;
  assert.equal(model.combinedParentFlag(snap, at('base')), 1, 'a record with a versioned child is a parent record');
  assert.equal(model.combinedParentFlag(snap, at('off')), 0, 'above the floor and off the watchlist is not a parent');
  assert.equal(model.combinedParentFlag(snap, at('on')), 0, 'above the floor but named by the watchlist');
  assert.equal(model.combinedParentFlag(snap, at('below')), 0, 'below the floor and no child');
});

test('fitIssuance: candidate columns are fitted only when their term is on, and small categories are shrunk', () => {
  const samples = many(240, (i) => ({
    age: 60 + (i % 24) * 40,
    growth: (i % 11) - 5,
    live: (i % 2 === 0 ? 1 : 0) as 0 | 1,
    log_tvl: Math.log(1_000_000 + i * 1_000_000),
    chains: 1 + (i % 9),
    category: i % 3 === 0 ? 'Dexs' : 'Lending',
    parent: (i % 4 === 0 ? 1 : 0) as 0 | 1,
  }));
  const base = fitIssuance(samples, oddsTerms({ age: true, growth: true })) as unknown as Record<string, number>;
  for (const key of ['log_tvl_coef', 'category_coef', 'chains_coef', 'parent_coef']) assert.equal(base[key], 0, key);
  const full = fitIssuance(samples, oddsTerms({ age: true, growth: true, log_tvl: true, category: true, chains: true, parent: true }));
  for (const key of ['log_tvl_coef', 'category_coef', 'chains_coef', 'parent_coef']) {
    assert.ok(Number.isFinite((full as unknown as Record<string, number>)[key]), key);
  }
  assert.ok('Dexs' in full.category_offsets && 'Lending' in full.category_offsets);
  // One lonely category with one live record cannot earn a factor near log(3): shrink holds it under 0.5.
  const lonely = [
    ...many(119, (i) => ({
      age: 200,
      growth: 0,
      live: (i % 2 === 0 ? 1 : 0) as 0 | 1,
      log_tvl: Math.log(50_000_000),
      chains: 1,
      category: 'Lending',
      parent: 0 as 0 | 1,
    })),
    { age: 200, growth: 0, live: 1 as 0 | 1, log_tvl: Math.log(50_000_000), chains: 1, category: 'Dexs', parent: 0 as 0 | 1 },
  ];
  const shrunk = fitIssuance(lonely, oddsTerms({ age: true }));
  assert.ok(Math.abs(shrunk.category_offsets['Dexs']!) < 0.5, `Dexs offset ${shrunk.category_offsets['Dexs']}`);
});

test('validateModel: the odds additions are tested one at a time and kept only on a strict log-loss win', () => {
  const v = candidateValidation();
  assert.deepEqual(v.odds.tests.map((t) => t.term), ['age', 'growth', 'log_tvl', 'category', 'chains', 'parent', 'watchlist']);
  assert.ok(v.odds.accepted.includes('age'), 'age stays in the odds');
  for (const t of v.odds.tests) {
    assert.equal(t.metric, 'logloss');
    assert.equal(t.peers, v.odds.records);
    assert.ok(Number.isFinite(t.baseline) && Number.isFinite(t.candidate), t.term);
  }
  for (const t of v.odds.tests.filter((t) => t.term !== 'age' && t.term !== 'watchlist')) {
    assert.equal(t.status, t.candidate < t.baseline - 1e-9 ? 'kept' : 'rejected', t.term);
  }
  const watchlist = v.odds.tests.find((t) => t.term === 'watchlist')!;
  assert.equal(watchlist.status, 'rejected');
  assert.ok(!v.odds.accepted.includes('watchlist'));
  const kept = ['age', ...v.odds.tests.filter((t) => t.term !== 'age' && t.term !== 'watchlist' && t.status === 'kept').map((t) => t.term)];
  assert.deepEqual(v.odds.accepted, kept);
  assert.ok(v.odds.final_logloss <= v.odds.baseline_logloss);
});

test('buildRadar: the accepted odds terms and their coefficients are the ones applied to every row', () => {
  const radar = buildRadar(candidateSnapshot());
  const accepted = radar.validation.odds.accepted;
  assert.deepEqual(
    radar.oddsTerms,
    oddsTerms({ age: accepted.includes('age'), growth: accepted.includes('growth'), log_tvl: accepted.includes('log_tvl'), category: accepted.includes('category'), chains: accepted.includes('chains'), parent: accepted.includes('parent') }),
  );
  const iss = radar.calibration.issuance as unknown as Record<string, number>;
  for (const term of ['log_tvl', 'category', 'chains', 'parent'] as const) {
    if (!accepted.includes(term)) assert.equal(iss[`${term}_coef`], 0, `${term} was rejected but its coefficient is live`);
  }
  assert.deepEqual(radar.board[0]!.odds_applied, accepted);
});

test('fitSizeCurve: a Huber fit resists one wild peer where the least-squares line bends', () => {
  const rows = many(24, (i) => {
    const x = 10 + i * 0.2;
    return { tvl_usd: Math.exp(x), mcap_usd: Math.exp(9 + 0.5 * x) };
  });
  rows[5] = { ...rows[5]!, mcap_usd: rows[5]!.mcap_usd * 1e5 };
  const ols = fitSizeCurve(rows, 'ols');
  const huber = fitSizeCurve(rows, 'huber');
  assert.ok(Math.abs(huber.slope - 0.5) < Math.abs(ols.slope - 0.5), `ols slope ${ols.slope}, huber ${huber.slope}`);
  assert.ok(Math.abs(huber.slope - 0.5) < 0.15, `huber slope ${huber.slope}`);
});

test('validateModel: the robust size fit is tested against least squares and kept only on a lower miss', () => {
  const v = candidateValidation();
  const robust = v.value_tests.find((t) => t.term === 'robust');
  assert.ok(robust, 'a robust fit is tested');
  assert.equal(robust!.metric, 'miss');
  assert.equal(robust!.status, robust!.candidate < robust!.baseline - 1e-9 ? 'kept' : 'rejected');
  assert.equal(v.size_method, robust!.status === 'kept' ? 'huber' : 'ols');
});

test('validateModel: a deterministic two-fold check sits beside leave-one-out and states the band it claims', () => {
  const a = validateModel(smallMarket());
  const b = validateModel(smallMarket());
  assert.equal(a.cross_validation.folds, 2);
  assert.equal(a.cross_validation.records, a.peers);
  assert.ok(a.cross_validation.miss_factor > 0, `fold miss ${a.cross_validation.miss_factor}`);
  assert.ok(a.cross_validation.coverage >= 0 && a.cross_validation.coverage <= 1);
  assert.equal(a.cross_validation.stated_coverage, 0.5);
  assert.equal(a.stated_coverage, 0.5);
  assert.deepEqual(a.cross_validation, b.cross_validation);
});

test('validateModel: another protocol growth is a placebo and is rejected', () => {
  const v = candidateValidation();
  assert.equal(v.placebo.metric, 'miss');
  assert.equal(v.placebo.status, 'rejected');
  assert.ok(v.placebo.candidate >= v.placebo.baseline - 1e-9, `placebo ${v.placebo.candidate} beat ${v.placebo.baseline}`);
});

test('validateModel: every priced peer carries its held-out prediction as plain data', () => {
  const v = candidateValidation();
  assert.equal(v.peer_predictions.length, v.peers);
  assert.equal(new Set(v.peer_predictions.map((p) => p.slug)).size, v.peers);
  for (const p of v.peer_predictions) {
    assert.ok(p.tvl_usd > 0 && p.mcap_usd > 0 && p.predicted_usd > 0, p.slug);
    assert.ok(p.miss >= 1, p.slug);
    const miss = Math.exp(Math.abs(Math.log(p.mcap_usd / p.predicted_usd)));
    assert.ok(Math.abs(miss - p.miss) < 0.05, `${p.slug}: ${miss} vs ${p.miss}`);
  }
  const logs = v.peer_predictions.map((p) => Math.log(p.miss)).sort((a, b) => a - b);
  const mid = logs.length >> 1;
  const medLog = logs.length % 2 === 1 ? logs[mid]! : (logs[mid - 1]! + logs[mid]!) / 2;
  assert.ok(Math.abs(medLog - Math.log(v.miss_factor)) < 0.001, `${medLog} vs ${Math.log(v.miss_factor)}`);
});

test('walk-forward: compatibility records are fitted earlier and tested later, beside leave-one-out and 2-fold', () => {
  const v = candidateValidation();
  const checks = [
    { records: v.peers, miss_factor: v.miss_factor, coverage: v.coverage, coverage_80: v.coverage_80,
      stated_coverage: v.stated_coverage, stated_coverage_80: v.stated_coverage_80 },
    v.cross_validation,
    v.walk_forward,
  ];
  for (const check of checks) {
    assert.ok(check.records > 10, `records ${check.records}`);
    assert.ok(check.miss_factor > 1 && check.miss_factor < 100, `miss ${check.miss_factor}`);
    assert.ok(check.coverage >= 0 && check.coverage <= 1);
    assert.ok(check.coverage_80 >= 0 && check.coverage_80 <= 1);
    assert.equal(check.stated_coverage, 0.5);
    assert.equal(check.stated_coverage_80, 0.8);
  }
  assert.match(v.walk_forward.method, /listed earlier/i);
  assert.ok(v.walk_forward.records < v.peers, 'the first walk-forward block trains, so it is not tested');
  assert.ok(v.walk_forward.miss_factor > 0);
  assert.equal(v.walk_forward.baseline_miss_factor,
    v.value_tests.find((t) => t.term === 'size')!.walk_forward_baseline,
    'the flat baseline must be scored on the same walk-forward blocks');
});

test('walk-forward odds carry the base-rate Brier from the same later records', () => {
  const v = candidateValidation();
  assert.ok(v.odds.walk_forward.baseline_brier > 0);
  assert.notEqual(v.odds.walk_forward.baseline_brier, v.odds.brier);
});

test('odds: only comparable listed records train the model, and every kept term improves Brier and AUC', () => {
  const v = candidateValidation();
  const snap = candidateSnapshot();
  const listed = snap.protocols.filter((p) => p.listed_at !== null).length;
  assert.equal(v.odds.records, listed);
  assert.ok(v.odds.token_share > 0 && v.odds.token_share < 1);
  assert.ok(v.odds.category_shrink > 0, 'the category shrink is chosen on held-out data');
  for (const t of v.odds.tests) {
    assert.equal(typeof t.brier_candidate, 'number', `${t.term} prints Brier`);
    assert.equal(typeof t.auc_candidate, 'number', `${t.term} prints AUC`);
    if (t.status === 'kept') {
      assert.ok(t.brier_candidate < t.brier_baseline, `${t.term} Brier did not improve`);
      assert.ok(t.auc_candidate > t.auc_baseline, `${t.term} AUC did not improve`);
    }
  }
  assert.ok(v.odds.walk_forward.records > 0);
  assert.ok(v.odds.walk_forward.auc > 0.5);
});

test('value rows carry a middle-half band and a wider P10-P90 band, both ordered around the value', () => {
  const snap = candidateSnapshot();
  const cal = calibrate(snap);
  const pre = snap.protocols.filter((p) => p.listed_at !== null && p.mcap_usd === null).slice(0, 20);
  assert.ok(pre.length > 0);
  for (const p of pre) {
    const v = impliedValue(p, snap.as_of, cal, MODEL, ALL_TERMS, ALL_ODDS);
    assert.ok(v.value_low_usd <= v.implied_value_usd, p.slug);
    assert.ok(v.value_high_usd >= v.implied_value_usd, p.slug);
    assert.ok(v.value_p10_usd <= v.value_low_usd, p.slug);
    assert.ok(v.value_p90_usd >= v.value_high_usd, p.slug);
  }
  assert.ok(cal.band_80.low < cal.band.low);
  assert.ok(cal.band_80.high > cal.band.high);
});