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
import { farmSteps } from './farm.ts';

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  min_peers: number;
  peer_bound: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  seasoning_floor: number;
  seasoning_days: number;
}

export const MODEL: ModelConstants = {
  min_peers: 3,
  peer_bound: 5,
  growth_weight: 0.5,
  growth_floor: -50,
  growth_cap: 100,
  seasoning_floor: 0.5,
  seasoning_days: 365,
};

/** The model's version label: the dashboard names it and board.json carries it. */
export const MODEL_VERSION = 'peer-radar-1';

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

/** One category's peer group: how many peers, the multiple the model reads from them, and the middle half of them. */
export interface CategoryMultiple {
  category: string | null;
  peers: number;
  median: number;
  multiple: number;
  low: number;
  high: number;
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
  global_multiple: number;
  /** The middle half of every peer group, for the page's own row of the category table. */
  global_low: number;
  global_high: number;
  categories: CategoryMultiple[];
  market_change_7d: number;
  market_count: number;
  typical_age_days: number | null;
  cohorts: Cohort[];
  cohort_days: number;
  /** The peers and multiple a category is read at; the global ones when the category has too few peers. */
  categoryOf(category: string | null): CategoryMultiple;
  /** The multiple a category is read at. */
  multipleFor(category: string | null): number;
}

/** The model's inputs for one row: every figure the page shows beside the value it recomputes. */
export interface ModelInputs {
  peer_multiple: number;
  peer_median: number;
  peer_count: number;
  peer_low: number;
  peer_high: number;
  growth_pct: number;
  growth_multiplier: number;
  market_change_7d: number;
  seasoning: number;
  age_days: number | null;
  token_value_usd: number;
}

/**
 * The snapshot read once: which protocols are peers, what each category's peers trade at, what the
 * market did over the week, how old a pre-token protocol typically is, and the cohort table.
 */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const groups = new Map<string, { category: string | null; ratios: number[] }>();
  const every: number[] = [];
  const changes: number[] = [];
  const preTokenAges: number[] = [];

  for (const p of snapshot.protocols) {
    const age = ageDays(snapshot.as_of, p.listed_at);
    if (p.change_7d !== null) changes.push(p.change_7d);
    if (isRankable(p) && age !== null) preTokenAges.push(age);
    // A market cap of zero or below is a record that reports no valuation, not one worth nothing: it
    // would enter the peer set as a 0× multiple and drag every median down, so it is not a peer.
    const mcap = reportedMcap(p);
    if (isPreToken(p) || !inUniverse(p) || mcap === null || !(p.tvl_usd > 0)) continue;
    const ratio = mcap / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio < 0) continue;
    every.push(ratio);
    const key = p.category ?? '';
    let group = groups.get(key);
    if (group === undefined) {
      group = { category: p.category, ratios: [] };
      groups.set(key, group);
    }
    group.ratios.push(ratio);
  }

  const global_multiple = every.length > 0 ? round4(median(every)) : FALLBACK_MULTIPLE;
  const floor = global_multiple / model.peer_bound;
  const ceiling = global_multiple * model.peer_bound;
  const categories: CategoryMultiple[] = [...groups.values()]
    .filter((g) => g.ratios.length >= model.min_peers)
    .sort((a, b) => (a.category ?? '') < (b.category ?? '') ? -1 : (a.category ?? '') > (b.category ?? '') ? 1 : 0)
    .map((g) => {
      const m = median(g.ratios);
      const held = Math.min(ceiling, Math.max(floor, m));
      // Few peers make a noisy median. The category is read as its peers' median weighed against min_peers
      // peers of the global one: with three peers it sits halfway to the global, and each further peer moves it closer.
      const n = g.ratios.length;
      const multiple = round4((n * held + model.min_peers * global_multiple) / (n + model.min_peers));
      // The middle half of the peers, as it is: the band the peers span, not a band drawn around the reading.
      const { low, high } = quartiles(g.ratios);
      return { category: g.category, peers: n, median: round4(m), multiple, low: round4(low), high: round4(high) };
    });
  const global_quartiles = every.length > 0 ? quartiles(every) : { low: FALLBACK_MULTIPLE, high: FALLBACK_MULTIPLE };
  const globalGroup: CategoryMultiple = {
    category: null,
    peers: every.length,
    median: global_multiple,
    multiple: global_multiple,
    low: round4(global_quartiles.low),
    high: round4(global_quartiles.high),
  };

  const ages = new Map<string, number | null>();
  for (const p of snapshot.protocols) ages.set(p.slug, ageDays(snapshot.as_of, p.listed_at));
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

  const typical = preTokenAges.length > 0 ? Math.round(median(preTokenAges)) : null;

  return {
    model_version: MODEL_VERSION,
    fallback_multiple: FALLBACK_MULTIPLE,
    peer_count: every.length,
    global_multiple,
    global_low: globalGroup.low,
    global_high: globalGroup.high,
    categories,
    market_change_7d: changes.length > 0 ? round4(median(changes)) : 0,
    market_count: changes.length,
    typical_age_days: typical,
    cohorts,
    cohort_days: COHORT_DAYS,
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
export function calibrationSummary(cal: Calibration): Omit<Calibration, 'categoryOf' | 'multipleFor'> {
  const { categoryOf: _categoryOf, multipleFor: _multipleFor, ...plain } = cal;
  return plain;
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

/** Every figure the model reads for one protocol, with the token value they give before seasoning. */
export function modelInputs(p: SnapshotProtocol, asOf: string, cal: Calibration, model: ModelConstants = MODEL): ModelInputs {
  const category = cal.categoryOf(p.category);
  const growth_multiplier = growthMultiplier(p.change_7d, cal, model);
  const age_days = ageDays(asOf, p.listed_at);
  const base = roundHalfUp(p.tvl_usd * category.multiple);
  return {
    peer_multiple: category.multiple,
    peer_median: category.median,
    peer_count: category.peers,
    peer_low: category.low,
    peer_high: category.high,
    growth_pct: growthPct(p.change_7d, cal, model),
    growth_multiplier,
    market_change_7d: cal.market_change_7d,
    seasoning: seasoningMultiplier(age_days, cal, model),
    age_days,
    token_value_usd: roundHalfUp(base * growth_multiplier),
  };
}

/**
 * The model's inputs for one protocol and the implied value they give, with the value at both ends of
 * the peer band: the middle half of the peers, run through the same chain, so the row says not only
 * what the model reads but how far the reading would move with the peers it could have read.
 */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  cal: Calibration,
  model: ModelConstants = MODEL,
): ModelInputs & { implied_value_usd: number; value_low_usd: number; value_high_usd: number } {
  const inputs = modelInputs(p, asOf, cal, model);
  /** The chain this row runs, at any multiple: what the value would be if the peers were read that way. */
  const chainAt = (multiple: number): number => {
    const token = roundHalfUp(roundHalfUp(p.tvl_usd * multiple) * inputs.growth_multiplier);
    return roundHalfUp(token * inputs.seasoning);
  };
  const implied_value_usd = Math.max(1, chainAt(inputs.peer_multiple));
  return {
    ...inputs,
    implied_value_usd,
    // The ends of the band the peers span, cut to whole dollars like the rest: 0 says under a dollar, not nothing.
    // Both ends follow the peers alone, so a reading the market's weight pulled away can sit outside them.
    value_low_usd: chainAt(inputs.peer_low),
    value_high_usd: chainAt(inputs.peer_high),
  };
}

/** One row of board.json: the ranked board's row, with the figures that produced its value. */
export interface BoardRow {
  rank: number;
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
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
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
    .map((p) => ({ p, v: impliedValue(p, snapshot.as_of, cal, model) }))
    .sort((x, y) => y.v.implied_value_usd - x.v.implied_value_usd || bySlugAsc(x.p.slug, y.p.slug));

  return scored.map(({ p, v }, i) => ({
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
      peer_low: v.peer_low,
      peer_high: v.peer_high,
      growth_pct: v.growth_pct,
      growth_multiplier: v.growth_multiplier,
      market_change_7d: v.market_change_7d,
      seasoning: v.seasoning,
      age_days: v.age_days,
      token_value_usd: v.token_value_usd,
    },
    farm_steps: farmSteps({ name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, age_days: v.age_days }),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. Exchanges are left out: their token is the exchange's. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) || b.tvl_usd - a.tvl_usd || bySlugAsc(a.slug, b.slug))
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

/** Everything the dashboard needs: the board, the live set, the set-aside set and the calibration. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; live: LiveRow[]; setAside: SetAsideRow[]; calibration: Calibration } {
  return { board: buildBoard(snapshot, model), live: liveRows(snapshot), setAside: setAsideRows(snapshot), calibration: calibrate(snapshot, model) };
}
