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

A protocol gets no price of its own. It gets the price the market already pays for its size, moved by
the protocol's own record, then discounted by the probability that it launches a token at all:

```
value_if_launched = TVL × size_curve × growth
implied           = value_if_launched × launch_odds(age, growth)
```

Every term below was fitted on the snapshot's own priced peers and tested by leave-one-out: each peer
is read with itself removed, and a term stays only if its median absolute log miss is strictly lower.
The flat market multiple (0.2293× of TVL, the median of the 92 peers) is the baseline every value term
had to beat.

**`size_curve` — a log–log line, not one constant.** `market cap = e^9.113 × TVL^0.394`, fitted on the
92 priced peers. At $2.75B TVL the curve reads 0.0173×; at $25M it reads 0.2983×. That shape matters
because the flat multiple splits the difference badly at both ends. It lowered the held-out miss from
×4.63 to ×3.11 and was kept.

**`category` — tested as a shrunk shift on the curve, and rejected.** Each category factor is the
median residual from the curve, pulled toward 1 by three peers' worth of doubt; the page prints both
the raw median and the factor. Applied on top of the curve it raised the held-out miss from ×3.11 to
×3.27, so it is not applied to any row. This is deliberate: category median was the old model's main
term and it loses once size is fitted properly.

**`growth` — how the record moves against the market.** The 7-day change minus the market's median
(−8.23% on this snapshot), at half weight, clamped to −50%..+100%. It lowered the held-out miss from
×3.11 to ×2.99 and was kept. A protocol that held TVL while the median lost 8% is ahead and gets credit;
one that fell twice as far is not rewarded for being large.

**`seasoning` — tested as a separate multiplier, and rejected.** A listing used to earn full weight at
365 days and never less than 50%, but as a multiplier on top of the curve it raised the held-out miss
from ×2.99 to ×3.04, so it is off. Age is not discarded: it enters through the launch odds below, where
it survives its own held-out test.

**Launch odds — the chance the record carries a token.** A separate five-fold held-out logistic fit on
442 records: `logit(p) = 0.1901 + 0.5782 z(log age) − 0.4771 z(growth)`. Age first lowered held-out log
loss from 0.6877 to 0.6474; adding growth lowered it to 0.6350; both were kept (Brier 0.220; held-out
AUC 0.7004; 55.2% of records carry a token). Every row's printed value is its value-if-launched multiplied
by that prior, so TVL, 7-day growth and listing age all move every row's number.

**The result, stated plainly.** The final value chain misses by ×2.99 on the 92 priced peers, and its
printed band holds 49% of actual caps. That is worse than ×2: read each value as a rough prior, not a
price, and read the band as the honest part. The model page prints the kept and rejected terms side by
side, the flat baseline, the odds log loss, Brier and AUC, and the final miss, so none of this is buried.

The **middle half** of a row's held-out residuals is its band in dollars, `value_low_usd`..
`value_high_usd`; it is not widened to hold the reading, and every end is a whole dollar. A record
reporting a market cap of zero or less is a gap in the data, not a valuation, so it is not a peer.

**Rank ranges** are the 5th–95th percentiles over 200 fixed-seed bootstrap refits. Each refit resamples
the priced peers with replacement, refits the size curve and reranks the same rows. The board and detail
page show that range beside the point rank; it describes peer-sampling uncertainty, not a confidence
interval for the eventual token price.

Two further checks the model makes explicit rather than hiding:

- **TVL twins.** 23 rows share their TVL with another row to within a tenth of a per cent (Circle Gateway
  and Reti Pooling sit 0.086% apart). One position may be counted twice upstream; the board keeps both
  rows and tags them, so the value is read once, knowingly.
- **The floor is not a cutoff.** The watchlist starts at $50M TVL. The board ranks every pre-token
  protocol the rule keeps — 198 of them: the 40 watchlist slugs, 138 more under the floor, and 20 above
  it that the list does not name — and tags the under-floor ones. The list bounds the watchlist, not
  what an analyst can see.

`model_version` is `peer-radar-2`. Every intermediate figure — the size-curve multiple, category factor,
growth multiplier, seasoning, launch odds, value-if-launched and the held-out residual band — is
written into each row's `model` object and shown on the row's page, so the board can be reproduced from
the model and the snapshot alone.

## What this is not

The score has no outcome variable. The snapshot never shows a pre-token protocol after it launches, so
"what a token would be worth" is a hypothesis tested only against peers that already trade — not a
measurement, and the page says so on every row. Two limits follow and are worth stating plainly: the
chain misses by ×2.99, so the numbers are priors rather than prices; and size still leads the ranking
(Spearman 0.84 between rank and TVL), with growth and launch odds reordering the edges rather than
overturning the top. The board is a triage: it says which records are large, moving and old enough to
look at, and what the market pays for that kind of record. It does not say which one launches, or at
what price.

`tests/` covers the reader, the model, the farm plans and the gate checks (`node --test tests/`).
`tests/entry.test.ts` runs the entry as the scorer does — twice, on one fixture, under a zero umask —
and compares every output file byte for byte. `scripts/repro.mjs` is the same check against any
snapshot, printed as a sha256 manifest: on the sealed one, ten files, the same bytes in both runs.

## The farm plan

Each row carries eight steps: six built from that protocol's own record — what to do in its category,
where (its chains, in order), with how much (a position scaled to its TVL), for how long (its age), at
what gas (that chain's cost) — and two the same on every row, open a wallet that holds only this farm and
keep a log of it. The steps name the real path (the vault or strategy, the weekly qualifying action, the
claim from the protocol's own site) rather than "provide liquidity"; they do not name a contract address,
because the snapshot carries none.

The expected drop is pro rata: `(deposit / protocol TVL) × airdrop pool`, where the pool is assumed to be
5% of implied value. There is no fixed wallet count or equal split, multiplier, or time weighting; gas and
the 5% annual capital cost are subtracted separately. The detail page prints the formula, inputs and
assumptions beside the verdict.

## The page

Four views over one board, each a hash route so a screenshot names the state it shows:

- `#/board` — the ranked rows, filterable by watchlist, floor, age and twins, searchable, sortable
- `#/detail/<slug>` — one protocol: the arithmetic line by line, the record itself, and the farm plan
- `#/model` — the held-out tests: the size curve versus a flat multiple, kept and rejected terms, the launch odds, and who has no token by age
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
