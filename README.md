# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Catopish/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Catopish/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A ranked board of protocols that have no token yet, scored by what their record says a token would be
worth — and a farm plan for each one, so a row can be acted on rather than admired.

## Run it

```sh
node main.ts --input /input/snapshot.json --output /output
```

One command reads the sealed snapshot and writes everything the judge opens. Node 22.18 or later. No
dependencies, no build step: the `.ts` files run as they are, and the page reads one plain `data.js`
beside it.

## What it writes

| file | what it is |
| --- | --- |
| `board.json` | the ranked board: one row per pre-token protocol, ranks 1..N, a value that never rises as the rank climbs, and the band it sits in |
| `data.js` | the same board plus the calibration behind it, as the page's only input |
| `dashboard/` | the page: `index.html`, `app.css`, `app.js`, under 64 KB of source |
| `screenshots/` | four states of that page, 1440×900 |
| `dossier.json` | the dossier: the page's source as text, and the screenshots |

Before writing, `main.ts` runs every gate the sealed scorer runs — rank continuity, descending
integers, farm steps of 3 to 12, watchlist coverage, screenshot shape and size, the text and dossier
byte budgets, and no network in the page — and refuses with the reason instead of shipping a bad build.

## The model

A protocol gets no price of its own. It gets the price the market already pays for its kind, then that
price is moved by the protocol's own evidence:

```
implied = TVL × multiple × growth × seasoning
```

**`multiple` — what the market pays per dollar of TVL.** Take every token-bearing protocol in the
snapshot, compute market cap / TVL, and take the median within the protocol's category — 101 peers
across the 11 of the snapshot's 53 categories that clear the three-peer bar. A category with fewer than
three peers is too thin to read alone, so its median is weighed against the whole market's and held
within 5× of it. This is the only figure a protocol inherits from others, and the page prints each
category's median beside the multiple it actually used, so any row's number can be recomputed by hand.

The **middle half** of those peers — their lower and upper quartile — sits beside the median, and every
row carries that band run through its own chain, as `value_low_usd`..`value_high_usd` in `board.json`.
It is the one place the model states how much the reading depends on which peers it was read against:
across this snapshot the middle half of a category spans 0.03× to 1.00× of TVL, an order of magnitude,
which is why the median is the level a row is read at and no single peer's multiple is.

**`growth` — how the record is moving against the market.** The 7-day change minus the market's median
7-day change (−8.2% on this snapshot), at half weight, clamped to −50%..+100%. A protocol that held
its TVL while the median lost 8% is ahead, and gets credit for it; one that fell twice as far is not
rewarded for being large.

**`seasoning` — how much of the record there is to trust.** A listing earns full weight at 365 days and
never less than 50%. This is a haircut on young listings, not a premium for old ones, because the
snapshot shows no premium to pay: market cap per dollar of TVL does not rise with age (median 0.17 for
listings over two years, 0.36 for the one-to-two-year cohort, 0.07 for the three token-bearing listings
under six months), and the newest records are the most volatile (median |7-day change| 14.4% under six
months against 10.1% over two years). Age is evidence of a live record, so it can earn back the
haircut; it is not itself a reason to pay more.

Two further checks the model makes explicit rather than hiding:

- **TVL twins.** 23 rows share their TVL with another row to within a tenth of a per cent (Steakhouse
  Financial and Sentora Curator sit 0.13% apart). One position may be counted twice upstream; the board
  keeps both rows and tags them, so the value is read once, knowingly.
- **The floor is not a cutoff.** The watchlist starts at $50M TVL; the board ranks every pre-token
  protocol the rule keeps, including the 158 under that floor, and tags them. The list bounds the
  watchlist, not what an analyst can see.

`model_version` is `peer-radar-1`. Every intermediate figure — the category median, the multiple read,
the middle half, the growth multiple, the seasoning — is written into `board.json` and shown on each
row's page, so the board can be reproduced from the model and the snapshot alone.

`tests/` covers the reader, the model, the farm plans and the gate checks (53 tests, `node --test
tests/`). `tests/entry.test.ts` runs the entry as the scorer does — twice, on one fixture, under a zero
umask — and compares every output file byte for byte. `scripts/repro.mjs` is the same check against any
snapshot, printed as a sha256 manifest: on the sealed one, ten files, the same bytes in both runs.

## The farm plan

Each row carries 3 to 12 steps built from that protocol's own record: what to do, where (its chains),
with how much (scaled to its TVL), for how long (its age), and what it costs in gas and time. The
steps name the real path — deposit into the vault's own contract, claim, verify the position, watch the
exit — rather than generic advice like "provide liquidity".

## The page

Four views over one board, each a hash route so a screenshot names the state it shows:

- `#/board` — the ranked rows, filterable by watchlist, floor, age and twins, searchable, sortable
- `#/detail/<slug>` — one protocol: the arithmetic line by line, the record itself, and the farm plan
- `#/model` — the calibration: multiples by category, the formula, who has no token by age
- `#/live`, `#/set-aside` — the two sets the board keeps apart: tokens that already trade, and records
  the rule refuses, with the reason

Read from disk, no network, no framework.

## This repo

- `main.ts` — the entry point and the gate checks
- `lib/snapshot.ts` — the strict reader: a snapshot that does not match its own shape is refused, not
  guessed at
- `lib/model.ts` — calibration, the formula, the board
- `lib/farm.ts` — farm plans from the record alone
- `lib/output.ts` — `board.json`, `data.js`, and the checks each must pass
- `dashboard/` — the page
- `scripts/repro.mjs` — two runs on one snapshot, compared byte for byte, with a sha256 manifest
- `tests/` — the reader, the model, the farm plans, the gate, and the entry run as the scorer runs it
- `vendor/makefun-board.ts` — the kit's dossier builder, copied byte for byte

MIT.
