import { test } from 'node:test';
import assert from 'node:assert/strict';
import { protocol, snapshot } from './fixtures.ts';
import { parseSnapshot, SnapshotError } from '../lib/snapshot.ts';
import type { Snapshot } from '../lib/snapshot.ts';

/** The snapshot's text with one top-level field replaced. */
function withField(snap: Snapshot, field: string, value: unknown): string {
  return JSON.stringify({ ...snap, [field]: value });
}

/** The snapshot's text with its whole protocol list replaced. */
function withProtocols(protocols: unknown): string {
  return JSON.stringify({ ...snapshot([protocol('a')]), protocols });
}

/** The snapshot's text with one field of protocol `i` replaced. */
function withProtocolField(snap: Snapshot, i: number, field: string, value: unknown): string {
  return JSON.stringify({ ...snap, protocols: snap.protocols.map((p, k) => (k === i ? { ...p, [field]: value } : p)) });
}

/** `text` is refused as a snapshot, by a SnapshotError whose message matches `pattern`. */
function refuses(text: string, pattern: RegExp): void {
  assert.throws(
    () => parseSnapshot(text),
    (err: unknown) => err instanceof SnapshotError && pattern.test(err.message),
    `expected ${text} to be refused with ${pattern}`,
  );
}

test("parseSnapshot: a well-formed text reads into the ten fields, and DefiLlama's `-` and empty placeholders read as null", () => {
  const base = [
    protocol('plain'),
    protocol('placeholder', { category: '-', chains: ['Ethereum', 'Arbitrum'], tvl_usd: 0, change_7d: '-', mcap_usd: '', listed_at: '-', gecko_id: '', symbol: '-' }),
  ];
  const snap = snapshot([...base, { ...protocol('extra'), unknown_field: 'dropped' }], { watchlist: ['plain', 'placeholder'] });
  const parsed = parseSnapshot(JSON.stringify(snap));
  const expected = snapshot(
    [
      protocol('plain'),
      { ...protocol('placeholder'), category: null, chains: ['Ethereum', 'Arbitrum'], tvl_usd: 0, change_7d: null, mcap_usd: null, listed_at: null, gecko_id: null, symbol: null },
      protocol('extra'),
    ],
    { watchlist: ['plain', 'placeholder'] },
  );
  assert.deepEqual(parsed, expected);
  assert.deepEqual(Object.keys(parsed.protocols[0]!).sort(), [
    'category', 'chains', 'change_7d', 'gecko_id', 'listed_at', 'mcap_usd', 'name', 'slug', 'symbol', 'tvl_usd',
  ]);
  assert.equal('unknown_field' in parsed.protocols[2]!, false);
  assert.deepEqual(parsed.protocols[1], {
    slug: 'placeholder',
    name: 'placeholder',
    category: null,
    chains: ['Ethereum', 'Arbitrum'],
    tvl_usd: 0,
    change_7d: null,
    mcap_usd: null,
    listed_at: null,
    gecko_id: null,
    symbol: null,
  });
});

test('parseSnapshot: a snapshot with no protocols is read as one with nothing to score', () => {
  const parsed = parseSnapshot(JSON.stringify(snapshot([], { watchlist: [] })));
  assert.deepEqual(parsed.protocols, []);
  assert.deepEqual(parsed.watchlist, []);
});

test('parseSnapshot: text that is not a JSON object is refused', () => {
  refuses('', /not JSON/);
  refuses('{', /not JSON/);
  refuses('null', /not a JSON object/);
  refuses('[]', /not a JSON object/);
  refuses('"snapshot"', /not a JSON object/);
  refuses('7', /not a JSON object/);
});

test('parseSnapshot: the header is checked where it stands: a date, a positive whole floor, arrays where arrays belong', () => {
  const snap = snapshot([protocol('a')]);
  for (const bad of ['2026-11-14T00:00:00Z', '14/11/2026', '2026-11-14 ', '', 20261114, null, undefined]) {
    refuses(withField(snap, 'as_of', bad), /as_of/);
  }
  for (const bad of [0, -1, 1.5, null, '-', '50000000', undefined, Number.MAX_SAFE_INTEGER + 1]) {
    refuses(withField(snap, 'floor_usd', bad), /floor_usd/);
  }
  for (const bad of [{}, 'x', undefined, null]) {
    refuses(withField(snap, 'protocols', bad), /protocols is not an array/);
  }
  for (const bad of [{}, 'x', undefined, null, ['a', 1], ['a', null]]) {
    refuses(withField(snap, 'watchlist', bad), /watchlist is not an array of slugs/);
  }
  for (const bad of ['', '   ', 5, null, undefined]) {
    refuses(withField(snap, 'source', bad), /source/);
  }
  // The watchlist may name a slug the protocol list does not carry: the board covers what is listed, and is not refused for it.
  assert.deepEqual(parseSnapshot(withField(snap, 'watchlist', ['a', 'not-listed'])).watchlist, ['a', 'not-listed']);
});

test('parseSnapshot: a protocol that is not an object is refused by its place in the list', () => {
  for (const bad of [null, 1, 'a', [], true]) {
    refuses(withProtocols([bad]), /protocol 0 is not an object/);
  }
});

test("parseSnapshot: a protocol's slug and name are non-empty strings, the slug without whitespace and listed once", () => {
  const snap = snapshot([protocol('a'), protocol('b')]);
  for (const bad of ['', '  ', 5, null, undefined, ['a']]) {
    refuses(withProtocolField(snap, 0, 'slug', bad), /protocol 0: slug/);
    refuses(withProtocolField(snap, 0, 'name', bad), /protocol 0 \(a\): name/);
  }
  for (const bad of ['a b', 'a\tb', 'a\nb', ' a', 'a ']) {
    refuses(withProtocolField(snap, 0, 'slug', bad), /carries whitespace/);
  }
  refuses(withProtocolField(snap, 1, 'slug', 'a'), /protocol 1 repeats the slug a/);
});

test("parseSnapshot: a protocol's TVL is zero or more, never negative, missing or a string", () => {
  const snap = snapshot([protocol('a')]);
  for (const bad of [-1, -0.5, null, '-', '', '50000000', undefined, true]) {
    refuses(withProtocolField(snap, 0, 'tvl_usd', bad), /protocol 0 \(a\): tvl_usd/);
  }
  assert.equal(parseSnapshot(withProtocolField(snap, 0, 'tvl_usd', 0)).protocols[0]!.tvl_usd, 0);
  assert.equal(parseSnapshot(withProtocolField(snap, 0, 'tvl_usd', 1234.5)).protocols[0]!.tvl_usd, 1234.5);
});

test("parseSnapshot: a protocol's chains are an array of non-empty strings", () => {
  const snap = snapshot([protocol('a', { chains: ['Ethereum', 'Arbitrum'] })]);
  for (const bad of ['Ethereum', {}, undefined, null]) {
    refuses(withProtocolField(snap, 0, 'chains', bad), /chains is not an array/);
  }
  for (const bad of [[1], [''], [' '], [null], ['Ethereum', 2]]) {
    refuses(withProtocolField(snap, 0, 'chains', bad), /chains\[\d\]/);
  }
  assert.deepEqual(parseSnapshot(withProtocolField(snap, 0, 'chains', [])).protocols[0]!.chains, []);
});

test("parseSnapshot: a listing date is YYYY-MM-DD or null, and a reported change, market cap or token field is a number, a string or null", () => {
  const snap = snapshot([protocol('a')]);
  for (const bad of ['2026/01/01', '20260101', '2026-1-1', '2026-01-01T00:00:00Z', 20260101, true, []]) {
    refuses(withProtocolField(snap, 0, 'listed_at', bad), /listed_at is .*, not /);
  }
  for (const bad of ['5', true, [], {}, undefined]) {
    refuses(withProtocolField(snap, 0, 'change_7d', bad), /change_7d/);
    refuses(withProtocolField(snap, 0, 'mcap_usd', bad), /mcap_usd/);
  }
  for (const field of ['category', 'gecko_id', 'symbol'] as const) {
    for (const bad of [5, true, [], {}]) {
      refuses(withProtocolField(snap, 0, field, bad), new RegExp(`${field} is .* not a string or null`));
    }
    for (const fine of ['x', null, '-', '']) {
      assert.equal(parseSnapshot(withProtocolField(snap, 0, field, fine)).protocols[0]![field], fine === 'x' ? 'x' : null);
    }
  }
});
