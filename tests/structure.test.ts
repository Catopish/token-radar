import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listedAt, many, protocol, snapshot } from './fixtures.ts';
import { calibrate, impliedValue, issuanceOdds, sizeCurveValue, validateModel, MODEL, ALL_ODDS } from '../lib/model.ts';
import type { ModelTerms } from '../lib/model.ts';

const SIZE_ONLY: ModelTerms = { size: true, category: false, growth: false, seasoning: false };

/** A synthetic market whose caps follow a power curve, with token-bearing protocols older than pre-token ones. */
function curveMarket() {
  const peers = many(120, (i) => {
    const tvl = 10_000_000 * (1 + (i % 12)) ** 1.4;
    const cap = Math.round(20_000 * tvl ** 0.55 * (i % 7 === 0 ? 0.75 : i % 5 === 0 ? 1.3 : 1));
    return protocol(`peer-${i}`, {
      tvl_usd: tvl,
      mcap_usd: cap,
      symbol: `P${i}`,
      change_7d: -2 + (i % 9),
      listed_at: listedAt(600 + (i % 40) * 10),
      category: ['Dexs', 'Lending', 'RWA'][i % 3] ?? null,
    });
  });
  const pre = many(120, (i) =>
    protocol(`pre-${i}`, {
      tvl_usd: 8_000_000 + i * 90_000,
      change_7d: -18 + (i % 13),
      listed_at: listedAt(10 + (i % 12) * 20),
      category: ['Dexs', 'Lending', 'RWA'][i % 3] ?? null,
    }),
  );
  return snapshot([...peers, ...pre], { watchlist: pre.slice(0, 3).map((p) => p.slug) });
}

test('size curve: a log-log fit is carried on the calibration and prices a larger TVL above a smaller one', () => {
  const cal = calibrate(curveMarket());
  assert.ok(cal.size_curve.slope > 0 && cal.size_curve.slope < 1, `slope ${cal.size_curve.slope}`);
  assert.ok(cal.size_curve.peers >= 100);
  assert.ok(sizeCurveValue(100_000_000, cal.size_curve) > sizeCurveValue(10_000_000, cal.size_curve));
});

test('held-out structure: the size curve beats a flat multiple and the age/growth odds beat the base rate', () => {
  const snap = curveMarket();
  const cal = calibrate(snap);
  const v = validateModel(snap);
  const size = v.value_tests.find((t) => t.term === 'size');
  assert.ok(size, 'a size test is printed');
  assert.equal(size!.status, 'kept');
  assert.ok(size!.candidate < size!.baseline, `${size!.candidate} !< ${size!.baseline}`);
  assert.ok(v.accepted_value.includes('size'));
  assert.ok(v.odds.records >= 200);
  assert.ok(v.odds.accepted.includes('age'));
  assert.ok(v.odds.final_logloss < v.odds.baseline_logloss);
  assert.ok(v.miss_factor < cal.global_multiple * 10);
});

test('issuance odds: an older protocol reads a higher prior, and the odds move the value without replacing TVL', () => {
  const snap = curveMarket();
  const cal = calibrate(snap);
  const young = protocol('young', { tvl_usd: 50_000_000, change_7d: 0, listed_at: listedAt(30) });
  const old = protocol('old', { tvl_usd: 50_000_000, change_7d: 0, listed_at: listedAt(900) });
  assert.ok(issuanceOdds(900, 0, cal, ALL_ODDS) > issuanceOdds(30, 0, cal, ALL_ODDS));
  const a = impliedValue(young, '2026-11-14', cal, MODEL, SIZE_ONLY, ALL_ODDS);
  const b = impliedValue(old, '2026-11-14', cal, MODEL, SIZE_ONLY, ALL_ODDS);
  assert.ok(a.issuance_odds > 0 && a.issuance_odds < 1);
  assert.equal(a.implied_value_usd, Math.max(1, Math.round(a.value_if_launched_usd * a.issuance_odds)));
  assert.ok(b.implied_value_usd > a.implied_value_usd, 'the older record has the higher prior at the same TVL');
  const bigger = impliedValue(protocol('bigger', { ...young, slug: 'bigger', tvl_usd: 100_000_000 }), '2026-11-14', cal, MODEL, SIZE_ONLY, ALL_ODDS);
  assert.ok(bigger.implied_value_usd > a.implied_value_usd, 'TVL still moves the value');
  assert.ok(bigger.implied_value_usd < a.implied_value_usd * 2, 'the size curve is sublinear, not a flat multiple');
});