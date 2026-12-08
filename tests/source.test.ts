import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DASHBOARD = new URL('../dashboard/', import.meta.url).pathname;

test('dashboard source stays readable: no line over 160 characters, and the folder stays under 64 KB', () => {
  const files = readdirSync(DASHBOARD).sort();
  let total = 0;
  for (const name of files) {
    total += statSync(join(DASHBOARD, name)).size;
    if (!/\.(js|css)$/.test(name)) continue;
    const lines = readFileSync(join(DASHBOARD, name), 'utf8').split('\n');
    const longest = Math.max(...lines.map((line) => line.length));
    assert.ok(longest <= 160, `${name}: longest line is ${longest} characters, so it was minified again`);
  }
  assert.ok(total < 65_536, `dashboard/ is ${total} bytes, over the 65,536-byte cap`);
});
