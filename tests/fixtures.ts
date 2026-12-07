// Small hand-made snapshots for the tests: every value here is chosen by the test that uses it,
// so no test depends on the sealed competition data.
import type { Snapshot, SnapshotProtocol } from '../lib/snapshot.ts';

type Overrides = Partial<SnapshotProtocol>;

/** One protocol with every field the sealed input carries; `overrides` replace the defaults. */
export function protocol(slug: string, overrides: Overrides = {}): SnapshotProtocol {
  return {
    slug,
    name: slug,
    category: 'Lending',
    chains: ['Ethereum'],
    tvl_usd: 50_000_000,
    change_7d: -5,
    mcap_usd: null,
    listed_at: '2025-01-01',
    gecko_id: null,
    symbol: null,
    ...overrides,
  };
}

/** A whole snapshot over `protocols`, with the watchlist empty unless given. */
export function snapshot(protocols: SnapshotProtocol[], extra: Partial<Snapshot> = {}): Snapshot {
  return {
    as_of: '2026-11-14',
    source: 'test fixture',
    floor_usd: 50_000_000,
    protocols,
    watchlist: [],
    ...extra,
  };
}

/** `count` protocols named `<prefix>-<i>`, each built by `make(i)`. */
export function many(count: number, make: (i: number) => SnapshotProtocol): SnapshotProtocol[] {
  return Array.from({ length: count }, (_, i) => make(i));
}

/** A protocol listed `age` days before the fixture's as_of date. */
export function listedAt(age: number): string {
  return new Date(Date.parse('2026-11-14T00:00:00Z') - age * 86_400_000).toISOString().slice(0, 10);
}

/** The raw JSON text of a snapshot, as a file would hold it. */
export function snapshotJson(snap: Snapshot): string {
  return JSON.stringify(snap);
}
