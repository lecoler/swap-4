import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { InternalPoolMatch } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import { getFlapContracts } from '../../src/ecosystems/evm/domains/quotes/internal/flap-contracts';
import { flapQuoteAbi } from '../../src/ecosystems/evm/domains/quotes/internal/flap-quote-abi';
import { buildFlapAmountRefreshPlan, buildFlapInitPlan } from '../../src/ecosystems/evm/features/swap/modes/flap/flap-mode';

const match: InternalPoolMatch = {
  kind: 'flap',
  mainTokenAddress: '0xa0c9769fcaaf40338514ec6401def4d8bbd07777',
  raisedTokenAddress: '0x0000000000000000000000000000000000000000',
  isSell: false,
};

describe('flap mode', () => {
  it('builds init aggregate3 with getTokenV7 and optional allowance', () => {
    const plan = buildFlapInitPlan({
      chainId: 56,
      match,
      owner: '0x1111111111111111111111111111111111111111',
      inputTokenAddress: '0x2222222222222222222222222222222222222222',
    });

    expect(plan.items.map((item) => item.id)).toEqual([
      'flap.getTokenV7',
      `allowance.0x2222222222222222222222222222222222222222.${getFlapContracts(56)?.contract.toLowerCase()}`,
    ]);
  });

  it('builds amount refresh with getTokenV7 and quoteExactInput', () => {
    const plan = buildFlapAmountRefreshPlan({
      chainId: 56,
      match,
      inputAmount: 100n,
      execution: 'direct',
      raisedTokenAddress: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
    });

    expect(plan.items.map((item) => item.id)).toEqual(['flap.getTokenV7', 'flap.quoteExactInput']);
  });

  it('uses the native sentinel for a Portal native-buy quote', () => {
    const plan = buildFlapAmountRefreshPlan({
      chainId: 56,
      match: {
        ...match,
        raisedTokenAddress: '0x02fca66c1d1afb4e2a7884261eb00f63598a7436',
      },
      inputAmount: 100n,
      execution: 'native-buy',
      raisedTokenAddress: '0x02fca66c1d1afb4e2a7884261eb00f63598a7436',
    });
    const call = decodeFunctionData({
      abi: flapQuoteAbi,
      data: plan.items[1].callData,
    });
    const params = call.args[0];

    expect(params.inputToken.toLowerCase()).toBe(ZERO_ADDRESS);
    expect(params.outputToken.toLowerCase()).toBe(match.mainTokenAddress);
    expect(params.inputAmount).toBe(100n);
  });
});
