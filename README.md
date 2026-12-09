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
value_if_launched = e^9.113 × TVL^0.394 × growth
implied           = value_if_launched × launch_odds(age, growth, log TVL, category, parent)
```

Every value term was fitted on the snapshot's 92 priced peers and tested by leave-one-out: each peer is
read with itself removed, and a term stays only if its median absolute log miss is strictly lower. The
flat baseline is ×5.62; the fitted size curve is ×3.21; the final chain misses by **×3.21**.

- **Size (kept).** A log–log line, `cap = e^9.113 × TVL^0.394`, instead of one constant. It reads 0.0173×
  at $2.75B TVL and 0.2983× at $25M, which is why it beats the flat multiple at both ends.
- **Robust Huber fit (rejected).** Down-weighting wild priced peers raised the miss from ×3.17 to ×3.25,
  so the ordinary least-squares curve is used.
- **Category (rejected).** A shrunk category shift on top of the curve raised the miss from ×3.21 to
  ×3.35, so no row gets a category adjustment. The page still prints each category's raw median and
  shrunk factor.
- **Growth (kept).** The 7-day change minus the market median, at half weight, clamped to −50%..+100%.
  It lowered the miss from ×3.2133 to ×3.2087.
- **Seasoning (rejected).** A listing-age multiplier raised the miss from ×3.2087 to ×3.2095, so age no
  longer moves value directly; it still enters through the launch odds.
- **Growth placebo (rejected).** Substituting the opposite of another peer's growth raised the miss from
  ×3.21 to ×3.60, as it should if the growth signal is the protocol's own.
- **2-fold check.** The priced peers split deterministically by position, each half priced without it:
  miss ×3.57, middle-half coverage 50.0%, P10–P90 coverage 75.0%.
- **Walk-forward check.** Priced peers sorted by `listed_at`; each quarter is priced by a fit that only
  saw earlier listings. The curve misses by ×5.82; the flat curve misses ×5.05 on those same blocks, so
  the curve **loses to its own baseline out of time** and covers 40.4% / 63.5%. Likely reason: early
  blocks train on few earlier peers and the token mix shifts. No term was tuned to change that. It is
  reported beside the other two, not used to select terms, because the earliest block has too few
  priced peers for a stable curve. The honest read is that the value relationship is weaker ahead of
  the data than within it.

**Launch odds** are a separate five-fold held-out logistic fit on 383 comparable listed records (the
same universe the board ranks from: no bridges, CEX, liquid staking, wrapped or versioned products),
50.1% of which carry a token:

```
logit(p) = 0.0181
         + 0.5336 z(log age)
         − 0.5302 z(growth)
         + 0.3806 z(log TVL)
         + 0.8251 z(category offset)
         + 1.4660 z(parent record)
```

Held-out log loss is **0.5997** against the 0.6931 base rate; Brier **0.2053**; AUC **0.7435**. Age,
growth, log TVL, category and the parent-record flag were each kept because each lowered held-out Brier
**and** raised held-out AUC. Chain count was tested and rejected (Brier 0.2070 vs 0.2055, AUC 0.739 vs
0.743). The **off-watchlist flag was tested and rejected as leakage**: the watchlist rule removes every
protocol that records a token, so above the floor, being off the list nearly means carrying one. Its
held-out Brier falls for that reason, not because it is a protocol signal; it is not an input to any row.
Read the odds as the chance a protocol like this records a token, given it has gone this long without one.

Walk-forward on the odds (earlier listings train, later listings score) is Brier 0.2842 and AUC 0.6354 on
287 later records; the base rate on those same records scores Brier 0.3306, so the odds model beats its
baseline out of time too, though by less than the in-sample-held-out folds. Both are printed rather than hidden.

Three further checks the model makes explicit rather than hiding:

- **Rank ranges.** Each row prints the 5th–95th percentile rank over 200 fixed-seed bootstrap refits of
  the size curve. It describes peer-sampling uncertainty, not a confidence interval for a token price.
- **TVL twins.** 23 rows share their TVL with another row to within a tenth of a per cent. Both stay on
  the board and are tagged, so the value is read once, knowingly.
- **The floor is not a cutoff.** The watchlist starts at $50M TVL. The board ranks 198 pre-token
  protocols: the 40 watchlist slugs, 138 more under the floor, and 20 above it that the list does not
  name.

The leave-one-out band holds **50.0%** of actual caps against a stated middle half of 50%, and
**77.2%** inside P10–P90 against a stated 80%. The two-fold check holds 50.0% and 75.0%; walk-forward
holds 40.4% and 63.5%. Every band is stated and measured, side by side.

`model_version` is `peer-radar-5`. Every intermediate figure — the size-curve multiple, category factor,
growth multiplier, seasoning, launch odds, value-if-launched and the held-out residual band — is written
into each row's `model` object and shown on the row's page, so the board can be reproduced from the model
and the snapshot alone.

## What this is not

The score has no outcome variable. The snapshot never shows a pre-token protocol after it launches, so
"what a token would be worth" is a hypothesis tested only against peers that already trade — not a
measurement, and the page says so on every row. Two limits follow and are worth stating plainly: the
chain misses by ×3.21, so the numbers are priors rather than prices; and size still leads the ranking,
with growth and launch odds reordering the edges rather than overturning the top. The board is a triage: it says which records are large, moving and old enough to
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
percentage of TVL. Gas is charged on the protocol's cheapest chain. The page carries two nets for every
row: **net of fees** (expected drop minus gas, the cash the plan costs) and **net after carry** (also
minus 5% a year on the deposit). The verdict rule is stated on the page: skip if net of fees is zero or
less; farm now if net after carry reaches **$100** a hands-on hour; marginal otherwise. Carry is a
hurdle beside the cash verdict, not a cash cost that decides alone, because a deposit in a yield vault
keeps earning yield. Verdicts fall where they fall on this snapshot: **0 farm now, 157 marginal, 41
skip**. A skip still prints its break-even drop share and deposit, so the row says how far the
assumptions would have to move to pay. The detail page prints both nets, the formula, inputs and
assumptions beside the verdict.

## The page

Four views over one board, each a hash route so a screenshot names the state it shows:

- `#/board` — the ranked rows, filterable by watchlist, floor, age and twins, searchable, sortable
- `#/detail/<slug>` — one protocol: the arithmetic line by line, the record itself, and the farm plan
- `#/model` — the held-out tests: the size curve versus a flat multiple, kept and rejected terms, the launch odds, and who has no token by age
- `#/live` — the 402 token-bearing records, linked from the accounting strip: name, category, TVL, market cap and cap/TVL, the priced peers kept off the board. Records set aside stay a count in that strip, with the reason for each.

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
