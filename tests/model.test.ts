import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listedAt, many, protocol, snapshot } from './fixtures.ts';
import { ageDays, buildBoard, buildRadar, calibrate, growthMultiplier, impliedValue, isRankable, seasoningMultiplier, tokenStatus } from '../lib/model.ts';

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const cut4 = (n: number) => Math.abs(n * 1e4 - Math.round(n * 1e4)) < 1e-6;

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

test('calibrate: a category with three or more token-bearing peers reads its own median multiple, others the global one', () => {
  const snap = snapshot([
    protocol('dex-1', { category: 'Dexs', tvl_usd: 100, mcap_usd: 40, symbol: 'D1' }),
    protocol('dex-2', { category: 'Dexs', tvl_usd: 100, mcap_usd: 30, symbol: 'D2' }),
    protocol('dex-3', { category: 'Dexs', tvl_usd: 100, mcap_usd: 500, symbol: 'D3' }),
    protocol('lend-1', { category: 'Lending', tvl_usd: 100, mcap_usd: 10, symbol: 'L1' }),
    protocol('dex-new', { category: 'Dexs' }),
    protocol('curator-new', { category: 'Risk Curators' }),
  ]);
  const cal = calibrate(snap);
  near(cal.categoryOf('Dexs').median, 0.4);
  near(cal.multipleFor('Dexs'), 0.375);
  near(cal.global_multiple, 0.35);
  near(cal.multipleFor('Lending'), cal.global_multiple);
  near(cal.multipleFor('Risk Curators'), cal.global_multiple);
  near(cal.multipleFor(null), cal.global_multiple);
  assert.equal(cal.peer_count, 4);
});

test('calibrate: bridges, staking wrappers and exchanges are no peers; a category median is held to five times the global one either way, and with three peers it sits halfway to it', () => {
  const snap = snapshot([
    protocol('bridge-1', { category: 'Bridge', tvl_usd: 100, mcap_usd: 1, symbol: 'B1' }),
    protocol('lst-1', { category: 'Liquid Staking', tvl_usd: 100, mcap_usd: 1, symbol: 'L1' }),
    protocol('cex-1', { category: 'CEX', tvl_usd: 100, mcap_usd: 1, symbol: 'C1' }),
    ...many(5, (i) => protocol(`lend-${i}`, { category: 'Lending', tvl_usd: 100, mcap_usd: 20, symbol: 'P' })),
    ...many(3, (i) => protocol(`wild-${i}`, { category: 'Wild', tvl_usd: 100, mcap_usd: 5000, symbol: 'W' })),
    ...many(3, (i) => protocol(`cheap-${i}`, { category: 'Cheap', tvl_usd: 1_000_000, mcap_usd: 100, symbol: 'C' })),
  ]);
  const cal = calibrate(snap);
  assert.equal(cal.peer_count, 11);
  near(cal.global_multiple, 0.2);
  near(cal.multipleFor('Lending'), 0.2);
  near(cal.categoryOf('Wild').median, 50);
  near(cal.multipleFor('Wild'), 0.6);
  near(cal.categoryOf('Cheap').median, 0.0001);
  near(cal.multipleFor('Cheap'), 0.12);
});

test('calibrate: a protocol with no TVL or no market cap is no peer, and with no peers the multiple is a stated fallback', () => {
  const zero = calibrate(snapshot([protocol('a', { tvl_usd: 0, mcap_usd: 10, symbol: 'A' }), protocol('b')]));
  assert.equal(zero.peer_count, 0);
  assert.equal(zero.global_multiple, zero.fallback_multiple);
  assert.equal(zero.multipleFor('Dexs'), zero.fallback_multiple);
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

test('seasoningMultiplier: an unknown age reads as the typical pre-token age', () => {
  const cal = calibrate(snapshot([protocol('a', { listed_at: listedAt(100) }), protocol('b', { listed_at: listedAt(200) })]));
  assert.equal(cal.typical_age_days, 150);
  near(seasoningMultiplier(null, cal), 0.7055);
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

test('impliedValue: the numbers on the row recompute the value exactly, each multiplier cut to four decimals', () => {
  const cal = calibrate(snapshot([protocol('a', { change_7d: -8 })]));
  const row = protocol('x', { tvl_usd: 123_456_789, change_7d: 3.4567, listed_at: listedAt(500), category: 'Dexs' });
  const v = impliedValue(row, '2026-11-14', cal);
  for (const key of ['peer_multiple', 'growth_multiplier', 'seasoning'] as const) assert.ok(cut4(v[key]), `${key} ${v[key]}`);
  assert.equal(v.token_value_usd, Math.round(Math.round(row.tvl_usd * v.peer_multiple) * v.growth_multiplier));
  assert.equal(v.implied_value_usd, Math.round(v.token_value_usd * v.seasoning));
  near(v.growth_pct, 11.4567);
  const dust = impliedValue(protocol('dust', { tvl_usd: 1, listed_at: listedAt(500) }), '2026-11-14', cal);
  assert.equal(dust.implied_value_usd, 1);
});

test('buildBoard: covers every watchlist slug, even one outside the rankable rule, and adds the rankable rest', () => {
  const snap = snapshot(
    [
      protocol('on-list', { tvl_usd: 90_000_000 }),
      protocol('off-list-small', { category: 'Dexs', tvl_usd: 10_000_000 }),
      protocol('on-list-bridge', { category: 'Bridge', tvl_usd: 70_000_000 }),
      protocol('has-token', { symbol: 'T', tvl_usd: 999_000_000 }),
      protocol('versioned', { name: 'Thing V2', tvl_usd: 999_000_000 }),
    ],
    { watchlist: ['on-list', 'on-list-bridge'] },
  );
  const board = buildBoard(snap);
  assert.deepEqual(board.map((r) => r.slug).sort(), ['off-list-small', 'on-list', 'on-list-bridge']);
  assert.ok(board.every((r) => r.token_status === 'pre-token'));
  assert.deepEqual(board.filter((r) => r.on_watchlist).map((r) => r.slug).sort(), ['on-list', 'on-list-bridge']);
});

test('buildRadar: the live set holds the protocols whose token trades and the set-aside set says why each was left out', () => {
  const snap = snapshot([
    protocol('live-small', { symbol: 'S', mcap_usd: 10, tvl_usd: 5 }),
    protocol('live-big', { symbol: 'B', mcap_usd: 500, tvl_usd: 5 }),
    protocol('live-nomcap', { symbol: 'N', mcap_usd: null, tvl_usd: 5 }),
    protocol('versioned', { name: 'Thing V2' }),
    protocol('lst', { category: 'Liquid Staking' }),
    protocol('exchange', { category: 'CEX' }),
    protocol('kraken', { name: 'Kraken Thing' }),
    protocol('plain'),
  ]);
  const { live, setAside } = buildRadar(snap);
  assert.deepEqual(
    live.map((r) => r.slug),
    ['live-big', 'live-small', 'live-nomcap'],
  );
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

test('buildBoard: ranks run 1..N by implied value and ties break by slug', () => {
  const snap = snapshot([
    protocol('small', { tvl_usd: 10_000_000, listed_at: listedAt(100) }),
    protocol('big', { tvl_usd: 800_000_000, listed_at: listedAt(100) }),
    protocol('bbb-tie', { tvl_usd: 40_000_000, listed_at: listedAt(100) }),
    protocol('aaa-tie', { tvl_usd: 40_000_000, listed_at: listedAt(100) }),
    protocol('live', { symbol: 'T', tvl_usd: 900_000_000 }),
  ]);
  const board = buildBoard(snap);
  assert.deepEqual(
    board.map((r) => r.slug),
    ['big', 'aaa-tie', 'bbb-tie', 'small'],
  );
  assert.deepEqual(
    board.map((r) => r.rank),
    [1, 2, 3, 4],
  );
  for (let i = 1; i < board.length; i++) assert.ok(board[i]!.implied_value_usd <= board[i - 1]!.implied_value_usd);
  // Two records with the same evidence share one value: ranks 2 and 3 go to them by slug, with no forced difference.
  assert.equal(board[1]!.implied_value_usd, board[2]!.implied_value_usd);
  assert.ok(board.every((r) => Number.isSafeInteger(r.implied_value_usd) && r.implied_value_usd > 0 && r.implied_value_usd <= 1e14));
});

test('buildBoard: every row carries the snapshot fields, the model inputs and a farm plan of 3 to 12 steps of 20 to 600 characters', () => {
  const snap = snapshot([protocol('a', { chains: ['Solana', 'Eclipse'], category: 'Dexs', listed_at: listedAt(300) })], { watchlist: ['a'] });
  const [row] = buildBoard(snap);
  assert.ok(row);
  assert.equal(row.name, 'a');
  assert.deepEqual(row.chains, ['Solana', 'Eclipse']);
  assert.equal(row.category, 'Dexs');
  assert.equal(row.age_days, 300);
  assert.deepEqual(row.tvl_twins, []);
  assert.ok(row.farm_steps.length >= 3 && row.farm_steps.length <= 12, `${row.farm_steps.length} steps`);
  for (const step of row.farm_steps) {
    assert.ok(step.trim().length >= 20 && step.length <= 600, `${step.length}: ${step}`);
    assert.match(step, /Cost: .+\. Time: .+\.$/);
  }
  const m = row.model;
  assert.equal(m.token_value_usd, Math.round(Math.round(row.tvl_usd * m.peer_multiple) * m.growth_multiplier));
  assert.equal(row.implied_value_usd, Math.max(1, Math.round(m.token_value_usd * m.seasoning)));
  near(m.seasoning, 0.911);
});

test('buildBoard: two pre-token records whose TVL matches to a tenth of a per cent are flagged as TVL twins, and a token-bearing record never is', () => {
  const snap = snapshot([
    protocol('twin-a', { tvl_usd: 100_000_000, listed_at: listedAt(400) }),
    protocol('twin-b', { tvl_usd: 100_080_000, listed_at: listedAt(400) }),
    protocol('apart', { tvl_usd: 100_200_000, listed_at: listedAt(400) }),
    protocol('live-twin', { tvl_usd: 100_060_000, symbol: 'T' }),
  ]);
  const board = buildBoard(snap);
  assert.deepEqual(
    Object.fromEntries(board.map((r) => [r.slug, r.tvl_twins])),
    { 'twin-a': ['twin-b'], apart: [], 'twin-b': ['twin-a'] },
  );
});

test('buildBoard: every farm step is finished text: no NaN and no undefined reaches a row', () => {
  const snap = snapshot([
    ...many(30, (i) => protocol(`a-${i}`, { tvl_usd: 60_000_000 + i * 900_000, listed_at: listedAt(20 + i * 40) })),
    protocol('no-date', { listed_at: null, tvl_usd: 9_000_000 }),
  ]);
  for (const row of buildBoard(snap)) {
    for (const step of row.farm_steps) assert.doesNotMatch(step, /NaN|undefined/, `${row.slug}: ${step}`);
  }
});

test('buildBoard: the same protocols in another order give the same board', () => {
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
  const forward = buildBoard(snapshot(rows, { watchlist: ['p-1', 'p-2'] }));
  const backward = buildBoard(snapshot([...rows].reverse(), { watchlist: ['p-2', 'p-1'] }));
  assert.equal(JSON.stringify(forward), JSON.stringify(backward));
});

test('buildBoard: every number on the row is round or cut to four decimals, so the page and the file agree', () => {
  const rows = many(30, (i) =>
    protocol(`q-${i}`, {
      tvl_usd: 5_000_000 + i * 3_333_333,
      change_7d: (i * 7.31) % 40 - 12,
      listed_at: listedAt(i * 23),
      category: ['Dexs', 'Lending', 'RWA'][i % 3] ?? null,
      symbol: i % 4 === 0 ? 'T' : null,
      mcap_usd: i % 4 === 0 ? 1_000_000 + i * 999_999 : null,
    }),
  );
  for (const row of buildBoard(snapshot(rows))) {
    assert.equal(JSON.parse(JSON.stringify(row)).implied_value_usd, row.implied_value_usd);
    for (const key of ['peer_multiple', 'peer_median', 'growth_multiplier', 'seasoning'] as const) {
      assert.ok(cut4(row.model[key]), `${row.slug} ${key} ${row.model[key]}`);
    }
  }
});

test('calibrate: a record reporting no market cap is not a peer, and its row shows none', () => {
  const snap = snapshot([
    ...many(5, (i) => protocol(`p-${i}`, { category: 'Dexs', tvl_usd: 100, mcap_usd: 20 + i, symbol: `P${i}` })),
    protocol('zero', { category: 'Dexs', tvl_usd: 100, mcap_usd: 0, symbol: 'Z' }),
    protocol('negative', { category: 'Dexs', tvl_usd: 100, mcap_usd: -1, symbol: 'N' }),
  ]);
  const cal = calibrate(snap);
  // A 0x and a -0.01x multiple would be in the peer set if the records were taken at face value.
  assert.equal(cal.categoryOf('Dexs').peers, 5);
  assert.ok(cal.categoryOf('Dexs').low > 0, `a missing cap reached the band: ${cal.categoryOf('Dexs').low}`);
  const radar = buildRadar(snap);
  const zero = radar.live.find((r) => r.slug === 'zero')!;
  const negative = radar.live.find((r) => r.slug === 'negative')!;
  assert.equal(zero.mcap_usd, null);
  assert.equal(negative.mcap_usd, null);
  assert.equal(radar.live.find((r) => r.slug === 'p-0')!.mcap_usd, 20);
});

test("calibrate: every peer group carries the middle half of its multiples, and a thin category reads the market's", () => {
  const ratios = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
  const snap = snapshot([
    ...ratios.map((r, i) => protocol(`d-${i}`, { category: 'Dexs', tvl_usd: 100, mcap_usd: 100 * r, symbol: `D${i}` })),
    protocol('lend', { category: 'Lending', tvl_usd: 100, mcap_usd: 10, symbol: 'L1' }),
    protocol('new', { category: 'Lending' }),
  ]);
  const cal = calibrate(snap);
  const dexs = cal.categoryOf('Dexs');
  near(dexs.low, 0.25);
  near(dexs.high, 0.65);
  assert.ok(dexs.low <= dexs.multiple && dexs.multiple <= dexs.high);
  assert.ok(cut4(dexs.low) && cut4(dexs.high));
  // One peer is too few to read alone: Lending is read at the market's row, band and all.
  assert.equal(cal.categoryOf('Lending'), cal.categoryOf(null));
  const market = cal.categoryOf(null);
  near(market.low, 0.15);
  near(market.high, 0.65);
  assert.ok(cut4(market.low) && cut4(market.high));
});

test('calibrate: the band is the peers\' own spread, even where the market pulls the multiple out of it', () => {
  const snap = snapshot([
    protocol('t-1', { category: 'Thin', tvl_usd: 100, mcap_usd: 10, symbol: 'T1' }),
    protocol('t-2', { category: 'Thin', tvl_usd: 100, mcap_usd: 11, symbol: 'T2' }),
    protocol('t-3', { category: 'Thin', tvl_usd: 100, mcap_usd: 12, symbol: 'T3' }),
    ...many(12, (i) => protocol(`b-${i}`, { category: 'Dexs', tvl_usd: 1_000, mcap_usd: 400 + i, symbol: `B${i}` })),
  ]);
  const cal = calibrate(snap);
  const thin = cal.categoryOf('Thin');
  // The three peers trade at 0.10x, 0.11x and 0.12x, so that is the band: it is not widened to hold the reading.
  near(thin.low, 0.1);
  near(thin.high, 0.12);
  assert.ok(thin.multiple > thin.high, `${thin.multiple} should sit above ${thin.high}`);
});

test('impliedValue: a row carries the value at both ends of its peer band, through the same chain, in whole dollars', () => {
  const snap = snapshot([
    ...many(6, (i) => protocol(`peer-${i}`, { category: 'Dexs', tvl_usd: 100_000_000, mcap_usd: 10_000_000 + i * 20_000_000, symbol: `P${i}` })),
    protocol('new', { category: 'Dexs', tvl_usd: 44_000_000, change_7d: 9, listed_at: listedAt(120) }),
  ]);
  const cal = calibrate(snap);
  const p = snap.protocols[6]!;
  const v = impliedValue(p, snap.as_of, cal);
  const cat = cal.categoryOf('Dexs');
  const half = (n: number) => Math.floor(n + 0.5);
  const at = (multiple: number) => half(half(half(p.tvl_usd * multiple) * v.growth_multiplier) * v.seasoning);
  assert.equal(v.peer_low, cat.low);
  assert.equal(v.peer_high, cat.high);
  assert.equal(v.value_low_usd, at(cat.low));
  assert.equal(v.value_high_usd, at(cat.high));
  assert.ok(v.value_low_usd <= v.value_high_usd);
  for (const n of [v.value_low_usd, v.value_high_usd]) assert.ok(Number.isSafeInteger(n) && n >= 0 && n <= 1e14);
});

test('buildBoard: every row carries its band, and with no peers to range against the two ends meet', () => {
  const banded = buildBoard(
    snapshot([
      ...many(6, (i) => protocol(`peer-${i}`, { category: 'Dexs', tvl_usd: 100_000_000, mcap_usd: 10_000_000 + i * 20_000_000, symbol: `P${i}` })),
      ...many(30, (i) => protocol(`q-${i}`, { category: 'Dexs', tvl_usd: 5_000_000 + i * 1_000_000 })),
    ]),
  );
  for (const row of banded) {
    assert.ok(row.value_low_usd >= 0 && row.value_low_usd <= row.value_high_usd, `${row.slug} ${row.value_low_usd} ${row.value_high_usd}`);
    assert.ok(row.value_high_usd <= 1e14);
    assert.ok(cut4(row.model.peer_low) && cut4(row.model.peer_high));
  }
  const lonely = buildBoard(snapshot(many(30, (i) => protocol(`s-${i}`, { tvl_usd: 60_000_000 + i * 1_000_000 }))));
  for (const row of lonely) {
    assert.equal(row.model.peer_count, 0);
    assert.equal(row.value_low_usd, row.implied_value_usd);
    assert.equal(row.value_high_usd, row.implied_value_usd);
  }
});
