import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listedAt, many, protocol, snapshot } from './fixtures.ts';

// The entry run as the scorer runs it: a fresh node process over main.ts, into a directory of its own.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MAIN = join(ROOT, 'main.ts');

test('dashboard: the farm detail states the pro-rata formula and its assumptions', () => {
  const source = readFileSync(join(ROOT, 'dashboard/app.js'), 'utf8');
  assert.match(source, /Expected drop = \(deposit ÷ protocol TVL\) × airdrop pool/);
  assert.match(source, /f\.drop_share\s*\*\s*100/);
  assert.match(source, /one wallet/i);
  assert.match(source, /deposit_share/);
  assert.match(source, /pool_usd/);
  assert.doesNotMatch(source, /split across/);
});

test('dashboard: the board and detail page show bootstrap rank ranges and their refit count', () => {
  const source = readFileSync(join(ROOT, 'dashboard/app.js'), 'utf8');
  assert.match(source, /rank_low/);
  assert.match(source, /rank_high/);
  assert.match(source, /Rank range/);
  
  assert.match(source, /Rank range #\$\{row\.rank_low\}–#\$\{row\.rank_high\}/);
  assert.match(source, /R\.rank_bootstrap\.refits/);
});

test('dashboard: the model page places held-out AUC beside log loss and Brier', () => {
  const source = readFileSync(join(ROOT, 'dashboard/app.js'), 'utf8');
  assert.match(source, /Held-out Brier/);
  assert.match(source, /Held-out AUC/);
  assert.match(source, /v\.odds\.final_logloss/);
  assert.match(source, /v\.odds\.auc/);
});

test('dashboard: the board cover foregrounds held-out evidence and bootstrap ranges', () => {
  const source = readFileSync(join(ROOT, 'dashboard/app.js'), 'utf8');
  assert.match(source, /["']board-view["']/);
  assert.match(source, /["']strip evidence-strip["']/);
  assert.match(source, /["']Odds AUC\/Brier["']/);
  assert.match(source, /["']Middle half["']/);
  assert.match(source, /walk_forward\.miss_factor/);
  assert.match(source, /walk_forward\.baseline_miss_factor/);
  assert.match(source, /walk_forward\.baseline_brier/);
  assert.match(source, /fixed-seed bootstrap refits/);
});

test('dashboard: the already-trading view is linked from the accounting strip', () => {
  const source = readFileSync(join(ROOT, 'dashboard/app.js'), 'utf8');
  assert.match(source, /function liveView\(\)/);
  assert.match(source, /href: '#\/live'/);
  assert.match(source, /R\.live\.map/);
  assert.match(source, /mcap_to_tvl/);
});

/** A snapshot the gate accepts: peers that already trade, 40 protocols on the watchlist and 80 below its floor. */
function gateSnapshot() {
  const peers = many(12, (i) =>
    protocol(`peer-${i}`, { category: i % 2 === 0 ? 'Dexs' : 'Lending', tvl_usd: 200_000_000 + i * 9_000_000, mcap_usd: 20_000_000 + i * 11_000_000, symbol: `P${i}` }));
  const watch = many(40, (i) => protocol(`w-${i}`, { tvl_usd: 60_000_000 + i * 7_000_000, listed_at: listedAt(200 + i * 9), change_7d: i % 4 === 0 ? null : -3 + i % 9 }));
  const below = many(80, (i) => protocol(`b-${i}`, { category: i % 3 === 0 ? 'Risk Curators' : 'Lending', tvl_usd: 6_000_000 + i * 400_000, listed_at: listedAt(30 + i * 5) }));
  return snapshot([...peers, ...watch, ...below], { watchlist: watch.map((p) => p.slug) });
}

/** A fresh directory, under the system's temporary one, gone once the test that asked for it ends. */
function workDir(t: { after(fn: () => void): void }): string {
  const dir = mkdtempSync(join(tmpdir(), 'token-radar-entry-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** `main.ts` over `input`, writing into `output`. */
function run(input: string, output: string) {
  return spawnSync(process.execPath, [MAIN, '--input', input, '--output', output], { encoding: 'utf8' });
}

/** Every file under `dir` by path relative to it, with its bytes and mode; every directory with its mode. */
function tree(dir: string): { files: Map<string, { bytes: Buffer; mode: number }>; dirs: Map<string, number> } {
  const files = new Map<string, { bytes: Buffer; mode: number }>();
  const dirs = new Map<string, number>();
  const walk = (at: string): void => {
    for (const name of readdirSync(at).sort()) {
      const path = join(at, name);
      const rel = relative(dir, path);
      const mode = statSync(path).mode & 0o777;
      if (statSync(path).isDirectory()) {
        dirs.set(rel, mode);
        walk(path);
      } else {
        files.set(rel, { bytes: readFileSync(path), mode });
      }
    }
  };
  walk(dir);
  return { files, dirs };
}

test('the entry writes the same bytes twice, into a tree anyone can read whatever the umask', async (t) => {
  const work = workDir(t);
  const snapshotPath = join(work, 'snapshot.json');
  writeFileSync(snapshotPath, JSON.stringify(gateSnapshot()));
  const first = join(work, 'run-1');
  const second = join(work, 'run-2');

  // A process that creates files wide open: the modes below have to come from the entry, not the shell.
  const umask = process.umask(0);
  let a: ReturnType<typeof run>;
  let b: ReturnType<typeof run>;
  try {
    a = run(snapshotPath, first);
    b = run(snapshotPath, second);
  } finally {
    process.umask(umask);
  }
  assert.equal(a.status, 0, a.stderr);
  assert.equal(b.status, 0, b.stderr);
  assert.equal(a.stdout, b.stdout);

  const left = tree(first);
  const right = tree(second);
  assert.deepEqual([...left.files.keys()], [...right.files.keys()]);
  for (const [path, file] of left.files) {
    assert.equal(file.bytes.equals(right.files.get(path)!.bytes), true, `${path} differs between the two runs`);
  }
  for (const path of ['board.json', 'data.js', 'dossier.json', 'dashboard/index.html', 'screenshots/board.png']) {
    assert.equal(left.files.has(path), true, `no ${path} in the output`);
    assert.equal(left.files.get(path)!.mode, 0o644, `${path} is ${left.files.get(path)!.mode.toString(8)}`);
  }
  const dossier = JSON.parse(left.files.get('dossier.json')!.bytes.toString('utf8'));
  assert.ok(Buffer.byteLength(dossier.text, 'utf8') < 65_536, 'dossier text must leave room below its cap');
  assert.doesNotMatch(dossier.text, /Cut at/, 'the judge must receive every dashboard source file whole');
  assert.ok(dossier.text.includes(readFileSync(join(ROOT, 'dashboard/model.js'), 'utf8')), 'model.js is cut off');
  assert.equal(left.dirs.get('dashboard'), 0o755);
  assert.equal(left.dirs.get('screenshots'), 0o755);
  assert.equal(statSync(first).mode & 0o777, 0o755, 'the output directory itself');
  assert.equal(statSync(second).mode & 0o777, 0o755);
});

test('the entry builds into a directory that already stands without changing that directory\'s mode', async (t) => {
  const work = workDir(t);
  const snapshotPath = join(work, 'snapshot.json');
  writeFileSync(snapshotPath, JSON.stringify(gateSnapshot()));
  const out = join(work, 'held');
  mkdirSync(out, { mode: 0o750 });
  const result = run(snapshotPath, out);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(statSync(out).mode & 0o777, 0o750);
  assert.equal(statSync(join(out, 'board.json')).mode & 0o777, 0o644);
});

test('a refused build names the reason and writes nothing', async (t) => {
  const work = workDir(t);
  const broken = join(work, 'broken.json');
  writeFileSync(broken, JSON.stringify(snapshot([protocol('a', { tvl_usd: -5 })])));
  const out = join(work, 'refused');
  const result = run(broken, out);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^token radar: snapshot\.json's protocol 0 \(a\): tvl_usd is not zero or more\n$/);
  assert.equal(readdirSync(work).includes('refused'), false);
});

test('a missing snapshot is a usage error, exit 2, and a board under 100 rows is refused before anything is written', async (t) => {
  const work = workDir(t);
  const missing = run(join(work, 'nowhere'), join(work, 'none'));
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /no snapshot at/);

  const small = join(work, 'small.json');
  writeFileSync(small, JSON.stringify(snapshot(many(40, (i) => protocol(`w-${i}`, { tvl_usd: 60_000_000 + i * 1_000_000 })), { watchlist: many(40, (i) => `w-${i}`) })));
  const refused = run(small, join(work, 'small'));
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /under the gate's 100/);
  assert.equal(readdirSync(work).includes('small'), false);
});
