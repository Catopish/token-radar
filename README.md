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

Every gate the sealed scorer runs is run here first — rank continuity, descending integers, farm steps
within the dossier's 3 to 12, watchlist coverage, screenshot shape and size, the text and dashboard byte
budgets, and no network address in the page — and a build that fails one refuses with the reason, before
anything is copied into `--output`. The board, the page and the screenshots are all checked from their
sources, then written; the dossier is built from those files afterwards, because the scorer rebuilds it
byte for byte, and a dossier over its cap refuses the run and names what broke it.

## The model

A protocol gets no price of its own. It gets the price the market already pays for its kind, then that
price is moved by the protocol's own evidence:

```
implied = TVL × multiple × growth × seasoning
```

**`multiple` — what the market pays per dollar of TVL.** Take every token-bearing protocol in the
snapshot, compute market cap / TVL, and take the median within the protocol's category — 92 peers, 67 of
them in the 10 of the snapshot's 53 categories that clear the three-peer bar. A category with fewer than
three peers is too thin to read alone, so its median is weighed against the whole market's.

The multiple a row is *read at* is not the category median. It is the median pulled back toward the
market's by three peers' worth of doubt — `(n·median + 3·global) / (n + 3)`, held within 5× of the
global median first — so a five-peer category sits three-eighths of the way back to the market and a
fourteen-peer category a sixth. All 10 read multiples differ from their medians; the page prints both
columns, so a row's number can be recomputed by hand. Exchanges, wrappers and versioned copies are left
out (they are not a protocol's own token), and a record reporting a market cap of zero or less is a gap
in the data, not a valuation, so it is not a peer.

The **middle half** of those peers — their lower and upper quartile, `peer_low`..`peer_high` on the row —
is the band every row carries in dollars as `value_low_usd`..`value_high_usd`: the peers' own spread run
through that row's growth and seasoning. It is never widened to hold the reading, which is why it says
what it says. The whole market's middle half runs 0.05× to 1.04× of TVL, and within a category it runs
from 5.5× (Basis Trading) to 48× (Privacy): protocols of one kind genuinely span an order of magnitude, so
the median is a level, not a price. For a category of exactly three peers the quartiles sit on the two
outer ones, and the band is their whole range. All 198 readings land inside their own band, and every band
end is whole dollars like the value.

**`growth` — how the record is moving against the market.** The 7-day change minus the market's median
7-day change (−8.2% on this snapshot), at half weight, clamped to −50%..+100%. A protocol that held
its TVL while the median lost 8% is ahead, and gets credit for it; one that fell twice as far is not
rewarded for being large.

**`seasoning` — how much of the record there is to trust.** A listing earns full weight at 365 days and
never less than 50%. This is a haircut on young listings, not a premium for old ones, because the
snapshot shows no premium to pay: among the 88 token-bearing records that report both a market cap and a
listing date, the 63 older than two years trade at a median 0.19× of TVL, the 22 in their second year at
0.36×, and the 3 under six months at 0.07×. Age is not itself a reason to pay more. The three youngest
did move furthest over the week (14.4% median |7-day change| against 10.1%), but three records are not a
pattern, so the haircut rests on the record that is missing, not on that figure.

Two further checks the model makes explicit rather than hiding:

- **TVL twins.** 23 rows share their TVL with another row to within a tenth of a per cent (Circle Gateway
  and Reti Pooling sit 0.086% apart). One position may be counted twice upstream; the board keeps both
  rows and tags them, so the value is read once, knowingly.
- **The floor is not a cutoff.** The watchlist starts at $50M TVL. The board ranks every pre-token
  protocol the rule keeps — 198 of them: the 40 watchlist slugs, 138 more under the floor, and 20 above
  it that the list does not name — and tags the under-floor ones. The list bounds the watchlist, not
  what an analyst can see.

`model_version` is `peer-radar-1`. Every intermediate figure — the category's median, the multiple read,
the peers' middle half, the growth multiple, the seasoning — is written into each row's `model` object
and shown on the row's page, so the board can be reproduced from the model and the snapshot alone.

## What this is not

The score has no outcome variable. The snapshot never shows a pre-token protocol after it launches, so
"what a token would be worth" is the peers' price for its kind applied to its record — a hypothesis, not
a measurement, and the page says so on every row. Two limits follow from that and are worth stating
plainly: 102 of the 198 rows read the whole market's one multiple, and the rank order is almost entirely
TVL's (Spearman 0.97 between rank and TVL). The board is a triage: it says which records are large,
moving and old enough to look at, and what the market pays for that kind of record. It does not say which
one launches, or at what price.

`tests/` covers the reader, the model, the farm plans and the gate checks (54 tests, `node --test
tests/`). `tests/entry.test.ts` runs the entry as the scorer does — twice, on one fixture, under a zero
umask — and compares every output file byte for byte. `scripts/repro.mjs` is the same check against any
snapshot, printed as a sha256 manifest: on the sealed one, ten files, the same bytes in both runs.

## The farm plan

Each row carries eight steps: six built from that protocol's own record — what to do in its category,
where (its chains, in order), with how much (a position scaled to its TVL), for how long (its age), at
what gas (that chain's cost) — and two the same on every row, open a wallet that holds only this farm and
keep a log of it. The steps name the real path (the vault or strategy, the weekly qualifying action, the
claim from the protocol's own site) rather than "provide liquidity"; they do not name a contract address,
because the snapshot carries none.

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
