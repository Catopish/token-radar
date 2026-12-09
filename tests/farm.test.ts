import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionFor, breakEvenDropShare, chainGas, dropSensitivity, exitTrigger, expectedDrop, farmEconomics, farmPlan, farmSteps, holdDaysFor, DROP_SHARE, CAPITAL_APY, PLAN_DEPOSIT_USD } from '../lib/farm.ts';

const base = { name: 'Zephyr', category: 'Lending', chains: ['Ethereum'], tvl_usd: 300_000_000, age_days: 400 };

test('farmEconomics: expected drop is the deposit share of TVL times the airdrop pool', () => {
  const e = farmEconomics({ ...base, implied_value_usd: 300_000_000 });
  assert.equal(e.pool_usd, 15_000_000);
  assert.ok(Math.abs(e.deposit_share - 10_000 / 300_000_000) < 1e-15);
  assert.equal(e.drop_usd, 500);

  const twiceTheTvl = farmEconomics({ ...base, tvl_usd: 600_000_000, implied_value_usd: 300_000_000 });
  assert.equal(twiceTheTvl.position_usd, 10_000);
  assert.equal(twiceTheTvl.drop_usd, 250);
  const twiceThePool = farmEconomics({ ...base, implied_value_usd: 600_000_000 });
  assert.equal(twiceThePool.drop_usd, 1000);
});

test('dropSensitivity: a pure drop-share by deposit grid is embedded as plain economics data', () => {
  const grid = dropSensitivity(10_000, 300_000_000, 300_000_000);
  assert.equal(expectedDrop(10_000, 300_000_000, 300_000_000), 500);
  assert.equal(grid.length, 9);
  assert.deepEqual(grid[0], { drop_share: 0.025, deposit_usd: 5_000, drop_usd: 125 });
  assert.deepEqual(grid[4], { drop_share: 0.05, deposit_usd: 10_000, drop_usd: 500 });
  assert.deepEqual(grid[8], { drop_share: 0.1, deposit_usd: 20_000, drop_usd: 2_000 });
  assert.deepEqual(farmEconomics({ ...base, implied_value_usd: 300_000_000 }).drop_sensitivity, grid);
});

test('breakEvenDropShare: solves net-zero and the hands-on hurdle from plain economics data', () => {
  const e = farmEconomics({ ...base, implied_value_usd: 300_000_000 });
  assert.ok(Math.abs(breakEvenDropShare(e) - 0.0287287671) < 1e-9);
  assert.ok(Math.abs(e.break_even_drop_share - 0.0287287671) < 1e-9);
  assert.ok(Math.abs(breakEvenDropShare(e, 25) - 0.0393537671) < 1e-9);
  assert.ok(Math.abs(e.hurdle_drop_share - 0.0393537671) < 1e-9);
  assert.equal(breakEvenDropShare(farmEconomics({ ...base, implied_value_usd: 0 })), null);
});

test('exitTrigger: one concrete rule is shared by economics and the actionable plan', () => {
  const trigger = 'Exit Zephyr immediately on an official token snapshot, a 50% TVL decline in any 7-day window, or a contract/team red flag; withdraw within 7 days.';
  assert.equal(exitTrigger('Zephyr'), trigger);
  assert.equal(farmEconomics({ ...base, implied_value_usd: 300_000_000 }).exit_trigger, trigger);
  assert.ok(farmPlan(base)[5]!.action.includes(trigger));
  assert.ok(farmSteps(base)[5]!.includes(trigger));
});

test('farmEconomics: expected value is the pro-rata drop less gas and the capital cost', () => {
  const e = farmEconomics({ ...base, implied_value_usd: 300_000_000 });
  assert.equal(DROP_SHARE, 0.05);
  assert.equal(CAPITAL_APY, 0.05);
  assert.equal(e.position_usd, 10_000);
  assert.equal(e.drop_usd, 500);
  assert.equal(e.gas_usd, 4 * chainGas('Ethereum').per_tx_usd + Math.ceil(e.hold_days / 7) * chainGas('Ethereum').weekly_usd);
  assert.ok(Math.abs(e.capital_cost_usd - 123.2876712) < 1e-6);
  assert.ok(Math.abs(e.net_usd - 212.7123288) < 1e-6);
  assert.equal(e.hours, 4.25);
  assert.ok(Math.abs(e.net_per_hour_usd - 50.0499597) < 1e-6);
  assert.equal(e.verdict, 'marginal');
});

test('farmEconomics: a small expected drop is a skip, a middling one marginal, and a negative net is never farm now', () => {
  assert.equal(farmEconomics({ ...base, implied_value_usd: 1_000_000 }).verdict, 'skip');
  assert.equal(farmEconomics({ ...base, implied_value_usd: 300_000_000, chains: ['Base'] }).verdict, 'marginal');
  assert.equal(farmEconomics({ ...base, implied_value_usd: 5_000_000_000, chains: ['Base'] }).verdict, 'farm now');
  const cheapGas = farmEconomics({ ...base, implied_value_usd: 30_000_000_000 });
  const mainnet = farmEconomics({ ...base, implied_value_usd: 30_000_000_000, chains: ['Ethereum'] });
  const cent = farmEconomics({ ...base, implied_value_usd: 30_000_000_000, chains: ['Solana'] });
  assert.ok(cheapGas.gas_usd === mainnet.gas_usd && cent.gas_usd < mainnet.gas_usd);
});

test('farmEconomics: verdicts charge 5% risk-free carry and require at least $25 per hands-on hour', () => {
  const thin = farmEconomics({ ...base, implied_value_usd: 10_000_000, chains: ['Base'] });
  assert.equal(thin.risk_free_apy, 0.05);
  assert.ok(Math.abs(thin.capital_cost_usd - thin.position_usd * 0.05 * thin.hold_days / 365) < 1e-9);
  assert.equal(thin.min_hourly_usd, 25);
  assert.ok(thin.net_after_carry_usd < 0);
  assert.ok(thin.net_fees_usd > 0);
  assert.equal(thin.verdict, 'marginal');

  const marginal = farmEconomics({ ...base, implied_value_usd: 300_000_000, chains: ['Base'] });
  assert.ok(marginal.net_per_hour_usd >= 25 && marginal.net_per_hour_usd < 100);
  assert.equal(marginal.verdict, 'marginal');
  assert.ok(farmEconomics({ ...base, implied_value_usd: 5_000_000_000, chains: ['Base'] }).net_per_hour_usd >= 100);
});

test('farmEconomics: page controls can override deposit cap, drop share and horizon only when supplied', () => {
  const input = { ...base, implied_value_usd: 300_000_000, chains: ['Ethereum', 'Base'] };
  const defaults = farmEconomics(input);
  const custom = farmEconomics(input, { deposit_cap_usd: 1_000, drop_share: 0.1, horizon_days: 30 });
  assert.equal(defaults.position_usd, 10_000);
  assert.equal(defaults.drop_share, 0.05);
  assert.equal(defaults.hold_days, 90);
  assert.equal(custom.position_usd, 1_000);
  assert.equal(custom.drop_share, 0.1);
  assert.equal(custom.pool_usd, 30_000_000);
  assert.equal(custom.drop_usd, 100);
  assert.equal(custom.hold_days, 30);
  assert.equal(custom.gas_usd, 2.25);
  assert.ok(Math.abs(custom.capital_cost_usd - 4.1095890411) < 1e-9);
  assert.equal(custom.hours, 2.25);
  assert.equal(custom.drop_sensitivity[4]!.drop_usd, 100);

  const rows = farmPlan(input, custom);
  assert.match(rows[1]!.action, /\$1000/);
  assert.equal(rows[5]!.when, 'Weekly until day 30');
  assert.match(rows[5]!.action, /at least 30 days/);
  assert.doesNotMatch(rows[5]!.action, /one quarter/);
});

test('farmEconomics: one plan deposit, the same $10,000 for every row whatever its TVL', () => {
  const plans = [6e9, 1.5e9, 3e8, 2e7, 1e6].map((tvl_usd) => farmEconomics({ ...base, tvl_usd }).position_usd);
  assert.deepEqual(plans, [PLAN_DEPOSIT_USD, PLAN_DEPOSIT_USD, PLAN_DEPOSIT_USD, PLAN_DEPOSIT_USD, PLAN_DEPOSIT_USD]);
});

test('holdDaysFor: a young listing is carried past its first anniversary, anything else a quarter', () => {
  assert.equal(holdDaysFor(null), 90);
  assert.equal(holdDaysFor(400), 90);
  assert.equal(holdDaysFor(100), 295);
  assert.equal(holdDaysFor(350), 90);
});

test('actionFor: every category the snapshot spells for a pre-token record maps to an action of its own', () => {
  assert.equal(actionFor('Liquidity Manager'), 'vault');
  assert.equal(actionFor('Collateral Markets'), 'collateral');
  assert.equal(actionFor('Governance Incentives'), 'govern');
  assert.equal(actionFor('Cross Chain Bridge'), 'bridge');
  assert.equal(actionFor('Prediction Market'), 'margin');
});

test('chainGas: each chain names what a transaction costs', () => {
  assert.equal(chainGas('Ethereum').tier, 'mainnet');
  assert.equal(chainGas('Bitcoin').tier, 'mainnet');
  assert.equal(chainGas('Solana').tier, 'cent');
  assert.equal(chainGas('Base').tier, 'sub-dollar');
  assert.equal(chainGas('Zchain').tier, 'sub-dollar');
  for (const chain of ['Ethereum', 'Solana', 'Base', 'Zchain']) assert.match(chainGas(chain).per_tx, /\$/);
  assert.match(chainGas('Ethereum').weekly, /\$/);
});

test('farm economics and steps use the cheapest available chain, regardless of list order', () => {
  const basePlan = { ...base, implied_value_usd: 300_000_000, chains: ['Base', 'Ethereum'] };
  const gas = chainGas('Base');
  const e = farmEconomics(basePlan);
  assert.equal(gas.per_tx_usd, 0.25);
  assert.equal(gas.weekly_usd, 0.25);
  assert.equal(e.chain, 'Base');
  assert.equal(e.gas_per_tx_usd, gas.per_tx_usd);
  assert.equal(e.gas_weekly_usd, gas.weekly_usd);
  assert.equal(e.gas_usd, 4 * gas.per_tx_usd + Math.ceil(e.hold_days / 7) * gas.weekly_usd);
  const steps = farmSteps(basePlan).join('\n');
  assert.match(steps, /about \$0\.25 a transaction on Base/);
  assert.match(steps, /about \$0\.25 of gas a week/);

  const reversedPlan = { ...basePlan, chains: ['Ethereum', 'Base'] };
  const reversed = farmEconomics(reversedPlan);
  assert.equal(reversed.chain, 'Base');
  assert.equal(reversed.gas_usd, e.gas_usd);
  assert.match(farmSteps(reversedPlan).join('\n'), /about \$0\.25 of gas a week/);

  const centPlan = { ...basePlan, chains: ['Ethereum', 'Solana', 'Base'] };
  assert.equal(farmEconomics(centPlan).chain, 'Solana');
  assert.match(farmSteps(centPlan).join('\n'), /about \$0\.05 of gas a week/);
});

test('farmPlan: eight structured, schedulable rows share economics and retain gated text steps', () => {
  const input = { ...base, chains: ['Ethereum', 'Base'] };
  const economics = farmEconomics({ ...input, implied_value_usd: 300_000_000 });
  const rows = farmPlan(input, economics);
  assert.equal(rows.length, 8);
  assert.deepEqual(rows.map((row) => row.when), [
    'Before starting', 'Day 1', 'Day 1', 'Every week', 'Second month',
    'Weekly until day 90', 'On token announcement or exit', 'After every action',
  ]);
  for (const row of rows) {
    assert.ok(row.action.length > 0 && row.cost.length > 0);
    assert.ok(row.hands_on_minutes > 0);
    assert.ok(Number.isInteger(row.transaction_count) && row.transaction_count >= 0);
  }
  assert.equal(rows[0]!.transaction_count, 0);
  assert.equal(rows[1]!.transaction_count, 1);
  assert.equal(rows[2]!.hands_on_minutes, 15);
  assert.equal(rows[3]!.hands_on_minutes, 10);
  assert.equal(rows[5]!.hands_on_minutes, 5);
  assert.match(rows[1]!.action, /Base/);
  assert.match(rows[1]!.action, /\$10000/);
  assert.deepEqual(farmPlan(input), rows);

  const steps = farmSteps(input);
  assert.equal(steps.length, rows.length);
  for (const step of steps) assert.ok(step.trim().length >= 20 && step.length <= 600);
});

test('farmSteps: six to twelve steps, each an action with a cost and a time', () => {
  const steps = farmSteps(base);
  assert.ok(steps.length >= 6 && steps.length <= 12, `${steps.length} steps`);
  for (const step of steps) {
    assert.ok(step.trim().length >= 20 && step.length <= 600, `${step.length}: ${step}`);
    assert.match(step, /^[A-Z].+ Cost: .+\. Time: .+\.$/);
  }
  assert.match(steps[0]!, /wallet/i);
  assert.match(steps.at(-1)!, /log/i);
  assert.ok(steps.some((s) => s.includes('Zephyr')));
});

test('farmSteps: the core action follows the category and the chain', () => {
  const forCategory = (category: string | null) => farmSteps({ ...base, category });
  assert.match(forCategory('Lending').join('\n'), /Supply \$10000/);
  assert.match(forCategory('CDP').join('\n'), /collateral/i);
  assert.match(forCategory('Risk Curators').join('\n'), /vault/i);
  assert.match(forCategory('Onchain Capital Allocator').join('\n'), /vault/i);
  assert.match(forCategory('Dexs').join('\n'), /Swap \$10000/);
  assert.match(forCategory('RWA').join('\n'), /tokeni[sz]ed/);
  assert.match(forCategory('Prediction Market').join('\n'), /position/);
  assert.match(forCategory('Payments').join('\n'), /stablecoin/i);
  assert.match(forCategory(null).join('\n'), /\$10000/);
  for (const step of farmSteps({ ...base, chains: ['Solana', 'Eclipse'] })) assert.ok(!step.includes('Ethereum'));
});

test('farmSteps: the capital and the hold follow the record, not the name', () => {
  const big = farmSteps({ ...base, tvl_usd: 6_000_000_000 }).join('\n');
  assert.match(big, /\$10000/);
  const young = farmSteps({ ...base, age_days: 100 }).join('\n');
  assert.match(young, /295 days/);
  const other = farmSteps({ ...base, name: 'Othername' }).join('\n');
  assert.equal(other, farmSteps(base).join('\n').replaceAll('Zephyr', 'Othername'));
});

test('farm economics: cash net of fees and net after carry are both carried, and the verdict uses both', () => {
  const cashPositive = farmEconomics({ ...base, implied_value_usd: 70_000_000, chains: ['Base'] });
  assert.ok(cashPositive.net_fees_usd > 0, 'the drop covers gas');
  assert.ok(cashPositive.net_after_carry_usd < 0, 'carry turns it negative');
  assert.equal(cashPositive.verdict, 'marginal', 'carry downgrades but does not decide the cash verdict alone');
  assert.equal(cashPositive.net_usd, cashPositive.net_after_carry_usd);
  assert.ok(cashPositive.capital_cost_usd > 0);

  const noCash = farmEconomics({ ...base, implied_value_usd: 1_000_000 });
  assert.ok(noCash.net_fees_usd < 0);
  assert.equal(noCash.verdict, 'skip');

  const atLeast = farmEconomics({ ...base, implied_value_usd: 6_000_000_000, chains: ['Base'] });
  assert.ok(atLeast.net_after_carry_usd > 0);
  assert.equal(atLeast.verdict, 'farm now');
});
