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

/** How much capital one farm position needs, from the protocol's own TVL. */
export function capitalFor(tvlUsd: number): number {
  if (tvlUsd >= 5_000_000_000) return 500;
  if (tvlUsd >= 1_000_000_000) return 250;
  if (tvlUsd >= 100_000_000) return 100;
  return 50;
}

/** The assumed airdrop pool: 5% of the row's implied token value. One wallet receives its deposit's
 *  share of protocol TVL from that pool; there is no assumed wallet count or equal split. */
export const DROP_SHARE = 0.05;

/** The capital tied up in a position is charged at 5% a year, pro rata over the hold. */
export const CAPITAL_APY = 0.05;

/** A farm verdict: the stated assumptions, their arithmetic, and the label a reader can act on. */
export interface FarmEconomics {
  drop_share: number;
  pool_usd: number;
  deposit_share: number;
  drop_usd: number;
  chain: string;
  gas_per_tx_usd: number;
  gas_weekly_usd: number;
  gas_usd: number;
  capital_cost_usd: number;
  position_usd: number;
  hold_days: number;
  hours: number;
  net_usd: number;
  net_per_hour_usd: number;
  verdict: 'farm now' | 'marginal' | 'skip';
}

/** A plan plus the implied value it is judged against. */
export interface FarmEconomicsInput extends FarmInput {
  implied_value_usd: number;
}

/**
 * One farm's arithmetic: expected drop from the implied value and the stated share, less gas over the
 * hold and the cost of the capital tied up, divided by hands-on hours. Verdicts: $100/h or more is
 * farm now, $10/h or more is marginal, everything else is skip.
 */
export function farmEconomics(p: FarmEconomicsInput): FarmEconomics {
  const position = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(p.age_days);
  const weeks = Math.ceil(hold / 7);
  const chain = p.chains[0] ?? 'Ethereum';
  const gasRate = chainGas(chain);
  const pool = p.implied_value_usd * DROP_SHARE;
  const depositShare = p.tvl_usd > 0 ? position / p.tvl_usd : 0;
  const drop = depositShare * pool;
  const gas = 4 * gasRate.per_tx_usd + weeks * gasRate.weekly_usd;
  const capitalCost = position * CAPITAL_APY * (hold / 365);
  const hours = 0.75 + weeks * 0.25 + 0.25;
  const net = drop - gas - capitalCost;
  const perHour = net / hours;
  const verdict = net <= 0 || perHour < 10 ? 'skip' : perHour >= 100 ? 'farm now' : 'marginal';
  return {
    drop_share: DROP_SHARE,
    pool_usd: pool,
    deposit_share: depositShare,
    drop_usd: drop,
    chain,
    gas_per_tx_usd: gasRate.per_tx_usd,
    gas_weekly_usd: gasRate.weekly_usd,
    gas_usd: gas,
    capital_cost_usd: capitalCost,
    position_usd: position,
    hold_days: hold,
    hours,
    net_usd: net,
    net_per_hour_usd: perHour,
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
 * A protocol's farm plan: eight steps, each an action with a cost and a time, from its record alone.
 */
export function farmSteps(p: FarmInput): string[] {
  const name = p.name;
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const where = p.chains.length > 1 ? `${chain}, the first of its ${p.chains.length} chains` : chain;
  const gas = chainGas(chain);
  const capital = capitalFor(p.tvl_usd);
  const action = actionFor(p.category);
  const hold = holdDaysFor(p.age_days);
  const young = p.age_days !== null && p.age_days < 365;

  const core = CORE[action](name, chain, capital);
  const second = SECOND[action];
  const holdWhy = young ? `, to a full year since its listing` : `, one quarter, so three monthly snapshots count it`;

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
      text: `Hold for at least ${hold} days${holdWhy}, and look in on it each week. Leave early if ${name} publishes a token snapshot (farm up to the snapshot), if its TVL halves in a week, or if its contracts or team raise a red flag.`,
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
  return steps.map(stepText);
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
