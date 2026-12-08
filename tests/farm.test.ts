import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionFor, capitalFor, chainGas, farmEconomics, farmSteps, holdDaysFor, DROP_SHARE, CAPITAL_APY } from '../lib/farm.ts';

const base = { name: 'Zephyr', category: 'Lending', chains: ['Ethereum'], tvl_usd: 300_000_000, age_days: 400 };

test('farmEconomics: expected drop is the deposit share of TVL times the airdrop pool', () => {
  const e = farmEconomics({ ...base, implied_value_usd: 300_000_000 });
  assert.equal(e.pool_usd, 15_000_000);
  assert.ok(Math.abs(e.deposit_share - 100 / 300_000_000) < 1e-15);
  assert.equal(e.drop_usd, 5);

  const twiceTheTvl = farmEconomics({ ...base, tvl_usd: 600_000_000, implied_value_usd: 300_000_000 });
  assert.equal(twiceTheTvl.position_usd, 100);
  assert.equal(twiceTheTvl.drop_usd, 2.5);
  const twiceThePool = farmEconomics({ ...base, implied_value_usd: 600_000_000 });
  assert.equal(twiceThePool.drop_usd, 10);
});

test('farmEconomics: expected value is the pro-rata drop less gas and the capital cost', () => {
  const e = farmEconomics({ ...base, implied_value_usd: 300_000_000 });
  assert.equal(DROP_SHARE, 0.05);
  assert.equal(CAPITAL_APY, 0.05);
  assert.equal(e.position_usd, 100);
  assert.equal(e.drop_usd, 5);
  assert.equal(e.gas_usd, 4 * chainGas('Ethereum').per_tx_usd + Math.ceil(e.hold_days / 7) * chainGas('Ethereum').weekly_usd);
  assert.ok(Math.abs(e.capital_cost_usd - 1.2328767) < 1e-6);
  assert.ok(Math.abs(e.net_usd + 160.2328767) < 1e-6);
  assert.equal(e.hours, 4.25);
  assert.ok(Math.abs(e.net_per_hour_usd + 37.7018533) < 1e-6);
  assert.equal(e.verdict, 'skip');
});

test('farmEconomics: a small expected drop is a skip, a middling one marginal, and a negative net is never farm now', () => {
  assert.equal(farmEconomics({ ...base, implied_value_usd: 1_000_000 }).verdict, 'skip');
  assert.equal(farmEconomics({ ...base, implied_value_usd: 5_000_000_000, chains: ['Base'] }).verdict, 'marginal');
  assert.equal(farmEconomics({ ...base, implied_value_usd: 30_000_000_000, chains: ['Base'] }).verdict, 'farm now');
  const cheapGas = farmEconomics({ ...base, implied_value_usd: 30_000_000_000 });
  const mainnet = farmEconomics({ ...base, implied_value_usd: 30_000_000_000, chains: ['Ethereum'] });
  const cent = farmEconomics({ ...base, implied_value_usd: 30_000_000_000, chains: ['Solana'] });
  assert.ok(cheapGas.gas_usd === mainnet.gas_usd && cent.gas_usd < mainnet.gas_usd);
});

test('capitalFor: the capital follows the TVL', () => {
  assert.deepEqual(
    [6e9, 1.5e9, 3e8, 2e7].map(capitalFor),
    [500, 250, 100, 50],
  );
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

test('farm economics and steps use the same gas assumptions as the chain the plan farms on', () => {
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

  const mainnetPlan = { ...basePlan, chains: ['Ethereum', 'Base'] };
  const mainnetGas = chainGas('Ethereum');
  const mainnet = farmEconomics(mainnetPlan);
  assert.equal(mainnet.chain, 'Ethereum');
  assert.equal(mainnet.gas_usd, 4 * mainnetGas.per_tx_usd + Math.ceil(mainnet.hold_days / 7) * mainnetGas.weekly_usd);
  assert.match(farmSteps(mainnetPlan).join('\n'), /about \$10 of gas a week/);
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
  assert.match(forCategory('Lending').join('\n'), /Supply \$100/);
  assert.match(forCategory('CDP').join('\n'), /collateral/i);
  assert.match(forCategory('Risk Curators').join('\n'), /vault/i);
  assert.match(forCategory('Onchain Capital Allocator').join('\n'), /vault/i);
  assert.match(forCategory('Dexs').join('\n'), /Swap \$100/);
  assert.match(forCategory('RWA').join('\n'), /tokeni[sz]ed/);
  assert.match(forCategory('Prediction Market').join('\n'), /position/);
  assert.match(forCategory('Payments').join('\n'), /stablecoin/i);
  assert.match(forCategory(null).join('\n'), /\$100/);
  for (const step of farmSteps({ ...base, chains: ['Solana', 'Eclipse'] })) assert.ok(!step.includes('Ethereum'));
});

test('farmSteps: the capital and the hold follow the record, not the name', () => {
  const big = farmSteps({ ...base, tvl_usd: 6_000_000_000 }).join('\n');
  assert.match(big, /\$500/);
  const young = farmSteps({ ...base, age_days: 100 }).join('\n');
  assert.match(young, /295 days/);
  const other = farmSteps({ ...base, name: 'Othername' }).join('\n');
  assert.equal(other, farmSteps(base).join('\n').replaceAll('Zephyr', 'Othername'));
});
