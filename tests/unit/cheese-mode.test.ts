import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getCheeseContracts } from '../../src/ecosystems/evm/domains/quotes/internal/cheese-contracts';
import type { InternalPoolMatch } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import {
  buildCheeseInitPlan,
} from '../../src/ecosystems/evm/features/swap/modes/cheese/cheese-mode';

const mainToken: Token = {
  chainId: 56,
  address: '0x6977804F1B60068Fd2F575BfD647a90739c36666',
  symbol: 'CHEESE',
  decimals: 18,
};
const usdc: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'USDC',
  decimals: 6,
};

function match(quoteToken = ZERO_ADDRESS, isSell = false): InternalPoolMatch {
  return {
    kind: 'cheese',
    mainTokenAddress: mainToken.address,
    raisedTokenAddress: quoteToken as `0x${string}`,
    isSell,
  };
}

describe('Cheese mode', () => {
  it('builds init with pool state and input-token allowance to PoolManager', () => {
    const plan = buildCheeseInitPlan({
      chainId: 56,
      match: match(usdc.address),
      owner: '0x5555555555555555555555555555555555555555',
      inputTokenAddress: usdc.address,
    });

    expect(plan.items.map((item) => item.id)).toEqual([
      'cheese.pool',
      `allowance.${usdc.address}.${getCheeseContracts(56)?.contract.toLowerCase()}`,
    ]);
  });
});
