# Token Radar

A ranked board of protocols that have no token yet, scored by what their record says a token would be
worth — and a farm plan for each one, so a row can be acted on rather than admired.

One command reads the sealed snapshot and writes everything the judge opens:

```sh
node main.ts --input /input/snapshot.json --output /output
```

Node 22.18 or later. No dependencies, no build step: the `.ts` files run as they are, and the page reads
one plain `data.js` beside it.

## What it writes

| file | what it is |
| --- | --- |
| `board.json` | the ranked board: one row per pre-token protocol, ranks 1..N, strictly descending value |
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
across 33 categories. A category with fewer than three peers is too thin to read alone, so its median
is weighed against the whole market's and held within 2× of it. This is the only figure a protocol
inherits from others, and the page prints each category's median beside the multiple it actually used,
so any row's number can be recomputed by hand.

**`growth` — how the record is moving against the market.** The 7-day change minus the market's median
7-day change (−8.2% on this snapshot), at half weight, clamped to −50%..+100%. A protocol that held
its TVL while the median lost 8% is ahead, and gets credit for it; one that fell twice as far is not
rewarded for being large.

**`seasoning` — how much of the record there is to trust.** A listing earns full weight at 365 days and
never less than 60%. This is a haircut on young listings, not a premium for old ones, because the
snapshot shows no premium to pay: market cap per dollar of TVL is no higher for older listings (median
0.19 for those over two years, 0.36 for the one-year cohort, 0.07 for the three token-bearing listings
under six months), while the oldest rows move *more* week to week than the newest (median |7-day change|
10.1% for listings over two years against 6.6% under six months). Age is evidence of a live record, so
it can earn back the haircut; it is not itself a reason to pay more.

Two further checks the model makes explicit rather than hiding:

- **TVL twins.** 23 rows share their TVL with another row to within a tenth of a per cent (Steakhouse
  Financial and Sentora Curator sit 0.13% apart). One position may be counted twice upstream; the board
  keeps both rows and tags them, so the value is read once, knowingly.
- **The floor is not a cutoff.** The watchlist starts at $50M TVL; the board ranks every pre-token
  protocol the rule keeps, including the 158 under that floor, and tags them. The list bounds the
  watchlist, not what an analyst can see.

`model_version` is `peer-radar-1`. Every intermediate figure — the category median, the multiple read,
the growth multiple, the seasoning — is written into `board.json` and shown on each row's page, so the
board can be reproduced from the model and the snapshot alone. `tests/` covers the model, the farm
plans and the gate checks (35 tests, `node --test tests/`).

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
- `tests/` — the model, the farm plans, the gate (`node --test tests/`)
- `vendor/makefun-board.ts` — the kit's dossier builder, copied byte for byte

MIT.
