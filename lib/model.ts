// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board ranks every protocol the watchlist's own rule keeps at any size (the watchlist is its floor,
// never its ceiling). A protocol is pre-token when its record carries no token: no market cap, no
// CoinGecko id, no symbol. The snapshot's token-bearing protocols are kept apart as the market's own
// values and never mixed into the ranked board.
//
// What a token would be worth if a protocol's record stayed as it is, read from the snapshot alone:
//
//   peers       the snapshot's token-bearing protocols that are no bridge, staking wrapper or exchange
//               and report both a market cap and a TVL
//   multiple    the median market cap / TVL of the peers in the protocol's category when it has three
//               or more, else the median of every peer, held within PEER_BOUND times the global one
//   tokenValue  round(round(TVL x multiple) x growthMultiplier), rounded half up
//   growth      change_7d minus the market's median change_7d, clamped to GROWTH_FLOOR..GROWTH_CAP
//   growthMult  1 + (growth / 100) x GROWTH_WEIGHT
//   seasoning   SEASONING_FLOOR + (1 - SEASONING_FLOOR) x min(age, SEASONING_DAYS) / SEASONING_DAYS
//   implied     max(1, round(tokenValue x seasoning)), rounded half up
//
// Every multiplier is cut to four decimals before the next line uses it, so the figures printed on a
// row recompute its value to the dollar. The constants are the model's settings, stated on the page;
// the peers, the market baseline and the ages are the snapshot's own. No protocol name is ever
// special-cased: the same function scores every row.

import type { Snapshot, SnapshotProtocol } from './snapshot.ts';
import { farmEconomics, farmSteps } from './farm.ts';
import type { FarmEconomics } from './farm.ts';

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  min_peers: number;
  peer_bound: number;
  category_shrink: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  seasoning_floor: number;
  seasoning_days: number;
  odds_folds: number;
  odds_floor: number;
  odds_cap: number;
}

export const MODEL: ModelConstants = {
  min_peers: 3,
  peer_bound: 5,
  category_shrink: 3,
  growth_weight: 0.5,
  growth_floor: -50,
  growth_cap: 100,
  seasoning_floor: 0.5,
  seasoning_days: 365,
  odds_folds: 5,
  odds_floor: 0.01,
  odds_cap: 0.99,
};

/** Which value terms the held-out test may keep. The size curve is the structure; the rest adjust it. */
export type ModelTerm = 'size' | 'category' | 'growth' | 'seasoning';

/** The terms a value is allowed to use. The held-out test decides these; no term is on by default in a build. */
export interface ModelTerms {
  size: boolean;
  category: boolean;
  growth: boolean;
  seasoning: boolean;
}

export const ALL_TERMS: ModelTerms = { size: true, category: true, growth: true, seasoning: true };
export const NO_TERMS: ModelTerms = { size: false, category: false, growth: false, seasoning: false };

/** The terms of the separate token-issuance odds. Age and growth are tested together and then one by one. */
export type OddsTerm = 'age' | 'growth';
export interface OddsTerms {
  age: boolean;
  growth: boolean;
}
export const ALL_ODDS: OddsTerms = { age: true, growth: true };
export const NO_ODDS: OddsTerms = { age: false, growth: false };

/** One term's held-out test: its error with and without the term, and whether the term earned its place. */
export interface TermTest {
  term: string;
  metric: 'miss' | 'logloss';
  population: string;
  peers: number;
  baseline: number;
  candidate: number;
  status: 'kept' | 'rejected';
}

/** The issuance odds' own held-out record: a probability model, scored by log loss, not by the value miss. */
export interface OddsValidation {
  method: string;
  records: number;
  folds: number;
  baseline_logloss: number;
  final_logloss: number;
  brier: number;
  auc: number | null;
  rate: number;
  tests: TermTest[];
  accepted: OddsTerm[];
}

/** The whole held-out record: what was read, what was kept, and how wrong the model still is. */
export interface ModelValidation {
  method: string;
  peers: number;
  value_tests: TermTest[];
  accepted_value: ModelTerm[];
  miss_factor: number;
  coverage: number;
  odds: OddsValidation;
}

/** The model's version label: the dashboard names it and board.json carries it. */
export const MODEL_VERSION = 'peer-radar-2';

/** Rank uncertainty: resample priced peers with replacement and refit the size curve. */
export const RANK_BOOTSTRAP = { refits: 200, seed: 0x6d2b79f5, lower: 0.05, upper: 0.95 } as const;

/** The multiple used when the snapshot holds no peer at all. */
export const FALLBACK_MULTIPLE = 0.2;

/** How wide a listing cohort is in the table the page shows as the record. */
export const COHORT_DAYS = 270;

/** The first cohort: listings younger than this many days, before the 270-day cohorts begin. */
export const COHORT_YOUNG_DAYS = 90;

/**
 * Two pre-token records whose TVL lies this close together, as a share of the larger, are flagged as twins:
 * the file's small records cluster on round figures, so a match is remarkable only at a tenth of a per cent.
 */
export const TWIN_GAP = 0.001;

/** The market cap a record reports, or null when it reports none: zero and below are a gap in the data,
 *  not a valuation, and treating them as one lets a missing figure drag every median toward zero. */
const reportedMcap = (p: SnapshotProtocol): number | null => (p.mcap_usd !== null && p.mcap_usd > 0 ? p.mcap_usd : null);

/** Whether a protocol's record carries no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Live: the record carries a token. Pre-token: it carries none, which is not proof it has none. */
export type TokenStatus = 'pre-token' | 'live';

/** The record's token status. */
export function tokenStatus(p: SnapshotProtocol): TokenStatus {
  return isPreToken(p) ? 'pre-token' : 'live';
}

/** The watchlist's rule: the categories whose token is another protocol's. */
const DERIVED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);

/** The watchlist's rule: the exchanges whose name at the head of a record marks an exchange product. */
const EXCHANGE_PREFIX = /^(?:Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/** The watchlist's rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(?:V\d+(?:\.\d+)?|v\d+(?:\.\d+)?|\d+\.\d+)$/;

/** The watchlist's rule: a wrapped or staked product says so in its name. */
const WRAPPED_WORD = /\b(?:wrapped|staked|staking)\b/i;

/** Why a pre-token record is not one the board ranks. */
export type SetAsideReason = 'exchange' | 'derived' | 'versioned' | 'wrapped';

/** Why a pre-token record is set aside, or null when the board may rank it. */
export function setAsideReason(p: SnapshotProtocol): SetAsideReason | null {
  if (!isPreToken(p)) return null;
  if (p.category === 'CEX' || EXCHANGE_PREFIX.test(p.name)) return 'exchange';
  if (p.category !== null && DERIVED_CATEGORIES.has(p.category)) return 'derived';
  if (VERSIONED.test(p.name)) return 'versioned';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped';
  return null;
}

/** Whether the board may rank a protocol: pre-token, and the watchlist's rule keeps it at any size. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && setAsideReason(p) === null;
}

/** Whether a record is one a token could be issued for: no exchange, bridge, wrapper or versioned pool. */
function inUniverse(p: SnapshotProtocol): boolean {
  if (p.category === 'CEX' || EXCHANGE_PREFIX.test(p.name)) return false;
  if (p.category !== null && DERIVED_CATEGORIES.has(p.category)) return false;
  return !VERSIONED.test(p.name) && !WRAPPED_WORD.test(p.name);
}

const DAY_MS = 86_400_000;

/** A whole day count from the snapshot's date back to `listedAt`, clamped at zero; null without a readable listing. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Rounded half up, spelled out: `Math.round` ties upward for positives, and the model says which way a
 *  tie goes rather than leaving it to whichever language reads the row afterwards. */
const roundHalfUp = (n: number): number => Math.floor(n + 0.5);

/** A number cut to four decimals: the most any figure on a row carries. */
const round4 = (n: number): number => roundHalfUp(n * 1e4) / 1e4;

/** The median of a non-empty list. */
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** The middle half of a non-empty list: its lower and upper quartile, each the median of one half. */
function quartiles(values: number[]): { low: number; high: number } {
  if (values.length < 2) return { low: values[0]!, high: values[0]! };
  const s = [...values].sort((a, b) => a - b);
  const half = s.length >> 1;
  return { low: median(s.slice(0, half)), high: median(s.slice(s.length - half)) };
}

const mean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;

function std(values: number[], center: number): number {
  if (values.length < 2) return 1;
  return Math.sqrt(values.reduce((a, v) => a + (v - center) ** 2, 0) / values.length) || 1;
}

/** Solve a small dense linear system by Gaussian elimination with partial pivoting. */
function solveLinear(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[pivot]![c]!)) pivot = r;
    if (Math.abs(m[pivot]![c]!) < 1e-12) return null;
    [m[c], m[pivot]] = [m[pivot]!, m[c]!];
    for (let r = c + 1; r < n; r++) {
      const f = m[r]![c]! / m[c]![c]!;
      for (let k = c; k <= n; k++) m[r]![k]! -= f * m[c]![k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) x[r] = (m[r]![n]! - m[r]!.slice(r + 1, n).reduce((acc, v, i) => acc + v * x[r + 1 + i]!, 0)) / m[r]![r]!;
  return x;
}

/** Fit log(cap) = intercept + slope x log(TVL) on the priced peers, or a stated neutral curve without two. */
export function fitSizeCurve(peers: Array<{ tvl_usd: number; mcap_usd: number }>): SizeCurve {
  const rows = peers.filter((p) => p.tvl_usd > 0 && p.mcap_usd > 0);
  if (rows.length < 2) return { intercept: Math.log(FALLBACK_MULTIPLE), slope: 1, peers: rows.length };
  const xs = rows.map((p) => Math.log(p.tvl_usd));
  const ys = rows.map((p) => Math.log(p.mcap_usd));
  const xm = mean(xs);
  const ym = mean(ys);
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < rows.length; i++) {
    sxx += (xs[i]! - xm) ** 2;
    sxy += (xs[i]! - xm) * (ys[i]! - ym);
  }
  // A degenerate TVL column gets the flat multiple: the slope adds nothing to read.
  if (sxx < 1e-12) return { intercept: Math.log(FALLBACK_MULTIPLE), slope: 1, peers: rows.length };
  const slope = sxy / sxx;
  return { intercept: ym - slope * xm, slope, peers: rows.length };
}

/** The curve's market cap at a TVL. */
export function sizeCurveValue(tvl: number, curve: SizeCurve): number {
  return Math.exp(curve.intercept + curve.slope * Math.log(tvl));
}

/** The growth the model reads, in per cent against the market's own week, clamped to the model's band. */
function growthPctFrom(change7d: number | null, marketChange7d: number, model: ModelConstants): number {
  const raw = (change7d ?? marketChange7d) - marketChange7d;
  return round4(Math.min(model.growth_cap, Math.max(model.growth_floor, raw)));
}

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

/** One training record of the issuance model: what its profile was, and whether it carried a token. */
export interface IssuanceSample {
  age: number;
  growth: number;
  live: 0 | 1;
}

/**
 * Fit the logistic issuance model by Newton-Raphson on standardized features. Age is log1p(days); a
 * record without a listing reads the peer median age, and without a change reads the market's week.
 * Terms choose which columns are fitted, so an age-only model has its own coefficient and intercept.
 */
export function fitIssuance(samples: IssuanceSample[], terms: OddsTerms = ALL_ODDS): IssuanceModel {
  if (samples.length === 0) {
    return { intercept: 0, age_coef: 0, growth_coef: 0, age_mean: 0, age_sd: 1, growth_mean: 0, growth_sd: 1, records: 0, rate: 0 };
  }
  const ages = samples.map((s) => Math.log1p(Math.max(0, s.age)));
  const growths = samples.map((s) => s.growth);
  const ageMean = mean(ages);
  const growthMean = mean(growths);
  const ageSd = std(ages, ageMean);
  const growthSd = std(growths, growthMean);
  const rate = samples.filter((s) => s.live === 1).length / samples.length;
  const columns: Array<'age' | 'growth'> = [];
  if (terms.age) columns.push('age');
  if (terms.growth) columns.push('growth');
  let w = [Math.log(Math.max(1e-6, rate) / Math.max(1e-6, 1 - rate)), ...columns.map(() => 0)];
  if (rate > 0 && rate < 1) {
    const features = (i: number): number[] => [
      1,
      ...columns.map((c) => c === 'age' ? (ages[i]! - ageMean) / ageSd : (growths[i]! - growthMean) / growthSd),
    ];
    for (let iteration = 0; iteration < 30; iteration++) {
      const grad = new Array<number>(w.length).fill(0);
      const hess = w.map(() => new Array<number>(w.length).fill(0));
      for (let i = 0; i < samples.length; i++) {
        const x = features(i);
        const p = sigmoid(w.reduce((acc, wi, k) => acc + wi * x[k]!, 0));
        const q = Math.max(1e-9, p * (1 - p));
        for (let r = 0; r < w.length; r++) {
          grad[r]! += (p - samples[i]!.live) * x[r]!;
          for (let c = 0; c < w.length; c++) hess[r]![c]! += q * x[r]! * x[c]!;
        }
      }
      for (let r = 0; r < w.length; r++) hess[r]![r]! += 1e-6;
      const step = solveLinear(hess, grad);
      if (step === null) break;
      w = w.map((v, i) => v - step[i]!);
      if (step.reduce((a, v) => a + Math.abs(v), 0) < 1e-8) break;
    }
  }
  const coefficient = (term: 'age' | 'growth'): number => {
    const at = columns.indexOf(term);
    return at < 0 ? 0 : round4(w[at + 1]!);
  };
  return {
    intercept: round4(w[0]!),
    age_coef: coefficient('age'),
    growth_coef: coefficient('growth'),
    age_mean: round4(ageMean),
    age_sd: round4(ageSd),
    growth_mean: round4(growthMean),
    growth_sd: round4(growthSd),
    records: samples.length,
    rate: round4(rate),
  };
}

/** The prior from an already-fitted model, with the terms switched on or off. */
export function oddsProbability(m: IssuanceModel, age: number | null, growth: number, terms: OddsTerms): number {
  const ageZ = (Math.log1p(Math.max(0, age ?? m.age_mean)) - m.age_mean) / (m.age_sd || 1);
  const growthZ = (growth - m.growth_mean) / (m.growth_sd || 1);
  const z = m.intercept + (terms.age ? m.age_coef * ageZ : 0) + (terms.growth ? m.growth_coef * growthZ : 0);
  return sigmoid(z);
}

/** The issuance prior for one profile. Terms switch the model's age and growth coefficients on or off. */
function oddsFrom(m: IssuanceModel, age: number | null, change7d: number | null, marketChange7d: number, typicalAge: number | null, terms: OddsTerms, model: ModelConstants): number {
  const days = age ?? typicalAge ?? m.age_mean;
  const growth = growthPctFrom(change7d, marketChange7d, model);
  const p = oddsProbability(m, days, growth, terms);
  return round4(Math.min(model.odds_cap, Math.max(model.odds_floor, p)));
}

export function issuanceOdds(age: number | null, change7d: number | null, cal: Calibration, terms: OddsTerms = ALL_ODDS, model: ModelConstants = MODEL): number {
  return oddsFrom(cal.issuance, age, change7d, cal.market_change_7d, cal.typical_age_days, terms, model);
}

/** One category's peer group: the raw median it trades at, and its shrunk adjustment on top of the size curve. */
export interface CategoryMultiple {
  category: string | null;
  peers: number;
  median: number;
  /** The raw median weighed toward the market, for the page's reference table. */
  multiple: number;
  /** exp(shrunk median log residual after the size curve): the factor a category earns, 1 when unread. */
  factor: number;
  low: number;
  high: number;
}

/** A log-log size curve: market cap = exp(intercept) x TVL ^ slope, fitted on the priced peers. */
export interface SizeCurve {
  intercept: number;
  slope: number;
  peers: number;
}

/** The logistic issuance model on standardized age and growth: P(a record of this profile carries a token). */
export interface IssuanceModel {
  intercept: number;
  age_coef: number;
  growth_coef: number;
  age_mean: number;
  age_sd: number;
  growth_mean: number;
  growth_sd: number;
  records: number;
  rate: number;
}

/** One peer as the held-out band needs it, without carrying the whole snapshot in data.js. */
export interface PeerSample {
  tvl_usd: number;
  mcap_usd: number;
  category: string | null;
  change_7d: number | null;
  age_days: number | null;
}

/** One row of the cohort table: the protocols listed `from` to `to` days ago, and how many record no token. */
export interface Cohort {
  from_age_days: number;
  to_age_days: number | null;
  total: number;
  pre_token: number;
  share: number | null;
}

/** Everything the model reads off the snapshot once, before any row is scored. */
export interface Calibration {
  model_version: string;
  fallback_multiple: number;
  peer_count: number;
  /** The flat market multiple, kept as the baseline every structure has to beat. */
  global_multiple: number;
  global_low: number;
  global_high: number;
  categories: CategoryMultiple[];
  /** The fitted log(cap) = intercept + slope x log(TVL) curve. */
  size_curve: SizeCurve;
  /** The middle half of the log residuals around the final value chain. */
  band: { low: number; high: number };
  /** The probability model every row's value-if-launched is weighed by. */
  issuance: IssuanceModel;
  market_change_7d: number;
  market_count: number;
  typical_age_days: number | null;
  cohorts: Cohort[];
  cohort_days: number;
  /** The peers, kept for held-out residual bands; stripped from data.js. */
  peer_sample: PeerSample[];
  /** The peers and multiple a category is read at; the global ones when the category has too few peers. */
  categoryOf(category: string | null): CategoryMultiple;
  /** The multiple a category is read at. */
  multipleFor(category: string | null): number;
}

/** The model's inputs for one row: every figure the page shows beside the value it recomputes. */
export interface ModelInputs {
  /** The size curve's market cap / TVL at this row's TVL. */
  peer_multiple: number;
  /** The raw median market multiple, for comparison. */
  peer_median: number;
  peer_count: number;
  /** The category's adjustment factor: 1 when the category term is off or unread. */
  category_factor: number;
  growth_pct: number;
  growth_multiplier: number;
  market_change_7d: number;
  seasoning: number;
  age_days: number | null;
  /** The logistic prior that a record of this age and growth carries a token. */
  issuance_odds: number;
  /** The value if launched, before the issuance odds. */
  value_if_launched_usd: number;
}

/** A protocol whose market cap and TVL can price a peer: no bridge, wrapper or exchange, and a real cap. */
export function isPeer(p: SnapshotProtocol): boolean {
  const mcap = reportedMcap(p);
  if (isPreToken(p) || !inUniverse(p) || mcap === null || !(p.tvl_usd > 0)) return false;
  const ratio = mcap / p.tvl_usd;
  return Number.isFinite(ratio) && ratio > 0;
}

/**
 * The snapshot read once: which protocols are peers, what each category's peers trade at, what the
 * market did over the week, how old a pre-token protocol typically is, and the cohort table.
 */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const groups = new Map<string, { category: string | null; peers: SnapshotProtocol[]; ratios: number[] }>();
  const peers: SnapshotProtocol[] = [];
  const every: number[] = [];
  const changes: number[] = [];
  const preTokenAges: number[] = [];
  const ages = new Map<string, number | null>();

  for (const p of snapshot.protocols) {
    const age = ageDays(snapshot.as_of, p.listed_at);
    ages.set(p.slug, age);
    if (p.change_7d !== null) changes.push(p.change_7d);
    if (isRankable(p) && age !== null) preTokenAges.push(age);
    // A market cap of zero or below is a record that reports no valuation, not one worth nothing: it
    // would enter the peer set as a 0× multiple and drag every median down, so it is not a peer.
    const mcap = reportedMcap(p);
    if (isPreToken(p) || !inUniverse(p) || mcap === null || !(p.tvl_usd > 0)) continue;
    const ratio = mcap / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio < 0) continue;
    peers.push(p);
    every.push(ratio);
    const key = p.category ?? '';
    let group = groups.get(key);
    if (group === undefined) {
      group = { category: p.category, peers: [], ratios: [] };
      groups.set(key, group);
    }
    group.peers.push(p);
    group.ratios.push(ratio);
  }

  const global_multiple = every.length > 0 ? round4(median(every)) : FALLBACK_MULTIPLE;
  const size_curve = fitSizeCurve(peers.map((p) => ({ tvl_usd: p.tvl_usd, mcap_usd: reportedMcap(p)! })));
  const floor = global_multiple / model.peer_bound;
  const ceiling = global_multiple * model.peer_bound;
  const shiftBound = Math.log(model.peer_bound);
  const categories: CategoryMultiple[] = [...groups.values()]
    .filter((g) => g.ratios.length >= model.min_peers)
    .sort((a, b) => (a.category ?? '') < (b.category ?? '') ? -1 : (a.category ?? '') > (b.category ?? '') ? 1 : 0)
    .map((g) => {
      const m = median(g.ratios);
      const held = Math.min(ceiling, Math.max(floor, m));
      const n = g.ratios.length;
      const multiple = round4((n * held + model.min_peers * global_multiple) / (n + model.min_peers));
      // The category is an adjustment on the size curve, not a raw multiple: the median log residual
      // after the curve, held inside the peer bound, then shrunk toward 1 with category_shrink pseudo-peers.
      const residual = median(g.peers.map((p) => Math.log(reportedMcap(p)! / sizeCurveValue(p.tvl_usd, size_curve))));
      const shift = Math.min(shiftBound, Math.max(-shiftBound, residual)) * (n / (n + model.category_shrink));
      const { low, high } = quartiles(g.ratios);
      return { category: g.category, peers: n, median: round4(m), multiple, factor: round4(Math.exp(shift)), low: round4(low), high: round4(high) };
    });
  const global_quartiles = every.length > 0 ? quartiles(every) : { low: FALLBACK_MULTIPLE, high: FALLBACK_MULTIPLE };
  const globalGroup: CategoryMultiple = {
    category: null,
    peers: every.length,
    median: global_multiple,
    multiple: global_multiple,
    factor: 1,
    low: round4(global_quartiles.low),
    high: round4(global_quartiles.high),
  };

  const typical = preTokenAges.length > 0 ? Math.round(median(preTokenAges)) : null;
  const market_change_7d = changes.length > 0 ? round4(median(changes)) : 0;
  // The odds read every record in the universe, live and pre-token alike: age and growth predict which
  // ones carry a token, and that prior is scored separately from the dollar miss.
  const issuance = fitIssuance(
    snapshot.protocols.filter(inUniverse).map((p) => {
      const age = ages.get(p.slug) ?? typical ?? model.seasoning_days;
      return { age, growth: growthPctFrom(p.change_7d, market_change_7d, model), live: isPreToken(p) ? 0 : 1 };
    }),
  );
  // The band is the middle half of the log residuals around the chain this calibration actually runs.
  const residuals = peers.map((p) => {
    const age = ages.get(p.slug) ?? null;
    const pred = sizeCurveValue(p.tvl_usd, size_curve) * oddsFrom(issuance, age, p.change_7d, market_change_7d, typical, ALL_ODDS, model);
    return Math.log(reportedMcap(p)! / pred);
  });
  const bandLog = residuals.length > 0 ? quartiles(residuals) : { low: Math.log(0.5), high: Math.log(2) };

  const oldest = Math.max(-1, ...snapshot.protocols.filter(inUniverse).map((p) => ages.get(p.slug) ?? -1));
  const count = (from: number, to: number | null): Cohort => {
    const members = snapshot.protocols.filter((p) => {
      if (!inUniverse(p)) return false;
      const age = ages.get(p.slug);
      return age !== null && age >= from && (to === null || age < to);
    });
    const pre = members.filter(isPreToken).length;
    return { from_age_days: from, to_age_days: to, total: members.length, pre_token: pre, share: members.length > 0 ? round4(pre / members.length) : null };
  };
  const cohorts: Cohort[] = [];
  const young = count(0, COHORT_YOUNG_DAYS);
  if (young.total > 0) cohorts.push(young);
  if (oldest >= COHORT_YOUNG_DAYS) {
    const last = Math.ceil((oldest - COHORT_YOUNG_DAYS + 1) / COHORT_DAYS) - 1;
    for (let k = 0; k <= last; k++) {
      const from = COHORT_YOUNG_DAYS + k * COHORT_DAYS;
      cohorts.push(count(from, k === last ? null : from + COHORT_DAYS));
    }
  }

  return {
    model_version: MODEL_VERSION,
    fallback_multiple: FALLBACK_MULTIPLE,
    peer_count: every.length,
    global_multiple,
    global_low: globalGroup.low,
    global_high: globalGroup.high,
    categories,
    size_curve,
    band: { low: round4(Math.exp(bandLog.low)), high: round4(Math.exp(bandLog.high)) },
    issuance,
    market_change_7d,
    market_count: changes.length,
    typical_age_days: typical,
    cohorts,
    cohort_days: COHORT_DAYS,
    peer_sample: peers.map((p) => ({
      tvl_usd: p.tvl_usd,
      mcap_usd: reportedMcap(p)!,
      category: p.category,
      change_7d: p.change_7d,
      age_days: ages.get(p.slug) ?? null,
    })),
    categoryOf(category) {
      if (category === null) return globalGroup;
      return categories.find((c) => c.category === category) ?? globalGroup;
    },
    multipleFor(category) {
      return this.categoryOf(category).multiple;
    },
  };
}

/** The calibration as plain data, for data.js: the same figures without its lookup function. */
export function calibrationSummary(cal: Calibration): Omit<Calibration, 'categoryOf' | 'multipleFor' | 'peer_sample'> {
  const { categoryOf: _categoryOf, multipleFor: _multipleFor, peer_sample: _peer_sample, ...plain } = cal;
  return plain;
}

/** The terms a selection switched on, in the order the page lists them. */
export function appliedTerms(terms: ModelTerms): ModelTerm[] {
  return (['size', 'category', 'growth', 'seasoning'] as const).filter((term) => terms[term]);
}

/** The value-if-launched of one peer-like profile under a candidate set of value terms, before odds. */
function rawValue(sample: PeerSample, cal: Calibration, terms: ModelTerms, model: ModelConstants): number {
  const multiple = terms.size ? sizeCurveValue(sample.tvl_usd, cal.size_curve) / sample.tvl_usd : cal.global_multiple;
  const category = terms.category ? cal.categoryOf(sample.category).factor : 1;
  const growth = terms.growth ? 1 + (growthPctFrom(sample.change_7d, cal.market_change_7d, model) / 100) * model.growth_weight : 1;
  const days = sample.age_days ?? cal.typical_age_days ?? model.seasoning_days;
  const seasoning = terms.seasoning
    ? model.seasoning_floor + (1 - model.seasoning_floor) * Math.min(Math.max(days, 0), model.seasoning_days) / model.seasoning_days
    : 1;
  return sample.tvl_usd * multiple * category * growth * seasoning;
}

/** The middle half of the residuals the current chain leaves on its own calibration peers. */
function residualBand(cal: Calibration, terms: ModelTerms, odds: OddsTerms, model: ModelConstants): { low: number; high: number } {
  if (cal.peer_sample.length < 2) return { low: 1, high: 1 };
  const residuals = cal.peer_sample.map((p) => {
    const prior = oddsFrom(cal.issuance, p.age_days, p.change_7d, cal.market_change_7d, cal.typical_age_days, odds, model);
    return Math.log(p.mcap_usd / (rawValue(p, cal, terms, model) * prior));
  });
  const { low, high } = quartiles(residuals);
  return { low: Math.exp(low), high: Math.exp(high) };
}

/** One target's held-out reading under a candidate set of value and odds terms. */
function heldOutValue(target: SnapshotProtocol, asOf: string, cal: Calibration, terms: ModelTerms, odds: OddsTerms, model: ModelConstants): { value: number; low: number; high: number } {
  const sample: PeerSample = {
    tvl_usd: target.tvl_usd,
    mcap_usd: reportedMcap(target)!,
    category: target.category,
    change_7d: target.change_7d,
    age_days: ageDays(asOf, target.listed_at),
  };
  const prior = oddsFrom(cal.issuance, sample.age_days, target.change_7d, cal.market_change_7d, cal.typical_age_days, odds, model);
  const value = rawValue(sample, cal, terms, model) * prior;
  const band = residualBand(cal, terms, odds, model);
  return { value, low: value * band.low, high: value * band.high };
}

/** The median absolute log miss as a factor, and the share of actual caps inside the printed band. */
function heldOutScore(targets: SnapshotProtocol[], readings: Map<string, { value: number; low: number; high: number }>): { miss: number; coverage: number } {
  const misses: number[] = [];
  let inside = 0;
  for (const t of targets) {
    const reading = readings.get(t.slug)!;
    const actual = reportedMcap(t)!;
    misses.push(Math.abs(Math.log(actual / reading.value)));
    if (actual >= reading.low && actual <= reading.high) inside += 1;
  }
  return {
    miss: round4(misses.length > 0 ? Math.exp(median(misses)) : 1),
    coverage: round4(targets.length > 0 ? inside / targets.length : 0),
  };
}

/** ROC AUC from out-of-sample scores; tied positive/negative pairs count as half a win. */
export function rocAuc(scores: ReadonlyArray<{ score: number; label: number }>): number | null {
  const positive = scores.filter((r) => r.label === 1).map((r) => r.score);
  const negative = scores.filter((r) => r.label === 0).map((r) => r.score);
  const comparisons = positive.length * negative.length;
  if (comparisons === 0) return null;
  let wins = 0;
  for (const p of positive) for (const n of negative) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return round4(wins / comparisons);
}

/** The issuance model's own held-out record, by five folds over every record in the universe. */
function validateOdds(snapshot: Snapshot, cal: Calibration, model: ModelConstants): OddsValidation {
  const records = snapshot.protocols
    .filter(inUniverse)
    .map((p) => ({
      slug: p.slug,
      age: ageDays(snapshot.as_of, p.listed_at) ?? cal.typical_age_days ?? model.seasoning_days,
      growth: growthPctFrom(p.change_7d, cal.market_change_7d, model),
      live: (isPreToken(p) ? 0 : 1) as 0 | 1,
    }))
    .sort((a, b) => bySlugAsc(a.slug, b.slug));
  const fold = (terms: OddsTerms): number[] => {
    const predictions = new Array<number>(records.length).fill(0.5);
    for (let k = 0; k < model.odds_folds; k++) {
      const train = records.filter((_, i) => i % model.odds_folds !== k);
      const fitted = fitIssuance(train, terms);
      for (let i = 0; i < records.length; i++) {
        if (i % model.odds_folds !== k) continue;
        const p = oddsProbability(fitted, records[i]!.age, records[i]!.growth, terms);
        predictions[i] = Math.min(model.odds_cap, Math.max(model.odds_floor, p));
      }
    }
    return predictions;
  };
  const score = (predictions: number[]): { logloss: number; brier: number } => {
    let ll = 0;
    let br = 0;
    for (let i = 0; i < records.length; i++) {
      const y = records[i]!.live;
      const p = predictions[i]!;
      ll -= y === 1 ? Math.log(p) : Math.log(1 - p);
      br += (p - y) ** 2;
    }
    return { logloss: round4(records.length > 0 ? ll / records.length : 0), brier: round4(records.length > 0 ? br / records.length : 0) };
  };
  const baseline = score(new Array<number>(records.length).fill(cal.issuance.rate));
  const agePredictions = fold({ age: true, growth: false });
  const ageScore = score(agePredictions);
  const bothPredictions = fold(ALL_ODDS);
  const bothScore = score(bothPredictions);
  const tests: TermTest[] = [
    {
      term: 'age',
      metric: 'logloss',
      population: 'every record in the universe',
      peers: records.length,
      baseline: baseline.logloss,
      candidate: ageScore.logloss,
      status: ageScore.logloss < baseline.logloss - 1e-9 ? 'kept' : 'rejected',
    },
    {
      term: 'age + growth',
      metric: 'logloss',
      population: 'every record in the universe',
      peers: records.length,
      baseline: ageScore.logloss,
      candidate: bothScore.logloss,
      status: bothScore.logloss < ageScore.logloss - 1e-9 ? 'kept' : 'rejected',
    },
  ];
  const accepted: OddsTerm[] = tests[0]!.status === 'kept' ? ['age'] : [];
  if (tests[1]!.status === 'kept') accepted.push('growth');
  return {
    method: `five-fold held-out logistic: each record is scored by a fit that never saw it; a term stays only if its log loss is strictly lower (${model.odds_folds} folds)`,
    records: records.length,
    folds: model.odds_folds,
    baseline_logloss: baseline.logloss,
    final_logloss: accepted.length === 0 ? baseline.logloss : bothScore.logloss,
    brier: accepted.length === 0 ? baseline.brier : bothScore.brier,
    auc: rocAuc(records.map((r, i) => ({
      score: accepted.length === 0 ? cal.issuance.rate : bothPredictions[i]!,
      label: r.live,
    }))),
    rate: cal.issuance.rate,
    tests,
    accepted,
  };
}

/**
 * Leave-one-out validation over every priced peer. Each target is priced with itself removed from the
 * calibration, so no row is ever its own evidence. The size curve is tested against the flat multiple;
 * category, growth and seasoning are added only if they lower the miss on the same peers. Age and growth
 * are also tested as a separate issuance prior on their own held-out log loss.
 */
export function validateModel(snapshot: Snapshot, model: ModelConstants = MODEL): ModelValidation {
  const peers = snapshot.protocols.filter(isPeer).sort((a, b) => bySlugAsc(a.slug, b.slug));
  const calibrations = new Map<string, Calibration>();
  for (const target of peers) {
    const without = { ...snapshot, protocols: snapshot.protocols.filter((p) => p.slug !== target.slug) };
    calibrations.set(target.slug, calibrate(without, model));
  }

  const full = calibrate(snapshot, model);
  const oddsValidation = validateOdds(snapshot, full, model);
  const oddsTerms: OddsTerms = {
    age: oddsValidation.accepted.includes('age'),
    growth: oddsValidation.accepted.includes('growth'),
  };

  const readingsFor = (terms: ModelTerms): Map<string, { value: number; low: number; high: number }> => {
    const out = new Map<string, { value: number; low: number; high: number }>();
    for (const target of peers) out.set(target.slug, heldOutValue(target, snapshot.as_of, calibrations.get(target.slug)!, terms, oddsTerms, model));
    return out;
  };

  const accepted: ModelTerm[] = [];
  const termsNow = (): ModelTerms => ({
    size: accepted.includes('size'),
    category: accepted.includes('category'),
    growth: accepted.includes('growth'),
    seasoning: accepted.includes('seasoning'),
  });
  const tests: TermTest[] = [];

  // Every term is judged on the same priced peers, so a term that helps a subset but hurts the whole
  // market cannot be kept on the strength of that subset alone. The odds prior is already in both sides.
  for (const term of ['size', 'category', 'growth', 'seasoning'] as const) {
    const baselineTerms = termsNow();
    const candidateTerms: ModelTerms = { ...baselineTerms, [term]: true };
    const baseline = heldOutScore(peers, readingsFor(baselineTerms));
    const candidate = heldOutScore(peers, readingsFor(candidateTerms));
    const kept = candidate.miss < baseline.miss - 1e-9;
    if (kept) accepted.push(term);
    tests.push({
      term,
      metric: 'miss',
      population: 'every priced peer',
      peers: peers.length,
      baseline: baseline.miss,
      candidate: candidate.miss,
      status: kept ? 'kept' : 'rejected',
    });
  }

  const finalTerms = termsNow();
  const final = heldOutScore(peers, readingsFor(finalTerms));
  return {
    method: 'leave-one-out: each priced peer is read with itself removed; a value term stays only if its median absolute log miss is strictly lower. The odds are scored separately by five-fold held-out log loss.',
    peers: peers.length,
    value_tests: tests,
    accepted_value: accepted,
    miss_factor: final.miss,
    coverage: final.coverage,
    odds: oddsValidation,
  };
}

/** The growth the model reads, in per cent against the market's own week, clamped to the model's band. */
export function growthPct(change7d: number | null, cal: Calibration, model: ModelConstants = MODEL): number {
  const raw = (change7d ?? cal.market_change_7d) - cal.market_change_7d;
  return round4(Math.min(model.growth_cap, Math.max(model.growth_floor, raw)));
}

/** How the week's growth moves the value: one point against the market is half a per cent of value. */
export function growthMultiplier(change7d: number | null, cal: Calibration, model: ModelConstants = MODEL): number {
  return round4(1 + (growthPct(change7d, cal, model) / 100) * model.growth_weight);
}

/**
 * How much of its full weight a record has earned. A listing finds its level within its first year
 * (the snapshot's youngest listings are the ones that swing), so weight rises to one at SEASONING_DAYS;
 * an unknown age reads as the typical pre-token age.
 */
export function seasoningMultiplier(age: number | null, cal: Calibration, model: ModelConstants = MODEL): number {
  const days = age ?? cal.typical_age_days ?? model.seasoning_days;
  const t = Math.min(Math.max(days, 0), model.seasoning_days) / model.seasoning_days;
  return round4(model.seasoning_floor + (1 - model.seasoning_floor) * t);
}

/** Every figure the model reads for one protocol, with the value-if-launched they give before the odds. */
export function modelInputs(
  p: SnapshotProtocol,
  asOf: string,
  cal: Calibration,
  model: ModelConstants = MODEL,
  terms: ModelTerms = ALL_TERMS,
  oddsTerms: OddsTerms = ALL_ODDS,
): ModelInputs {
  const group = cal.categoryOf(p.category);
  const age_days = ageDays(asOf, p.listed_at);
  const peer_multiple = terms.size
    ? round4(sizeCurveValue(p.tvl_usd, cal.size_curve) / p.tvl_usd)
    : cal.global_multiple;
  const growth_multiplier = terms.growth ? growthMultiplier(p.change_7d, cal, model) : 1;
  const seasoning = terms.seasoning ? seasoningMultiplier(age_days, cal, model) : 1;
  const category_factor = terms.category ? group.factor : 1;
  const value_if_launched_usd = roundHalfUp(roundHalfUp(p.tvl_usd * peer_multiple) * growth_multiplier * seasoning * category_factor);
  return {
    peer_multiple,
    peer_median: group.median,
    peer_count: terms.size ? cal.size_curve.peers : cal.peer_count,
    category_factor,
    growth_pct: growthPct(p.change_7d, cal, model),
    growth_multiplier,
    market_change_7d: cal.market_change_7d,
    seasoning,
    age_days,
    issuance_odds: issuanceOdds(age_days, p.change_7d, cal, oddsTerms, model),
    value_if_launched_usd,
  };
}

/**
 * The model's inputs for one protocol and the value they imply, with the middle half of the model's own
 * residuals around that reading. The row's value is the value-if-launched weighed by the issuance prior:
 * TVL sets the size, 7-day growth and age set both the adjustment and the odds that a launch happens at all.
 */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  cal: Calibration,
  model: ModelConstants = MODEL,
  terms: ModelTerms = ALL_TERMS,
  oddsTerms: OddsTerms = ALL_ODDS,
): ModelInputs & { implied_value_usd: number; value_low_usd: number; value_high_usd: number } {
  const inputs = modelInputs(p, asOf, cal, model, terms, oddsTerms);
  const implied_value_usd = Math.max(1, roundHalfUp(inputs.value_if_launched_usd * inputs.issuance_odds));
  const band = residualBand(cal, terms, oddsTerms, model);
  const value_low_usd = Math.max(1, roundHalfUp(implied_value_usd * band.low));
  return {
    ...inputs,
    implied_value_usd,
    // The ends are the middle half of the model's own residuals under the same terms, cut to whole
    // dollars. A dollar is the smallest value the page will print: a lower end is never "$0".
    value_low_usd,
    value_high_usd: Math.max(value_low_usd, roundHalfUp(implied_value_usd * band.high)),
  };
}

/** One row of board.json: the ranked board's row, with the figures that produced its value. */
export interface BoardRow {
  rank: number;
  rank_low: number;
  rank_high: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: TokenStatus;
  age_days: number | null;
  on_watchlist: boolean;
  tvl_twins: string[];
  implied_value_usd: number;
  value_low_usd: number;
  value_high_usd: number;
  model: ModelInputs;
  terms_applied: ModelTerm[];
  odds_applied: OddsTerm[];
  farm: FarmEconomics;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the page shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  symbol: string | null;
  gecko_id: string | null;
  mcap_to_tvl: number | null;
}

/** A pre-token record the rule sets aside, and why. */
export interface SetAsideRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  reason: SetAsideReason;
}

const bySlug = (protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> => new Map(protocols.map((p) => [p.slug, p]));

const bySlugAsc = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * A 90% bootstrap rank interval for every target. Each refit resamples the priced peers with replacement,
 * refits only the size curve, and re-ranks the same rows with the accepted value and odds terms. The PRNG
 * is xorshift32 with a fixed seed, so both the samples and the emitted integers are reproducible.
 */
export function bootstrapRankRanges(
  snapshot: Snapshot,
  cal: Calibration,
  rows: Array<Pick<BoardRow, 'slug' | 'rank'>>,
  model: ModelConstants = MODEL,
  terms: ModelTerms = ALL_TERMS,
  oddsTerms: OddsTerms = ALL_ODDS,
): Map<string, { rank_low: number; rank_high: number }> {
  const index = bySlug(snapshot.protocols);
  const targets = rows.flatMap((row) => {
    const p = index.get(row.slug);
    return p === undefined ? [] : [{ row, p }];
  });
  const peers = snapshot.protocols.filter(isPeer).sort((a, b) => bySlugAsc(a.slug, b.slug));
  const samples = targets.map(() => [] as number[]);
  let state = RANK_BOOTSTRAP.seed >>> 0;
  const random = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4_294_967_296;
  };

  for (let refit = 0; refit < RANK_BOOTSTRAP.refits && peers.length > 0; refit++) {
    const resampled = peers.map(() => {
      const p = peers[Math.floor(random() * peers.length)]!;
      return { tvl_usd: p.tvl_usd, mcap_usd: reportedMcap(p)! };
    });
    const bootCal: Calibration = { ...cal, size_curve: fitSizeCurve(resampled) };
    const order = targets.map(({ p }, i) => {
      const inputs = modelInputs(p, snapshot.as_of, bootCal, model, terms, oddsTerms);
      return { i, slug: p.slug, value: Math.max(1, roundHalfUp(inputs.value_if_launched_usd * inputs.issuance_odds)) };
    }).sort((a, b) => b.value - a.value || bySlugAsc(a.slug, b.slug));
    order.forEach(({ i }, rank) => samples[i]!.push(rank + 1));
  }

  const quantile = (values: number[], q: number, fallback: number): number => {
    if (values.length === 0) return fallback;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)]!;
  };
  return new Map(targets.map(({ row }, i) => [row.slug, {
    rank_low: quantile(samples[i]!, RANK_BOOTSTRAP.lower, row.rank),
    rank_high: quantile(samples[i]!, RANK_BOOTSTRAP.upper, row.rank),
  }]));
}

/** For each record, the other pre-token records whose TVL lies within TWIN_GAP of it, by slug. */
function tvlTwins(rows: SnapshotProtocol[], gap: number): Map<string, string[]> {
  const sorted = [...rows].sort((a, b) => a.tvl_usd - b.tvl_usd || bySlugAsc(a.slug, b.slug));
  const out = new Map<string, string[]>();
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]!;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j]!;
      if (b.tvl_usd <= 0) continue;
      if ((b.tvl_usd - a.tvl_usd) / b.tvl_usd > gap) break;
      (out.get(a.slug) ?? out.set(a.slug, []).get(a.slug)!).push(b.slug);
      (out.get(b.slug) ?? out.set(b.slug, []).get(b.slug)!).push(a.slug);
    }
  }
  return out;
}

/**
 * The protocols the board ranks, strongest first, with ranks 1..n. It holds every protocol the
 * watchlist's rule keeps at any size, and every watchlist slug even if the rule would set it aside:
 * coverage is never gambled on a record the rule misreads.
 */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL, terms: ModelTerms = ALL_TERMS, oddsTerms: OddsTerms = ALL_ODDS): BoardRow[] {
  const cal = calibrate(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const p of snapshot.protocols) if (isRankable(p)) chosen.set(p.slug, p);
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined && isPreToken(p)) chosen.set(slug, p);
  }
  const watch = new Set(snapshot.watchlist);
  const twins = tvlTwins([...chosen.values()], TWIN_GAP);

  const scored = [...chosen.values()]
    .map((p) => ({ p, v: impliedValue(p, snapshot.as_of, cal, model, terms, oddsTerms) }))
    .sort((x, y) => y.v.implied_value_usd - x.v.implied_value_usd || bySlugAsc(x.p.slug, y.p.slug));

  const rows: Array<Omit<BoardRow, 'rank_low' | 'rank_high'>> = scored.map(({ p, v }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: reportedMcap(p),
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: tokenStatus(p),
    age_days: v.age_days,
    on_watchlist: watch.has(p.slug),
    tvl_twins: twins.get(p.slug) ?? [],
    implied_value_usd: v.implied_value_usd,
    value_low_usd: v.value_low_usd,
    value_high_usd: v.value_high_usd,
    model: {
      peer_multiple: v.peer_multiple,
      peer_median: v.peer_median,
      peer_count: v.peer_count,
      category_factor: v.category_factor,
      growth_pct: v.growth_pct,
      growth_multiplier: v.growth_multiplier,
      market_change_7d: v.market_change_7d,
      seasoning: v.seasoning,
      age_days: v.age_days,
      issuance_odds: v.issuance_odds,
      value_if_launched_usd: v.value_if_launched_usd,
    },
    terms_applied: appliedTerms(terms),
    odds_applied: (['age', 'growth'] as const).filter((t) => oddsTerms[t]),
    farm: farmEconomics({ name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, age_days: v.age_days, implied_value_usd: v.implied_value_usd }),
    farm_steps: farmSteps({ name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, age_days: v.age_days }),
  }));
  const ranges = bootstrapRankRanges(snapshot, cal, rows, model, terms, oddsTerms);
  return rows.map((row) => ({ ...row, ...(ranges.get(row.slug) ?? { rank_low: row.rank, rank_high: row.rank }) }));
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. Exchanges are left out: their token is the exchange's. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (reportedMcap(b) ?? -1) - (reportedMcap(a) ?? -1) || b.tvl_usd - a.tvl_usd || bySlugAsc(a.slug, b.slug))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: reportedMcap(p),
      symbol: p.symbol,
      gecko_id: p.gecko_id,
      mcap_to_tvl: reportedMcap(p) !== null && p.tvl_usd > 0 ? round4(reportedMcap(p)! / p.tvl_usd) : null,
    }));
}

/** The pre-token records the rule sets aside, by TVL. */
export function setAsideRows(snapshot: Snapshot): SetAsideRow[] {
  return snapshot.protocols
    .map((p) => ({ p, reason: setAsideReason(p) }))
    .filter((r): r is { p: SnapshotProtocol; reason: SetAsideReason } => r.reason !== null)
    .sort((a, b) => b.p.tvl_usd - a.p.tvl_usd || bySlugAsc(a.p.slug, b.p.slug))
    .map(({ p, reason }) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, reason }));
}

/** Everything the dashboard needs: the board, the live set, the set-aside set, the calibration and the held-out record. */
export function buildRadar(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { board: BoardRow[]; live: LiveRow[]; setAside: SetAsideRow[]; calibration: Calibration; validation: ModelValidation; terms: ModelTerms; oddsTerms: OddsTerms } {
  const validation = validateModel(snapshot, model);
  const terms: ModelTerms = {
    size: validation.accepted_value.includes('size'),
    category: validation.accepted_value.includes('category'),
    growth: validation.accepted_value.includes('growth'),
    seasoning: validation.accepted_value.includes('seasoning'),
  };
  const oddsTerms: OddsTerms = {
    age: validation.odds.accepted.includes('age'),
    growth: validation.odds.accepted.includes('growth'),
  };
  return {
    board: buildBoard(snapshot, model, terms, oddsTerms),
    live: liveRows(snapshot),
    setAside: setAsideRows(snapshot),
    calibration: calibrate(snapshot, model),
    validation,
    terms,
    oddsTerms,
  };
}
