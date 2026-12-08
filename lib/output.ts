// The board's output: board.json as the gate reads it, and the data script the dashboard reads.
//
// The gate's rules are checked here before a byte is written, so a model change that breaks the shape
// fails at build time with the reason, never on the scorer's row with no rate. The same function is
// what the tests assert, so the check cannot drift from what the entry claims.

import { createHash } from 'node:crypto';
import type { Snapshot } from './snapshot.ts';
import type { BoardRow, Calibration, LiveRow, ModelConstants, ModelTerms, ModelValidation, OddsTerms, SetAsideRow } from './model.ts';
import { MODEL, MODEL_VERSION, RANK_BOOTSTRAP, TWIN_GAP, calibrationSummary, isPreToken, liveRows, setAsideRows } from './model.ts';
import { farmPlan } from './farm.ts';

/** The smallest board the gate reads. */
export const MIN_ROWS = 100;

/** The largest board the gate reads. */
export const MAX_ROWS = 4_000;

/** The largest implied value the gate reads, in dollars. */
export const MAX_VALUE = 100_000_000_000_000;

/** The gate's farm-step limits: 3 to 12 steps, each 20 to 600 characters once trimmed. */
export const STEP_LIMITS = { min: 3, max: 12, min_chars: 20, max_chars: 600 } as const;

/** board.json: the rows, and the snapshot and model they were read from. */
export interface BoardFile {
  model_version: string;
  model: ModelConstants;
  as_of: string;
  source: string;
  floor_usd: number;
  twin_gap: number;
  row_count: number;
  rows: BoardRow[];
}

/** board.json over `board`, with the snapshot it read and the constants that scored it. */
export function boardFile(board: BoardRow[], snapshot: Snapshot, model: ModelConstants = MODEL): BoardFile {
  return {
    model_version: MODEL_VERSION,
    model,
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    twin_gap: TWIN_GAP,
    row_count: board.length,
    rows: board,
  };
}

const isWhole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

/**
 * The gate's own reading of a board: null when it would pass, else the first rule the board breaks,
 * named the way the gate's row names it. Every check runs against the snapshot the board was built from,
 * so a row that names a protocol the snapshot does not list is caught here and not at the scorer.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < MIN_ROWS) return `board.json: ${board.length} rows, under the gate's ${MIN_ROWS}`;
  if (board.length > MAX_ROWS) return `board.json: ${board.length} rows, over the gate's ${MAX_ROWS}`;

  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const row of board) {
    if (typeof row.slug !== 'string' || row.slug.length < 1 || row.slug.length > 128 || /\s/.test(row.slug)) {
      return `board.json: a row's slug ${JSON.stringify(row.slug)} is not 1 to 128 characters without whitespace`;
    }
    if (seen.has(row.slug)) return `board.json: slug ${row.slug} appears twice`;
    if (!known.has(row.slug)) return `board.json: slug ${row.slug} is not a protocol the snapshot lists`;
    seen.add(row.slug);
    if (typeof row.name !== 'string' || row.name.trim().length === 0) return `board.json: ${row.slug} has no name`;
    if (!isWhole(row.rank) || row.rank < 1) return `board.json: ${row.slug} has no positive whole rank`;
    if (!isWhole(row.implied_value_usd) || row.implied_value_usd < 1 || row.implied_value_usd > MAX_VALUE) {
      return `board.json: ${row.slug} has implied_value_usd ${String(row.implied_value_usd)}, not a positive whole value at most ${MAX_VALUE}`;
    }
    if (
      !isWhole(row.value_low_usd) ||
      !isWhole(row.value_high_usd) ||
      row.value_low_usd < 1 ||
      row.value_high_usd < 1 ||
      row.value_high_usd > MAX_VALUE
    ) {
      return `board.json: ${row.slug} has a band of ${String(row.value_low_usd)}..${String(row.value_high_usd)}, not two positive whole values at most ${MAX_VALUE}`;
    }
    if (row.value_low_usd > row.value_high_usd) {
      return `board.json: ${row.slug} has a band that runs backwards, ${row.value_low_usd}..${row.value_high_usd}`;
    }
    if (!Array.isArray(row.farm_steps)) return `board.json: ${row.slug} has no farm_steps array`;
    if (row.farm_steps.length < STEP_LIMITS.min || row.farm_steps.length > STEP_LIMITS.max) {
      return `board.json: ${row.slug} has ${row.farm_steps.length} farm_steps, not ${STEP_LIMITS.min} to ${STEP_LIMITS.max}`;
    }
    for (const step of row.farm_steps) {
      const trimmed = typeof step === 'string' ? step.trim() : '';
      if (trimmed.length < STEP_LIMITS.min_chars || trimmed.length > STEP_LIMITS.max_chars) {
        return `board.json: ${row.slug} has a farm_steps entry of ${trimmed.length} characters, not ${STEP_LIMITS.min_chars} to ${STEP_LIMITS.max_chars}`;
      }
    }
  }

  const byRank = new Map<number, BoardRow>();
  for (const row of board) {
    if (byRank.has(row.rank)) return `board.json: rank ${row.rank} appears twice`;
    byRank.set(row.rank, row);
  }
  for (let rank = 1; rank <= board.length; rank++) {
    if (!byRank.has(rank)) return `board.json: no row has rank ${rank}, so the ranks are not 1 to ${board.length}`;
  }

  let previous: BoardRow | null = null;
  for (let rank = 1; rank <= board.length; rank++) {
    const row = byRank.get(rank)!;
    if (previous !== null && row.implied_value_usd > previous.implied_value_usd) {
      return `board.json: rank ${rank} is worth ${row.implied_value_usd} but rank ${previous.rank} is worth ${previous.implied_value_usd}: the values rise as the rank falls`;
    }
    previous = row;
  }
  if (board.length > 1 && new Set(board.map((r) => r.implied_value_usd)).size === 1) {
    return 'board.json: every row carries the same implied_value_usd, so the board ranks nothing by value';
  }

  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `board.json: the watchlist's ${slug} is missing from the board`;
  }
  return null;
}

/** A board.json check the page can recompute: a hash over every row's rank, slug and three values. */
export function boardFingerprint(board: BoardRow[]): string {
  const projection = board.map((r) => [r.rank, r.slug, r.implied_value_usd, r.value_low_usd, r.value_high_usd]);
  return createHash('sha256').update(JSON.stringify(projection)).digest('hex');
}

/** Where all 758 records went: the three disjoint sets, the live subset shown, and why each set-aside. */
export function accountingOf(snapshot: Snapshot): {
  total: number;
  ranked: number;
  live_token: number;
  live_shown: number;
  exchange_live: number;
  set_aside: number;
  reasons: Record<string, number>;
} {
  const aside = setAsideRows(snapshot);
  const liveToken = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const liveShown = liveRows(snapshot).length;
  const reasons: Record<string, number> = { exchange: 0, derived: 0, versioned: 0, wrapped: 0 };
  for (const row of aside) reasons[row.reason] = (reasons[row.reason] ?? 0) + 1;
  return {
    total: snapshot.protocols.length,
    ranked: snapshot.protocols.filter((p) => isPreToken(p)).length - aside.length,
    live_token: liveToken,
    live_shown: liveShown,
    exchange_live: liveToken - liveShown,
    set_aside: aside.length,
    reasons,
  };
}

/** What the dashboard reads: `window.RADAR = {...};`, every figure the page shows. */
export function dataScript(
  radar: { board: BoardRow[]; live: LiveRow[]; setAside: SetAsideRow[]; calibration: Calibration; validation: ModelValidation; terms: ModelTerms; oddsTerms: OddsTerms },
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): string {
  const payload = {
    model_version: MODEL_VERSION,
    model,
    rank_bootstrap: RANK_BOOTSTRAP,
    twin_gap: TWIN_GAP,
    snapshot: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      protocol_count: snapshot.protocols.length,
      watchlist_count: snapshot.watchlist.length,
      watchlist: snapshot.watchlist,
    },
    calibration: { ...calibrationSummary(radar.calibration), peer_sample: radar.calibration.peer_sample },
    validation: radar.validation,
    terms: radar.terms,
    odds_terms: radar.oddsTerms,
    accounting: accountingOf(snapshot),
    board_check: {
      sha256: boardFingerprint(radar.board),
      rows: radar.board.length,
      fields: 'rank, slug, implied, low, high',
    },
    board: radar.board.map((row) => ({ ...row, farm_plan: farmPlan(row, row.farm) })),
    live: radar.live,
    set_aside: radar.setAside,
  };
  return `window.RADAR = ${JSON.stringify(payload)};\n`;
}
