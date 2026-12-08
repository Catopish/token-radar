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
value_if_launched = e^9.113 × TVL^0.394 × growth × seasoning
implied           = value_if_launched × launch_odds(age, growth, log TVL, category, parent)
```

Every value term was fitted on the snapshot's 92 priced peers and tested by leave-one-out: each peer is
read with itself removed, and a term stays only if its median absolute log miss is strictly lower. The
flat baseline is ×5.12; the fitted size curve is ×3.20; the final chain misses by **×3.10**.

- **Size (kept).** A log–log line, `cap = e^9.113 × TVL^0.394`, instead of one constant. It reads 0.0173×
  at $2.75B TVL and 0.2983× at $25M, which is why it beats the flat multiple at both ends.
- **Robust Huber fit (rejected).** Down-weighting wild priced peers raised the miss from ×3.13 to ×3.29,
  so the ordinary least-squares curve is used.
- **Category (rejected).** A shrunk category shift on top of the curve raised the miss from ×3.20 to
  ×3.42, so no row gets a category adjustment. The page still prints each category's raw median and
  shrunk factor.
- **Growth (kept).** The 7-day change minus the market median (−8.23% on this snapshot), at half weight,
  clamped to −50%..+100%. It lowered the miss from ×3.20 to ×3.13.
- **Seasoning (kept).** A listing-age multiplier lowered the miss from ×3.13 to ×3.10, so age moves both
  seasoning and the launch odds.
- **Growth placebo (rejected).** Substituting another peer's growth raised the miss from ×3.10 to ×3.28,
  as it should if the growth signal is the protocol's own.
- **2-fold check.** The priced peers split deterministically by position, each half priced without it:
  miss ×3.49, band coverage 51.1%. The leave-one-out band holds **51.1%** of actual caps against a
  stated middle half of 50%.

**Launch odds** are a separate five-fold held-out logistic fit on 442 records, 55.2% of which carry a
token:

```
logit(p) = 0.4327
         + 0.4583 z(log age)
         − 0.5365 z(growth)
         + 0.3876 z(log TVL)
         + 0.9380 z(category offset)
         + 2.4120 z(parent record)
```

Held-out log loss is **0.6213** against the 0.6877 base rate; Brier **0.2135**; AUC **0.7096**. Age,
growth, log TVL, category and the parent-record flag were each kept because each lowered held-out log
loss. Chain count was tested and rejected (0.6270 vs 0.6261). The **off-watchlist flag was tested and
rejected as leakage**: the watchlist rule removes every protocol that records a token, so above the
floor, being off the list nearly means carrying one. Its held-out log loss falls to 0.5292 for that
reason, not because it is a protocol signal; it is not an input to any row.

Two further checks the model makes explicit rather than hiding:

- **Rank ranges.** Each row prints the 5th–95th percentile rank over 200 fixed-seed bootstrap refits of
  the size curve. It describes peer-sampling uncertainty, not a confidence interval for a token price.
- **TVL twins.** 23 rows share their TVL with another row to within a tenth of a per cent. Both stay on
  the board and are tagged, so the value is read once, knowingly.
- **The floor is not a cutoff.** The watchlist starts at $50M TVL. The board ranks 198 pre-token
  protocols: the 40 watchlist slugs, 138 more under the floor, and 20 above it that the list does not
  name.

`model_version` is `peer-radar-3`. Every intermediate figure — the size-curve multiple, category factor,
growth multiplier, seasoning, launch odds, value-if-launched and the held-out residual band — is written
into each row's `model` object and shown on the row's page, so the board can be reproduced from the model
and the snapshot alone.

## What this is not

The score has no outcome variable. The snapshot never shows a pre-token protocol after it launches, so
"what a token would be worth" is a hypothesis tested only against peers that already trade — not a
measurement, and the page says so on every row. Two limits follow and are worth stating plainly: the
chain misses by ×3.10, so the numbers are priors rather than prices; and size still leads the ranking,
with growth, seasoning and launch odds reordering the edges rather than overturning the top. The board is a triage: it says which records are large, moving and old enough to
look at, and what the market pays for that kind of record. It does not say which one launches, or at
what price.

`tests/` covers the reader, the model, the farm plans and the gate checks (`node --test tests/`).
`tests/entry.test.ts` runs the entry as the scorer does — twice, on one fixture, under a zero umask —
and compares every output file byte for byte. `scripts/repro.mjs` is the same check against any
snapshot, printed as a sha256 manifest: on the sealed one, eleven files, the same bytes in both runs.

## The farm plan

Each row carries eight steps: six built from that protocol's own record — what to do in its category,
where (its chains, in order), for how long (its age), at what gas (its cheapest chain) — and two the same
on every row, open a wallet that holds only this farm and keep a log of it. The steps name the real path (the vault or strategy, the weekly qualifying action, the
claim from the protocol's own site) rather than "provide liquidity"; they do not name a contract address,
because the snapshot carries none.

The expected drop is pro rata: `(deposit / protocol TVL) × airdrop pool`, where the pool is assumed to be
5% of implied value. One plan deposit is used for every row — **$10,000**, the reader's budget, not a
percentage of TVL. Gas is charged on the protocol's cheapest chain and capital costs 5% a year over the
hold; the net is judged against a 5% risk-free carry and a **$25/hour** floor for hands-on time. Verdicts
fall where they fall on this snapshot: **0 farm now, 3 marginal, 195 skip**. A skip still prints its
break-even drop share and deposit, so the row says how far the assumptions would have to move to pay.
The detail page prints the formula, inputs and assumptions beside the verdict.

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
