import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listedAt, many, protocol, snapshot } from './fixtures.ts';
import { buildBoard, buildRadar } from '../lib/model.ts';
import { boardIssue, dataScript, boardFile, accountingOf, boardFingerprint } from '../lib/output.ts';
import type { BoardRow } from '../lib/model.ts';

// A board big enough for the gate: 40 watchlist protocols, 80 below the floor, every shape of record.
function bigSnapshot() {
  const watch = many(40, (i) => protocol(`w-${i}`, { tvl_usd: 60_000_000 + i * 7_000_000, listed_at: listedAt(200 + i * 9) }));
  const below = many(80, (i) => protocol(`b-${i}`, { tvl_usd: 6_000_000 + i * 400_000, listed_at: listedAt(30 + i * 5) }));
  return snapshot([...watch, ...below], { watchlist: watch.map((p) => p.slug) });
}

const copy = (rows: BoardRow[]): BoardRow[] => structuredClone(rows);

test('boardIssue: a board the model writes passes the gate, with every watchlist slug covered', () => {
  const snap = bigSnapshot();
  const board = buildBoard(snap);
  assert.equal(boardIssue(board, snap), null);
  assert.ok(board.length >= 100);
  assert.deepEqual(snap.watchlist.every((s) => board.some((r) => r.slug === s)), true);
});

test('buildBoard: every row carries a deterministic bootstrap rank range without changing point ranks', () => {
  const base = bigSnapshot();
  const factors = [0.5, 2, 0.75, 1.3];
  const peers = many(24, (i) => protocol(`peer-${i}`, {
    tvl_usd: 30_000_000 + i * 11_000_000,
    mcap_usd: Math.round((8_000_000 + i * 7_000_000) * factors[i % factors.length]!),
    symbol: `P${i}`,
  }));
  const targets = base.protocols.map((p, i) => ({ ...p, change_7d: -40 + (i % 9) * 10 }));
  const snap = { ...base, protocols: [...targets, ...peers] };
  const first = buildBoard(snap);
  const second = buildBoard(snap);
  const ranges = first.map((r) => [r.rank_low, r.rank_high]);
  assert.deepEqual(ranges, second.map((r) => [r.rank_low, r.rank_high]));
  assert.deepEqual(first.map((r) => r.rank), first.map((_, i) => i + 1));
  for (const row of first) {
    assert.ok(Number.isInteger(row.rank_low) && Number.isInteger(row.rank_high));
    assert.ok(row.rank_low >= 1 && row.rank_low <= row.rank_high && row.rank_high <= first.length);
  }
  assert.ok(first.some((r) => r.rank_low < r.rank_high), 'the peer refits move at least one row');
});

test('boardIssue: ranks must be exactly 1..n once each', () => {
  const snap = bigSnapshot();
  const board = buildBoard(snap);
  const gap = copy(board);
  gap[2]!.rank = 3;
  gap[3]!.rank = 5;
  assert.match(boardIssue(gap, snap) ?? '', /rank/);
  const twice = copy(board);
  twice[1]!.rank = 1;
  assert.match(boardIssue(twice, snap) ?? '', /rank/);
});

test('boardIssue: implied value must not rise as rank rises, a tie between two rows is allowed, and not all one value', () => {
  const snap = bigSnapshot();
  const board = buildBoard(snap);
  const rise = copy(board);
  rise[1]!.implied_value_usd = rise[0]!.implied_value_usd + 1;
  rise[1]!.value_high_usd = rise[1]!.implied_value_usd;
  assert.match(boardIssue(rise, snap) ?? '', /rank 2|does not fall/);
  // Two protocols with the same evidence share one value: the gate refuses a rise, not a tie.
  const tied = copy(board);
  tied[1]!.implied_value_usd = tied[0]!.implied_value_usd;
  tied[1]!.value_high_usd = tied[1]!.implied_value_usd;
  assert.equal(boardIssue(tied, snap), null);
  const flat = copy(board).map((r) => ({ ...r, implied_value_usd: 7, value_low_usd: 7, value_high_usd: 7 }));
  assert.match(boardIssue(flat, snap) ?? '', /same/);
});

test('boardIssue: a band that is not two whole dollars, or runs backwards, is refused', () => {
  const snap = bigSnapshot();
  const board = buildBoard(snap);
  const backwards = copy(board);
  backwards[3]!.value_low_usd = backwards[3]!.value_high_usd + 1;
  assert.match(boardIssue(backwards, snap) ?? '', /runs backwards/);
  const broken = copy(board);
  broken[0]!.value_high_usd = -1;
  assert.match(boardIssue(broken, snap) ?? '', /band of/);
  const free = copy(board);
  free[0]!.value_low_usd = 0;
  assert.match(boardIssue(free, snap) ?? '', /positive/);
});

test('boardIssue: every row needs a positive whole value the gate can read, and a slug the snapshot lists', () => {
  const snap = bigSnapshot();
  const board = buildBoard(snap);
  for (const bad of [0, -5, 1.5, Number.MAX_SAFE_INTEGER, 100_000_000_000_001]) {
    const rows = copy(board);
    rows[0]!.implied_value_usd = bad;
    rows[0]!.value_low_usd = 1;
    rows[0]!.value_high_usd = Math.max(1, Math.floor(bad));
    assert.match(boardIssue(rows, snap) ?? '', /implied_value_usd/, `value ${bad} was accepted`);
  }
  const invented = copy(board);
  invented[0]!.slug = 'not-in-the-snapshot';
  assert.match(boardIssue(invented, snap) ?? '', /slug/);
  const nameless = copy(board);
  nameless[0]!.name = '';
  assert.match(boardIssue(nameless, snap) ?? '', /name/);
});

test('boardIssue: a row needs 3 to 12 farm steps, each 20 to 600 characters once trimmed', () => {
  const snap = bigSnapshot();
  const board = buildBoard(snap);
  const tooFew = copy(board);
  tooFew[0]!.farm_steps = tooFew[0]!.farm_steps.slice(0, 2);
  assert.match(boardIssue(tooFew, snap) ?? '', /farm_steps/);
  const tooMany = copy(board);
  tooMany[0]!.farm_steps = [...Array(13)].map((_, i) => `Step ${i}: do the thing that the protocol counts.`);
  assert.match(boardIssue(tooMany, snap) ?? '', /farm_steps/);
  const short = copy(board);
  short[0]!.farm_steps = ['too short', 'Also too short.', 'A third step that is still too short.'];
  assert.match(boardIssue(short, snap) ?? '', /farm_steps/);
  const padded = copy(board);
  padded[0]!.farm_steps = board[0]!.farm_steps.map((s) => `  ${s}  `);
  assert.equal(boardIssue(padded, snap), null, 'padding is trimmed before the length is read');
});

test('boardIssue: the whole watchlist must appear, and a board of fewer than 100 rows is refused', () => {
  const snap = bigSnapshot();
  const board = buildBoard(snap);
  const missing = copy(board).filter((r) => r.slug !== snap.watchlist[0]);
  missing.forEach((r, i) => (r.rank = i + 1));
  assert.match(boardIssue(missing, snap) ?? '', /watchlist/);
  const small = buildBoard(snapshot([protocol('only')]));
  assert.match(boardIssue(small, snap) ?? '', /100/);
});

test('boardFile: carries the model version, the snapshot it read and the rows, ranks in order', () => {
  const snap = bigSnapshot();
  const board = buildBoard(snap);
  const file = boardFile(board, snap);
  assert.equal(file.rows.length, board.length);
  assert.equal(file.as_of, snap.as_of);
  assert.equal(file.rows[0]!.rank, 1);
  assert.ok(typeof file.model_version === 'string' && file.model_version.length > 0);
  assert.ok(file.floor_usd > 0);
});

test('accountingOf: ranked, token-bearing and set-aside add up to every record, with the reasons counted', () => {
  const snap = snapshot([
    protocol('rank-a'),
    protocol('rank-b'),
    protocol('live-a', { symbol: 'A' }),
    protocol('cex-a', { symbol: 'C', category: 'CEX' }),
    protocol('versioned', { name: 'Thing V2' }),
    protocol('lst', { category: 'Liquid Staking' }),
  ]);
  const a = accountingOf(snap);
  assert.deepEqual(a, {
    total: 6,
    ranked: 2,
    live_token: 2,
    live_shown: 1,
    exchange_live: 1,
    set_aside: 2,
    reasons: { exchange: 0, derived: 1, versioned: 1, wrapped: 0 },
  });
  assert.equal(a.ranked + a.live_token + a.set_aside, a.total);
});

test('boardFingerprint: the board-file check is stable, and changes when a ranked value changes', () => {
  const snap = bigSnapshot();
  const board = buildBoard(snap);
  const first = boardFingerprint(board);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(boardFingerprint(copy(board)), first);
  const changed = copy(board);
  changed[0]!.implied_value_usd += 1;
  assert.notEqual(boardFingerprint(changed), first);
});

test('dataScript: one assignment the page can read, holding the board, the live set, the set-aside set and the model', () => {
  const snap = bigSnapshot();
  const radar = buildRadar(snap);
  const script = dataScript(radar, snap);
  assert.match(script, /^window\.RADAR = \{/);
  assert.match(script, /\};\n$/);
  const payload = JSON.parse(script.slice('window.RADAR = '.length, -2));
  assert.equal(payload.board.length, radar.board.length);
  assert.equal(payload.board[0].rank, 1);
  assert.equal(payload.board[0].rank_low, radar.board[0].rank_low);
  assert.equal(payload.board[0].rank_high, radar.board[0].rank_high);
  assert.deepEqual(payload.rank_bootstrap, { refits: 200, seed: 0x6d2b79f5, lower: 0.05, upper: 0.95 });
  assert.equal(payload.board[0].farm_steps.length, 8);
  assert.equal(payload.board[0].farm_plan.length, 8);
  assert.equal(typeof payload.board[0].farm_plan[0].when, 'string');
  assert.equal(typeof payload.board[0].farm_plan[0].hands_on_minutes, 'number');
  assert.equal(typeof payload.board[0].farm_plan[0].transaction_count, 'number');
  assert.equal(payload.board[0].farm.drop_sensitivity.length, 9);
  assert.equal(typeof payload.board[0].farm.exit_trigger, 'string');
  assert.equal(payload.live.length, radar.live.length);
  assert.equal(payload.set_aside.length, radar.setAside.length);
  assert.equal(payload.calibration.global_multiple, radar.calibration.global_multiple);
  assert.equal(payload.calibration.categories.length, radar.calibration.categories.length);
  assert.equal(payload.calibration.peer_sample.length, radar.calibration.peer_sample.length, 'the browser needs residuals to recompute bands');
  assert.equal(payload.snapshot.protocol_count, snap.protocols.length);
  assert.equal(payload.snapshot.watchlist_count, snap.watchlist.length);
  assert.ok(!script.includes('undefined'), 'no undefined reaches the page');
  assert.equal(payload.validation.miss_factor, radar.validation.miss_factor);
  assert.deepEqual(payload.terms, radar.terms);
  assert.equal(payload.board_check.sha256, boardFingerprint(radar.board));
  assert.equal(payload.accounting.total, snap.protocols.length);
  assert.equal(payload.accounting.ranked + payload.accounting.live_token + payload.accounting.set_aside, payload.accounting.total);
});
