// The sealed snapshot's shape, and the one reader that turns its text into that shape or refuses it.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Why a text is not a snapshot this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A non-empty string, or a refusal naming the field. */
function text(value: unknown, field: string, where: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new SnapshotError(`${where}: ${field} is ${JSON.stringify(value)}, not a non-empty string`);
  return value;
}

/** A finite number, null, or DefiLlama's `-` placeholder read as null. */
function numberOrNull(value: unknown, field: string, where: string): number | null {
  if (value === null || value === '-' || value === '') return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new SnapshotError(`${where}: ${field} is ${JSON.stringify(value)}, not a finite number or null`);
  return value;
}

/** A string, null, or DefiLlama's `-` placeholder read as null. */
function stringOrNull(value: unknown, field: string, where: string): string | null {
  if (value === null || value === '-' || value === '') return null;
  if (typeof value !== 'string') throw new SnapshotError(`${where}: ${field} is ${JSON.stringify(value)}, not a string or null`);
  return value;
}

/**
 * The snapshot out of a file's text. Every field is checked where it stands, so a malformed record is
 * refused by name instead of scored as a zero.
 */
export function parseSnapshot(text_: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text_);
  } catch (err) {
    throw new SnapshotError(`snapshot.json is not JSON: ${(err as Error).message}`);
  }
  if (!isRecord(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const as_of = text(raw.as_of, 'as_of', 'snapshot.json');
  if (!DATE.test(as_of)) throw new SnapshotError(`snapshot.json: as_of is ${as_of}, not YYYY-MM-DD`);
  const floor_usd = numberOrNull(raw.floor_usd, 'floor_usd', 'snapshot.json');
  if (floor_usd === null || !Number.isSafeInteger(floor_usd) || floor_usd <= 0) {
    throw new SnapshotError(`snapshot.json: floor_usd is ${JSON.stringify(raw.floor_usd)}, not a positive whole number of dollars`);
  }
  if (!Array.isArray(raw.protocols)) throw new SnapshotError('snapshot.json: protocols is not an array');
  if (!Array.isArray(raw.watchlist) || raw.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json: watchlist is not an array of slugs');
  }

  const seen = new Set<string>();
  const protocols: SnapshotProtocol[] = raw.protocols.map((v, i) => {
    const where = `snapshot.json's protocol ${i}`;
    if (!isRecord(v)) throw new SnapshotError(`${where} is not an object`);
    const slug = text(v.slug, 'slug', where);
    if (/\s/.test(slug)) throw new SnapshotError(`${where}: the slug ${JSON.stringify(slug)} carries whitespace`);
    if (seen.has(slug)) throw new SnapshotError(`${where} repeats the slug ${slug}`);
    seen.add(slug);
    const place = `${where} (${slug})`;
    const tvl_usd = numberOrNull(v.tvl_usd, 'tvl_usd', place);
    if (tvl_usd === null || tvl_usd < 0) throw new SnapshotError(`${place}: tvl_usd is not zero or more`);
    if (!Array.isArray(v.chains)) throw new SnapshotError(`${place}: chains is not an array`);
    const listed_at = stringOrNull(v.listed_at, 'listed_at', place);
    if (listed_at !== null && !DATE.test(listed_at)) throw new SnapshotError(`${place}: listed_at is ${listed_at}, not YYYY-MM-DD or null`);
    return {
      slug,
      name: text(v.name, 'name', place),
      category: stringOrNull(v.category, 'category', place),
      chains: v.chains.map((c, k) => text(c, `chains[${k}]`, place)),
      tvl_usd,
      change_7d: numberOrNull(v.change_7d, 'change_7d', place),
      mcap_usd: numberOrNull(v.mcap_usd, 'mcap_usd', place),
      listed_at,
      gecko_id: stringOrNull(v.gecko_id, 'gecko_id', place),
      symbol: stringOrNull(v.symbol, 'symbol', place),
    };
  });

  return { as_of, source: text(raw.source, 'source', 'snapshot.json'), floor_usd, protocols, watchlist: raw.watchlist as string[] };
}
