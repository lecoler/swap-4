import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import type { InternalPoolMatch } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import { getFourMemeContracts } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-contracts';
import { fourMemeQuoteAbi } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-quote-abi';
import {
  buildFourMemeAmountRefreshPlan,
  buildFourMemeInitPlan,
  buildFourMemeNativeBuyQuotePlan,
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
      execution: 'direct',
      raisedTokenAddress: match.raisedTokenAddress,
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
      execution: 'direct',
      raisedTokenAddress: match.raisedTokenAddress,
    });

    expect(plan.items.map((item) => item.id)).toEqual(['fourmeme.tokenInfo', 'fourmeme.tryBuy']);
  });

  it('builds a two-stage native buy quote through calcTokenOut and tryBuy', () => {
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436' as const;
    const firstPlan = buildFourMemeAmountRefreshPlan({
      chainId: 56,
      match: { ...match, raisedTokenAddress },
      quoteSide: 'exactIn',
      inputAmount: 100n,
      outputAmount: 0n,
      execution: 'native-buy',
      raisedTokenAddress,
    });
    const firstCall = decodeFunctionData({
      abi: fourMemeQuoteAbi,
      data: firstPlan.items[1].callData,
    });
    const secondPlan = buildFourMemeNativeBuyQuotePlan({
      chainId: 56,
      match: { ...match, raisedTokenAddress },
      quoteAmount: 250n,
    });
    const secondCall = decodeFunctionData({
      abi: fourMemeQuoteAbi,
      data: secondPlan.items[0].callData,
    });

    expect(firstPlan.items.map((item) => item.id)).toEqual([
      'fourmeme.tokenInfo',
      'fourmeme.calcTokenOut',
    ]);
    expect(firstCall.functionName).toBe('calcTokenOut');
    expect(firstCall.args[0].toLowerCase()).toBe(raisedTokenAddress);
    expect(firstCall.args[1]).toBe(100n);
    expect(secondPlan.items.map((item) => item.id)).toEqual(['fourmeme.bridgeTryBuy']);
    expect(secondCall.functionName).toBe('tryBuy');
    expect(secondCall.args[0].toLowerCase()).toBe(match.mainTokenAddress);
    expect(secondCall.args.slice(1)).toEqual([0n, 250n]);
  });
});
