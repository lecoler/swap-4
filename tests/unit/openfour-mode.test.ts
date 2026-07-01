import { describe, expect, it } from 'vitest';
import type { InternalPoolMatch } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import { getOpenFourContracts } from '../../src/ecosystems/evm/domains/quotes/internal/openfour-contracts';
import { buildOpenFourAmountRefreshPlan, buildOpenFourInitPlan } from '../../src/ecosystems/evm/features/swap/modes/openfour/openfour-mode';

const match: InternalPoolMatch = {
  kind: 'openfour',
  mainTokenAddress: '0x3333333333333333333333333333333333333333',
  raisedTokenAddress: '0x0000000000000000000000000000000000000000',
  isSell: false,
};

describe('openfour mode', () => {
  it('builds init aggregate3 with tokens, tokenPhase, snapshot and optional allowance', () => {
    const plan = buildOpenFourInitPlan({
      chainId: 56,
      match,
      owner: '0x1111111111111111111111111111111111111111',
      inputTokenAddress: '0x2222222222222222222222222222222222222222',
    });

    expect(plan.items.map((item) => item.id)).toEqual([
      'openfour.tokens',
      'openfour.tokenPhase',
      'openfour.snapshot',
      `allowance.0x2222222222222222222222222222222222222222.${getOpenFourContracts(56)?.contract.toLowerCase()}`,
    ]);
  });

  it('builds sell exactOut refresh with only snapshot', () => {
    const plan = buildOpenFourAmountRefreshPlan({
      chainId: 56,
      match: { ...match, isSell: true },
      quoteSide: 'exactOut',
      trader: '0x1111111111111111111111111111111111111111',
      inputAmount: 0n,
      outputAmount: 100n,
    });

    expect(plan.items.map((item) => item.id)).toEqual(['openfour.snapshot']);
  });

  it('builds buy exactIn refresh with snapshot and estimateBuyByBudget', () => {
    const plan = buildOpenFourAmountRefreshPlan({
      chainId: 56,
      match,
      quoteSide: 'exactIn',
      trader: '0x1111111111111111111111111111111111111111',
      inputAmount: 100n,
      outputAmount: 0n,
    });

    expect(plan.items.map((item) => item.id)).toEqual(['openfour.snapshot', 'openfour.estimateBuyByBudget']);
  });
});
