// The token radar's entry point.
//
// Reads the sealed snapshot, scores every pre-token protocol with lib/model.ts, writes the ranked board
// to board.json and the page's data to data.js, copies dashboard/ and screenshots/ beside them, and
// writes the dossier the judge reads. Every gate the sealed scorer applies to these files is checked
// here first, so a bad build fails in this terminal with the reason instead of on the scorer's row.
//
//   node main.ts --input ../input/snapshot.json --output out
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input /input
//
// Node 22.18 or later, standard library only: the .ts files run as they are, no build step.

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SnapshotError, parseSnapshot } from './lib/snapshot.ts';
import type { Snapshot } from './lib/snapshot.ts';
import { MODEL_VERSION, buildRadar } from './lib/model.ts';
import { boardFile, boardIssue, dataScript } from './lib/output.ts';
import { DossierError, buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The dossier's text budget: the dashboard's source, every file whole while it all fits here. */
const TEXT_MAX_BYTES = 65_536;

/** The screenshot caps: four images at most, each under half a mebibyte, and the shape the judge sees. */
const SHOT_CAPS = { max: 4, max_bytes: 524_288, long_side: 1440, short_side: 800 };

/** The dashboard's caps, and the dossier's own ceiling: 1.5 MiB, of which the screenshots are the bulk. */
const DASH_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const DOSSIER_CAP = 1_572_864;

/** `--name <value>` or `--name=<value>` out of the arguments, else the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const inline = process.argv.find((a) => a.startsWith(`--${name}=`));
  return inline === undefined ? fallback : inline.slice(name.length + 3);
}

/** Refuse the build with one reason, never a partly written /output. */
function fail(problem: string): never {
  process.stderr.write(`token radar: ${problem}\n`);
  process.exit(1);
}

/** The output's modes, set from creation: files 0644 and directories 0755 whatever the shell's umask, so
 * the page and its images are readable by whoever serves them. */
const FILE_MODE = 0o644;
const DIR_MODE = 0o755;

/** `path` and every missing directory above it, each made and set at DIR_MODE; one that already stands is left as its owner set it. */
function makeDir(path: string): void {
  const missing: string[] = [];
  for (let at = path; !existsSync(at); at = dirname(at)) missing.unshift(at);
  for (const each of missing) {
    mkdirSync(each, { mode: DIR_MODE });
    chmodSync(each, DIR_MODE);
  }
}

/** A file written at FILE_MODE. */
function writeAt(path: string, data: string | Buffer): void {
  writeFileSync(path, data, { mode: FILE_MODE });
  chmodSync(path, FILE_MODE);
}

/** A file copied at FILE_MODE. */
function copyAt(from: string, to: string): void {
  copyFileSync(from, to);
  chmodSync(to, FILE_MODE);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

// The snapshot, the board, and the gate's reading of the board, before anything is written.
/** The snapshot, or the one reason it is not a snapshot: a refusal, never a stack trace. */
function readSnapshot(path: string): Snapshot {
  try {
    return parseSnapshot(readFileSync(path, 'utf8'));
  } catch (err) {
    if (err instanceof SnapshotError) fail(err.message);
    throw err;
  }
}

const snapshot = readSnapshot(inputFile);
const radar = buildRadar(snapshot);
const issue = boardIssue(radar.board, snapshot);
if (issue !== null) fail(`the model wrote a board the gate refuses: ${issue}`);

makeDir(out);

/** Every regular file in `dir`, dotfiles skipped. */
function listFiles(dir: string): string[] {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  return readdirSync(dir).filter((name) => !name.startsWith('.') && statSync(join(dir, name)).isFile()).sort();
}

/** Those files, copied into `to`; the names it copied. */
function copyFiles(from: string, to: string): string[] {
  const names = listFiles(from);
  makeDir(to);
  for (const name of names) copyAt(join(from, name), join(to, name));
  return names;
}

// The page: its three source files, and no address a browser would have to fetch. Checked before it is
// copied, so a page that fails a rule never reaches the output directory.
const dashboard = listFiles(join(here, 'dashboard'));
if (!dashboard.includes('index.html')) fail('dashboard/ holds no index.html');
if (!dashboard.some((n) => n.endsWith('.css')) || !dashboard.some((n) => n.endsWith('.js'))) {
  fail('dashboard/ needs at least one .css and one .js file beside index.html');
}
for (const name of dashboard) {
  if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) fail(`dashboard/${name}: a file's name is letters, digits and . _ -, 1 to 128 characters`);
  const text = readFileSync(join(here, 'dashboard', name), 'utf8');
  if (/\bhttps?:\/\//.test(text)) fail(`dashboard/${name} names a network address: the page has to work from disk alone`);
}

// The screenshots: three views of the page, each a whole PNG within the judge's caps.
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** A PNG's pixel size, read from its IHDR chunk; null when the bytes are not a whole PNG. */
function pngSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 24 || bytes.readUInt32BE(0) !== 0x89504e47 || bytes.readUInt32BE(4) !== 0x0d0a1a0a) return null;
  if (bytes.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

const shots = listFiles(join(here, 'screenshots'));
if (shots.length < 3) fail(`screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`);
if (shots.length > SHOT_CAPS.max) fail(`screenshots/ holds ${shots.length} images, over the ${SHOT_CAPS.max} a dossier keeps`);
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
  const bytes = readFileSync(join(here, 'screenshots', name));
  if (bytes.length > SHOT_CAPS.max_bytes) fail(`screenshots/${name} is ${bytes.length} bytes, over the ${SHOT_CAPS.max_bytes} a dossier reads`);
  const size = pngSize(bytes);
  if (size === null) {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) fail(`screenshots/${name} is neither a whole PNG nor a JPEG`);
    continue;
  }
  const long = Math.max(size.width, size.height);
  const short = Math.min(size.width, size.height);
  if (long > SHOT_CAPS.long_side || short < SHOT_CAPS.short_side) {
    fail(`screenshots/${name} is ${size.width}x${size.height}: the long side is at most ${SHOT_CAPS.long_side} and the short side at least ${SHOT_CAPS.short_side}`);
  }
}

// Every input has now passed its checks: the first byte reaches the output directory here.
writeAt(join(out, 'board.json'), `${JSON.stringify(boardFile(radar.board, snapshot, radar.model), null, 1)}\n`);
writeAt(join(out, 'data.js'), dataScript(radar, snapshot, radar.model));
copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));

// The dossier last, from the files just written: the scorer rebuilds it and compares bytes. A dossier over
// its cap refuses the run, and says so, after the rest of the output stands.
let dossier: Buffer;
try {
  dossier = buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: { max: SHOT_CAPS.max, max_bytes: SHOT_CAPS.max_bytes }, dashboard: DASH_CAPS });
} catch (err) {
  if (err instanceof DossierError) fail(err.message);
  throw err;
}
if (dossier.length > DOSSIER_CAP) fail(`the dossier is ${dossier.length} bytes, over the ${DOSSIER_CAP} a dossier may be`);
const dossierText = JSON.parse(Buffer.from(dossier).toString('utf8')).text as string;
if (Buffer.byteLength(dossierText, 'utf8') >= TEXT_MAX_BYTES || dossierText.includes('Cut at')) {
  fail('the dossier text is capped or cut; shorten dashboard/ so every source file reaches the judge whole');
}
writeAt(join(out, 'dossier.json'), dossier);

const onList = radar.board.filter((r) => r.on_watchlist).length;
// The floor is $50M of TVL, not "everything the watchlist does not name": twenty rows clear it and stay off the list.
const under = radar.board.filter((r) => r.tvl_usd < snapshot.floor_usd).length;
const offListAbove = radar.board.length - onList - under;
const twin = radar.board.filter((r) => r.tvl_twins.length > 0).length;
process.stdout.write(
  `token radar ${MODEL_VERSION}: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ` +
    `${radar.board.length} on the board (${onList} from the watchlist, ${under} under the $${Math.round(snapshot.floor_usd / 1e6)}M floor, ` +
    `${offListAbove} above it and off the list), ` +
    `${radar.live.length} already trading, ${radar.setAside.length} set aside, ${twin} carrying a TVL twin\n` +
    `token radar: wrote board.json, data.js, dashboard/ (${dashboard.length} files), screenshots/ (${shots.length} images, ` +
    `${Math.round(shots.reduce((n, s) => n + statSync(join(out, 'screenshots', s)).size, 0) / 1024)} KiB) and dossier.json (${Math.round(dossier.length / 1024)} KiB)\n`,
);
