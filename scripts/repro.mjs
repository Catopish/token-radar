#!/usr/bin/env node
// Two runs of the entry on one snapshot, compared file for file and byte for byte, with a sha256
// manifest of what they wrote. The grader rebuilds the output from the same data twice and wants the
// same bytes: this is that check, run here before it is run there.
//
//   node scripts/repro.mjs <snapshot.json|directory> [work-dir]
//
// Each run writes into a fresh directory of its own, under <work-dir> or the system's temporary
// directory. The script prints one line per output file, its sha256, its size and its path, then the
// comparison; it exits 1 on any difference and leaves both runs in place to look at.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [input, work] = process.argv.slice(2);
if (input === undefined) {
  process.stderr.write('usage: node scripts/repro.mjs <snapshot.json|directory> [work-dir]\n');
  process.exit(2);
}

/** Every file under `dir`, by path relative to it: its sha256 and its size in bytes. */
function manifest(dir) {
  const found = new Map();
  const walk = (at, prefix = '') => {
    for (const name of readdirSync(at).sort()) {
      const path = join(at, name);
      const rel = prefix + name;
      if (statSync(path).isDirectory()) {
        walk(path, `${rel}/`);
        continue;
      }
      const bytes = readFileSync(path);
      found.set(rel, { sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length });
    }
  };
  walk(dir);
  return found;
}

const base = mkdtempSync(join(work === undefined ? tmpdir() : resolve(work), 'token-radar-repro-'));
const runs = [];
for (const n of [1, 2]) {
  const out = join(base, `run-${n}`);
  const result = spawnSync(process.execPath, [join(root, 'main.ts'), '--input', resolve(input), '--output', out], { encoding: 'utf8' });
  if (result.status !== 0) {
    process.stderr.write(`run ${n} failed (exit ${result.status}):\n${result.stderr}`);
    process.exit(1);
  }
  if (n === 1) process.stdout.write(result.stdout);
  runs.push({ out, manifest: manifest(out) });
}

const [a, b] = runs;
const paths = [...a.manifest.keys()].sort();
for (const path of paths) {
  const { sha256, size } = a.manifest.get(path);
  process.stdout.write(`${sha256}  ${String(size).padStart(9)}  ${path}\n`);
}

const onlyA = paths.filter((p) => !b.manifest.has(p));
const onlyB = [...b.manifest.keys()].filter((p) => !a.manifest.has(p)).sort();
const differing = paths.filter((p) => b.manifest.has(p) && b.manifest.get(p).sha256 !== a.manifest.get(p).sha256);
process.stdout.write(`\n${base}\n`);
if (onlyA.length === 0 && onlyB.length === 0 && differing.length === 0) {
  process.stdout.write(`reproducible: ${paths.length} files, the same bytes in both runs\n`);
  process.exit(0);
}
for (const path of onlyA) process.stderr.write(`only in run-1: ${path}\n`);
for (const path of onlyB) process.stderr.write(`only in run-2: ${path}\n`);
for (const path of differing) process.stderr.write(`differs: ${path}\n`);
process.stderr.write(`not reproducible: ${onlyA.length + onlyB.length + differing.length} differences\n`);
process.exit(1);
