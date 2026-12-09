// A farm plan for one protocol: what to do, what it costs and how long it takes.
//
// Every step is read from the protocol's own record: its category says the action, its chains say what
// gas costs, its TVL says how much capital a position needs and its age says how long to hold it. No
// protocol is named here: the same eight steps take their wording from whatever the record says.

/** What a plan is read from. */
export interface FarmInput {
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  age_days: number | null;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** A structured farm action; minutes and transactions are per occurrence of `when`. */
export interface FarmPlanRow {
  when: string;
  action: string;
  cost: string;
  time: string;
  hands_on_minutes: number;
  transaction_count: number;
}

/** What a transaction costs on a chain, by how the chain is built. */
export interface ChainGas {
  tier: 'mainnet' | 'cent' | 'sub-dollar';
  per_tx_usd: number;
  weekly_usd: number;
  per_tx: string;
  weekly: string;
}

/** The chains with their own entry; every other chain reads as sub-dollar. */
const CHAIN_GAS: Record<string, ChainGas> = {
  Ethereum: { tier: 'mainnet', per_tx_usd: 8.5, weekly_usd: 10, per_tx: 'about $8.50 a transaction, within a $2 to $15 range', weekly: 'about $10 of gas a week' },
  Bitcoin: { tier: 'mainnet', per_tx_usd: 3, weekly_usd: 5, per_tx: 'about $3 a transaction, within a $1 to $5 range', weekly: 'about $5 of fees a week' },
  Solana: { tier: 'cent', per_tx_usd: 0.01, weekly_usd: 0.05, per_tx: 'about $0.01 a transaction', weekly: 'about $0.05 of gas a week' },
  Base: { tier: 'sub-dollar', per_tx_usd: 0.25, weekly_usd: 0.25, per_tx: 'about $0.25 a transaction', weekly: 'about $0.25 of gas a week' },
};

const SUB_DOLLAR: ChainGas = { tier: 'sub-dollar', per_tx_usd: 0.25, weekly_usd: 0.25, per_tx: 'about $0.25 a transaction', weekly: 'about $0.25 of gas a week' };

/** What a transaction and a week of them cost on `chain`. */
export function chainGas(chain: string): ChainGas {
  return CHAIN_GAS[chain] ?? SUB_DOLLAR;
}

/** Cheapest chain for the whole hold, including both transaction and weekly gas. */
function cheapestChain(chains: string[], holdDays: number): string {
  const candidates = chains.length > 0 ? chains : ['Ethereum'];
  const weeks = Math.ceil(holdDays / 7);
  const totalGas = (chain: string) => {
    const gas = chainGas(chain);
    return 4 * gas.per_tx_usd + weeks * gas.weekly_usd;
  };
  return candidates.reduce((best, chain) => totalGas(chain) < totalGas(best) ? chain : best);
}

/** One plan deposit for every row: the reader can change it, but the row's TVL does not set it. */
export const PLAN_DEPOSIT_USD = 10_000;
export const MAX_DEPOSIT_USD = 10_000;

/** The assumed airdrop pool: 5% of the row's implied token value. One wallet receives its deposit's
 *  share of protocol TVL from that pool; there is no assumed wallet count or equal split. */
export const DROP_SHARE = 0.05;

/** The capital tied up in a position is charged at 5% a year, pro rata over the hold. */
export const CAPITAL_APY = 0.05;
/** Minimum acceptable return for a marginal farm; $100/h or more is farm now. */
export const MIN_HOURLY_USD = 25;
export const FARM_NOW_HOURLY_USD = 100;

export interface DropSensitivityRow {
  drop_share: number;
  deposit_usd: number;
  drop_usd: number;
}

/** Expected pro-rata drop: deposit/TVL × (implied value × drop share). */
export function expectedDrop(depositUsd: number, tvlUsd: number, impliedValueUsd: number, dropShare = DROP_SHARE): number {
  return tvlUsd > 0 ? (depositUsd / tvlUsd) * (impliedValueUsd * dropShare) : 0;
}

/** Nine pure sensitivity rows: half/base/double drop share crossed with half/base/double deposit. */
export function dropSensitivity(depositUsd: number, tvlUsd: number, impliedValueUsd: number, dropShare = DROP_SHARE): DropSensitivityRow[] {
  return [dropShare / 2, dropShare, dropShare * 2].flatMap((share) =>
    [0.5, 1, 2].map((factor) => {
      const deposit = depositUsd * factor;
      return { drop_share: share, deposit_usd: deposit, drop_usd: expectedDrop(deposit, tvlUsd, impliedValueUsd, share) };
    }),
  );
}

/** Concrete, protocol-specific exit rule used by both the dashboard data and plan prose. */
export function exitTrigger(name: string): string {
  return `Exit ${name} immediately on an official token snapshot, a 50% TVL decline in any 7-day window, or a contract/team red flag; withdraw within 7 days.`;
}

/** A farm verdict: the stated assumptions, their arithmetic, and the label a reader can act on. */
export interface FarmEconomics {
  drop_share: number;
  pool_usd: number;
  deposit_share: number;
  drop_usd: number;
  drop_sensitivity: DropSensitivityRow[];
  chain: string;
  gas_per_tx_usd: number;
  gas_weekly_usd: number;
  gas_usd: number;
  capital_cost_usd: number;
  risk_free_apy: number;
  min_hourly_usd: number;
  exit_trigger: string;
  position_usd: number;
  hold_days: number;
  hours: number;
  net_fees_usd: number;
  net_fees_per_hour_usd: number;
  net_after_carry_usd: number;
  net_usd: number;
  net_per_hour_usd: number;
  break_even_drop_share: number | null;
  hurdle_drop_share: number | null;
  verdict: 'farm now' | 'marginal' | 'skip';
}

/** Drop share needed to cover gas and carry, plus an optional hourly return hurdle. */
export function breakEvenDropShare(
  e: Pick<FarmEconomics, 'drop_share' | 'drop_usd' | 'gas_usd' | 'capital_cost_usd' | 'hours'>,
  hourlyHurdle = 0,
): number | null {
  if (e.drop_usd <= 0) return null;
  return e.drop_share * (e.gas_usd + e.capital_cost_usd + e.hours * hourlyHurdle) / e.drop_usd;
}

/** A plan plus the implied value it is judged against. */
export interface FarmEconomicsInput extends FarmInput {
  implied_value_usd: number;
}

/** Optional page-control overrides; omitted values retain the stated defaults. */
export interface FarmEconomicsOverrides {
  deposit_cap_usd?: number;
  drop_share?: number;
  horizon_days?: number;
}

/**
 * One farm's arithmetic: expected drop from the implied value and the stated share, less gas over the
 * hold (cash net), then less the 5% annual risk-free carry on capital (net after carry), divided by
 * hands-on hours. Verdicts: farm now requires both nets positive and at least $100/h after carry;
 * marginal means the cash net is positive but the carry-adjusted result is below the $100/h hurdle;
 * skip means the cash net is not positive. Carry is a hurdle beside the cash verdict, not a cash loss:
 * the deposit keeps earning its own yield while it sits in the vault.
 */
export function farmEconomics(p: FarmEconomicsInput, overrides: FarmEconomicsOverrides = {}): FarmEconomics {
  const position = Math.min(overrides.deposit_cap_usd ?? PLAN_DEPOSIT_USD, MAX_DEPOSIT_USD);
  const hold = overrides.horizon_days ?? holdDaysFor(p.age_days);
  const dropShare = overrides.drop_share ?? DROP_SHARE;
  const weeks = Math.ceil(hold / 7);
  const chain = cheapestChain(p.chains, hold);
  const gasRate = chainGas(chain);
  const pool = p.implied_value_usd * dropShare;
  const depositShare = p.tvl_usd > 0 ? position / p.tvl_usd : 0;
  const drop = expectedDrop(position, p.tvl_usd, p.implied_value_usd, dropShare);
  const gas = 4 * gasRate.per_tx_usd + weeks * gasRate.weekly_usd;
  const capitalCost = position * CAPITAL_APY * (hold / 365);
  const hours = 0.75 + weeks * 0.25 + 0.25;
  const netFees = drop - gas;
  const netFeesPerHour = netFees / hours;
  const net = netFees - capitalCost;
  const perHour = net / hours;
  const verdict = netFees <= 0 ? 'skip' : net > 0 && perHour >= FARM_NOW_HOURLY_USD ? 'farm now' : 'marginal';
  const breakEvenInput = { drop_share: dropShare, drop_usd: drop, gas_usd: gas, capital_cost_usd: capitalCost, hours };
  return {
    drop_share: dropShare,
    pool_usd: pool,
    deposit_share: depositShare,
    drop_usd: drop,
    drop_sensitivity: dropSensitivity(position, p.tvl_usd, p.implied_value_usd, dropShare),
    chain,
    gas_per_tx_usd: gasRate.per_tx_usd,
    gas_weekly_usd: gasRate.weekly_usd,
    gas_usd: gas,
    capital_cost_usd: capitalCost,
    risk_free_apy: CAPITAL_APY,
    min_hourly_usd: MIN_HOURLY_USD,
    exit_trigger: exitTrigger(p.name),
    position_usd: position,
    hold_days: hold,
    hours,
    net_fees_usd: netFees,
    net_fees_per_hour_usd: netFeesPerHour,
    net_after_carry_usd: net,
    net_usd: net,
    net_per_hour_usd: perHour,
    break_even_drop_share: breakEvenDropShare(breakEvenInput),
    hurdle_drop_share: breakEvenDropShare(breakEvenInput, MIN_HOURLY_USD),
    verdict,
  };
}

/** The days a position is held: a young listing is carried past its first anniversary, anything else a quarter. */
export function holdDaysFor(ageDays: number | null): number {
  if (ageDays === null || ageDays >= 365) return 90;
  return Math.max(90, 365 - ageDays + 30);
}

/** The kind of action a category calls for. */
type Action = 'supply' | 'collateral' | 'index' | 'vault' | 'swap' | 'margin' | 'rwa' | 'nft' | 'transfer' | 'stable' | 'stake' | 'cover' | 'agent' | 'sale' | 'bridge' | 'chain' | 'privacy' | 'govern' | 'use';

/** The rules, in the order they are tried: the first whose pattern is found in the category names the action. */
const ACTIONS: [RegExp, Action][] = [
  [/lend|credit/, 'supply'],
  [/cdp|collateral/, 'collateral'],
  [/index/, 'index'],
  [/payment/, 'transfer'],
  [/curator|allocator|manager|vault|yield|farm|basis|cedefi/, 'vault'],
  [/rwa|tokeni[sz]ed|real world/, 'rwa'],
  [/nft/, 'nft'],
  [/dex|exchange/, 'swap'],
  [/deriv|perpetual|option|synthetic|prediction|future/, 'margin'],
  [/stable/, 'stable'],
  [/stak|restak|anchor|btc/, 'stake'],
  [/insurance|cover/, 'cover'],
  [/\bai\b|agent/, 'agent'],
  [/launchpad|incubat/, 'sale'],
  [/bridge/, 'bridge'],
  [/chain|layer|network/, 'chain'],
  [/privacy|shield|mixer/, 'privacy'],
  [/govern|incentive|locker|treasury/, 'govern'],
];

/** The action a category calls for; an unnamed or unrecognised category reads as plain use. */
export function actionFor(category: string | null): Action {
  const c = (category ?? '').toLowerCase();
  for (const [pattern, action] of ACTIONS) if (pattern.test(c)) return action;
  return 'use';
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let text = step.text;
  const tail = ` Cost: ${step.cost}. Time: ${step.time}.`;
  if (text.length + tail.length > 600) text = `${text.slice(0, 596 - tail.length).trimEnd()}.`;
  let s = `${text}${tail}`;
  if (s.trim().length < 20) s = `${s} Keep the position open.`;
  return s;
}

/**
 * A protocol's structured farm plan. Supplied economics keep overrides and chain sizing in sync;
 * without it, the same defaults used by farmEconomics and farmSteps apply.
 */
export function farmPlan(p: FarmInput, economics?: FarmEconomics): FarmPlanRow[] {
  const name = p.name;
  const hold = economics?.hold_days ?? holdDaysFor(p.age_days);
  const chain = economics?.chain ?? cheapestChain(p.chains, hold);
  const where = p.chains.length > 1 ? `${chain}, the cheapest of its ${p.chains.length} chains` : chain;
  const gas = chainGas(chain);
  const capital = economics?.position_usd ?? PLAN_DEPOSIT_USD;
  const action = actionFor(p.category);
  const young = p.age_days !== null && p.age_days < 365;

  const core = CORE[action](name, chain, capital);
  const second = SECOND[action];
  const holdWhy = economics && hold !== holdDaysFor(p.age_days)
    ? ', using the selected horizon'
    : young ? ', to a full year since its listing' : ', one quarter, so three monthly snapshots count it';

  const steps: FarmStep[] = [
    {
      text: `Set up a fresh wallet that will hold only this farm's funds, never your main one, and keep its seed phrase offline.`,
      cost: 'nothing to set up',
      time: '10 minutes',
    },
    {
      text: `Move $${capital} of USDC onto ${where}, through the exchange or bridge you already use, and keep gas money for it beside it.`,
      cost: `${gas.per_tx} on ${chain}, plus whatever your exchange charges to withdraw`,
      time: gas.tier === 'mainnet' ? '5 to 40 minutes' : 'about 5 minutes',
    },
    core,
    {
      text: `Make one qualifying action a week on ${name}: a top-up, a swap, a borrow repaid the same day, or a vote if it holds one. A different day and a different size each time.`,
      cost: gas.weekly,
      time: '10 minutes a week',
    },
    {
      text: `In the second month add a second kind of action, so two sorts of activity are on record: ${second}.`,
      cost: gas.per_tx,
      time: '15 minutes, once',
    },
    {
      text: `Hold for at least ${hold} days${holdWhy}, and look in on it each week. ${exitTrigger(name)}`,
      cost: `the $${capital} stays committed, and you forgo what it would earn elsewhere`,
      time: `${hold} days, with a 5-minute check a week`,
    },
    {
      text: `If ${name} announces a token, claim only from the link on its own site or official account, never from a message, and never pay to claim. Withdraw the $${capital} the same week you stop.`,
      cost: `one withdrawal, ${gas.per_tx}`,
      time: '15 minutes',
    },
    {
      text: `Keep a farm log: the wallet, every transaction's hash, date and size, so the position can be reconstructed for a claim, a repeat or a tax return.`,
      cost: 'nothing but the log',
      time: '5 minutes each time you act',
    },
  ];
  const schedule = [
    { when: 'Before starting', minutes: 10, transactions: 0 },
    { when: 'Day 1', minutes: 5, transactions: 1 },
    { when: 'Day 1', minutes: Number.parseInt(core.time, 10), transactions: CORE_TRANSACTIONS[action] ?? 1 },
    { when: 'Every week', minutes: 10, transactions: 1 },
    { when: 'Second month', minutes: 15, transactions: 1 },
    { when: `Weekly until day ${hold}`, minutes: 5, transactions: 0 },
    { when: 'On token announcement or exit', minutes: 15, transactions: 2 },
    { when: 'After every action', minutes: 5, transactions: 0 },
  ];
  return steps.map((step, index) => ({
    when: schedule[index]!.when,
    action: step.text,
    cost: step.cost,
    time: step.time,
    hands_on_minutes: schedule[index]!.minutes,
    transaction_count: schedule[index]!.transactions,
  }));
}

/** Eight readable steps, each within the gate's 20..600 character limit. */
export function farmSteps(p: FarmInput): string[] {
  return farmPlan(p).map((row) => stepText({ text: row.action, cost: row.cost, time: row.time }));
}

/** The core action for each kind of protocol: what to do, with what, and for how long. */
const CORE: Record<Action, (name: string, chain: string, capital: number) => FarmStep> = {
  supply: (name, chain, c) => ({
    text: `Supply $${c} of USDC, or the chain's main stablecoin, to ${name} on ${chain} and leave the deposit there without borrowing, so it counts and cannot be liquidated.`,
    cost: `$${c} of capital and the deposit's gas`,
    time: '15 minutes',
  }),
  collateral: (name, chain, c) => ({
    text: `Deposit $${c} of ETH or a liquid staking token as collateral in ${name} on ${chain} and draw a small amount of its stablecoin, under a fifth of the collateral, then carry the debt.`,
    cost: `$${c} of collateral and two transactions' gas`,
    time: '20 minutes',
  }),
  index: (name, chain, c) => ({
    text: `Mint $${c} of ${name}'s index on ${chain} and hold the units in the farming wallet.`,
    cost: `$${c} and one transaction's gas`,
    time: '15 minutes',
  }),
  vault: (name, chain, c) => ({
    text: `Deposit $${c} into ${name}'s largest vault or strategy on ${chain} and leave the shares where they are.`,
    cost: `$${c} of capital and one transaction's gas`,
    time: '15 minutes',
  }),
  swap: (name, chain, c) => ({
    text: `Swap $${c} into and out of a major pool on ${name} on ${chain} once, then repeat it weekly: a trader is counted without holding inventory.`,
    cost: `$${c} that comes back to you, less two swaps' fees`,
    time: '10 minutes',
  }),
  margin: (name, chain, c) => ({
    text: `Deposit $${c} as margin on ${name} on ${chain} and open one small position, at most 1x, that you close within the week.`,
    cost: `$${c} of margin, the opening fee and at most a small loss`,
    time: '20 minutes',
  }),
  rwa: (name, chain, c) => ({
    text: `Finish ${name}'s onboarding where it asks for it (KYC included), then buy $${c} of its tokenised asset on ${chain} and hold it to maturity or to the launch.`,
    cost: `$${c}, plus the platform's fee if it charges one`,
    time: '30 minutes, with a wait for KYC',
  }),
  nft: (name, chain, c) => ({
    text: `Buy one piece for under $${c} on ${name} on ${chain} and list it once; a holder and a seller are both counted.`,
    cost: `under $${c}, plus the marketplace's fee if it sells`,
    time: '15 minutes',
  }),
  transfer: (name, chain, c) => ({
    text: `Hold $${c} of the stablecoin in a wallet on ${chain}, send it in a few small transfers through ${name} and have one sent back, so the wallet is an active user.`,
    cost: `$${c} that stays yours, less cents a transfer`,
    time: '20 minutes',
  }),
  stable: (name, chain, c) => ({
    text: `Mint $${c} of the stablecoin through ${name} on ${chain}, with the collateral it asks for, and hold it in the same wallet.`,
    cost: `$${c} of collateral and one transaction's gas`,
    time: '15 minutes',
  }),
  stake: (name, chain, c) => ({
    text: `Stake $${c} of the chain's own asset through ${name} on ${chain} and keep the receipt token in the farming wallet.`,
    cost: `$${c} of the asset and one transaction's gas`,
    time: '15 minutes',
  }),
  cover: (name, chain, c) => ({
    text: `Buy one policy of $${c} on ${name} on ${chain} and keep it live for the whole hold.`,
    cost: `the premium, a fraction of $${c}`,
    time: '10 minutes',
  }),
  agent: (name, chain, c) => ({
    text: `Run one agent task or call on ${name} on ${chain} each week, about $${Math.max(1, Math.round(c / 10))} a time, until the hold is up.`,
    cost: `about $${c} over the hold`,
    time: '10 minutes a week',
  }),
  sale: (name, chain, c) => ({
    text: `Take one allocation of $${c} in a sale on ${name} on ${chain}, or stake $${c} if it has a staking contract instead.`,
    cost: `$${c} and one transaction's gas`,
    time: '20 minutes',
  }),
  bridge: (name, chain, c) => ({
    text: `Bridge $${c} through ${name} from ${chain} and back once a month: two crossings count as use.`,
    cost: `the bridge's fee, usually under $1, twice`,
    time: '15 minutes a month',
  }),
  chain: (name, chain, c) => ({
    text: `Bridge $${c} of USDC to ${chain} itself, swap once on its largest exchange and hold: using the chain is using the protocol.`,
    cost: `$${c} and the swap's fee`,
    time: '20 minutes',
  }),
  privacy: (name, chain, c) => ({
    text: `Shield $${c} through ${name} on ${chain} and unshield it a week later.`,
    cost: `the protocol's fee, usually about $${Math.max(1, Math.round(c / 100))}`,
    time: '15 minutes, twice',
  }),
  govern: (name, chain, c) => ({
    text: `Stake or lock $${c} of the chain's gas token through ${name} on ${chain} if it has a contract; if it has none, swap $${c} through its interface once a week.`,
    cost: `$${c} and one transaction's gas`,
    time: '15 minutes',
  }),
  use: (name, chain, c) => ({
    text: `Use ${name} on ${chain} once a week with $${c}: the smallest action it counts, a deposit or a swap, kept open between visits.`,
    cost: `$${c} of capital and about $1 of gas a week`,
    time: '10 minutes a week',
  }),
};

/** Transactions in the initial core action; all unlisted actions need one. */
const CORE_TRANSACTIONS: Partial<Record<Action, number>> = {
  collateral: 2,
  swap: 2,
  transfer: 3,
  bridge: 2,
  privacy: 2,
};

/** The second kind of action each plan adds in its second month. */
const SECOND: Record<Action, string> = {
  supply: 'a small borrow, repaid within the week',
  collateral: 'a second, smaller collateral deposit',
  index: 'a second mint on another day',
  vault: 'a second, smaller vault or strategy',
  swap: 'a small limit order left open for a day',
  margin: 'a second market, closed the same day',
  rwa: 'a second asset from the same platform',
  nft: 'a second piece, or one offer on another',
  transfer: 'a transfer in the other direction',
  stable: 'a mint from a different collateral',
  stake: 'a delegate or a second stake',
  cover: 'a second, smaller policy',
  agent: 'a different kind of task',
  sale: 'a second, smaller allocation',
  bridge: 'a crossing on a second route',
  chain: 'a second swap on another exchange there',
  privacy: 'a second, smaller shield',
  govern: 'a vote on a live proposal',
  use: 'a second sort of deposit',
};
