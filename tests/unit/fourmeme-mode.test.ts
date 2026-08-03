import { describe, expect, it } from 'vitest';
import type { InternalPoolMatch } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import { getFourMemeContracts } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-contracts';
import {
  buildFourMemeAmountRefreshPlan,
  buildFourMemeInitPlan,
} from '../../src/ecosystems/evm/features/swap/modes/fourmeme/fourmeme-mode';

const match: InternalPoolMatch = {
  kind: 'fourmeme',
  mainTokenAddress: '0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444',
  raisedTokenAddress: '0x0000000000000000000000000000000000000000',
  isSell: false,
};

describe('fourmeme mode', () => {
  it('builds init aggregate3 with _tokenInfos and optional allowance', () => {
    const plan = buildFourMemeInitPlan({
      chainId: 56,
      match,
      owner: '0x1111111111111111111111111111111111111111',
      inputTokenAddress: '0x2222222222222222222222222222222222222222',
    });

    expect(plan.items.map((item) => item.id)).toEqual([
      'fourmeme.tokenInfo',
      `allowance.0x2222222222222222222222222222222222222222.${getFourMemeContracts(56)?.contract.toLowerCase()}`,
    ]);
  });

  it('builds sell exactOut refresh with only _tokenInfos', () => {
    const plan = buildFourMemeAmountRefreshPlan({
      chainId: 56,
      match: { ...match, isSell: true },
      quoteSide: 'exactOut',
      inputAmount: 0n,
      outputAmount: 100n,
    });

    expect(plan.items.map((item) => item.id)).toEqual(['fourmeme.tokenInfo']);
  });

  it('builds buy exactIn refresh with _tokenInfos and tryBuy', () => {
    const plan = buildFourMemeAmountRefreshPlan({
      chainId: 56,
      match,
      quoteSide: 'exactIn',
      inputAmount: 100n,
      outputAmount: 0n,
    });

    expect(plan.items.map((item) => item.id)).toEqual(['fourmeme.tokenInfo', 'fourmeme.tryBuy']);
  });
});
