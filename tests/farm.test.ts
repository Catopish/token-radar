import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionFor, capitalFor, chainGas, farmSteps, holdDaysFor } from '../lib/farm.ts';

const base = { name: 'Zephyr', category: 'Lending', chains: ['Ethereum'], tvl_usd: 300_000_000, age_days: 400 };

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
