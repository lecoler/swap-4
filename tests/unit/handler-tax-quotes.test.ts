import { decodeFunctionData, encodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import {
  buildHandlerTaxBuyQuoteItem,
  buildHandlerTaxSellQuoteItem,
  hasCompleteHandlerTaxRoutes,
} from '../../src/ecosystems/evm/domains/handler/handler-tax-quotes';
import { QUOTE_ENGINE_ABI } from '../../src/ecosystems/evm/domains/routefi/onchain/abi';
import { FeeMode } from '../../src/ecosystems/evm/domains/routefi/onchain/types';
import type { RouteFiOnchainQuoteResult } from '../../src/ecosystems/evm/domains/routefi/onchain/types';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const token: Token = {
  chainId: 56,
  address: '0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444',
  symbol: 'MEME',
  decimals: 18,
};

function quote(tokenIn: `0x${string}`, tokenOut: `0x${string}`, amountOut = 1_000n): RouteFiOnchainQuoteResult {
  return {
    ok: true,
    route: {
      legs: [{
        protocolType: 0,
        venueKey: `0x${'1'.repeat(64)}`,
        adapter: '0x1111111111111111111111111111111111111111',
        tokenIn,
        tokenOut,
        pool: '0x2222222222222222222222222222222222222222',
        fee: 0,
        adapterData: '0x',
        poolHops: 1,
      }],
      poolHopCount: 1,
      routeHash: `0x${'2'.repeat(64)}`,
    },
    amountIn: 1n,
    amountOut,
    amountOutMin: 1n,
    requiredAmountIn: 1n,
    maxAmountIn: 1n,
    feeAmount: 0n,
    feeToken: ZERO_ADDRESS,
    candidateCount: 1n,
    failedCandidateCount: 0n,
    reason: `0x${'0'.repeat(64)}`,
  };
}

describe('Handler tax quote preparation', () => {
  it('exposes the RouteFi route hashing call used by reverse tax routes', () => {
    const route = quote(ZERO_ADDRESS, token.address).route;

    expect(() => encodeFunctionData({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'hashRoute',
      args: [route],
    })).not.toThrow();
  });

  it('builds direction-correct buy and sell quote calls', () => {
    const buyItem = buildHandlerTaxBuyQuoteItem({ chainId: 56, targetToken: token });
    const sellItem = buildHandlerTaxSellQuoteItem({ chainId: 56, targetToken: token, amountIn: 1_000n });

    expect(buyItem?.id).toBe(`handler.taxBuyQuote.${token.address.toLowerCase()}`);
    expect(sellItem?.id).toBe(`handler.taxSellQuote.${token.address.toLowerCase()}`);

    const buy = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: buyItem!.callData });
    const sell = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: sellItem!.callData });
    expect(buy.functionName).toBe('quoteBestExactInput');
    expect(sell.functionName).toBe('quoteBestExactInput');
    if (buy.functionName !== 'quoteBestExactInput' || sell.functionName !== 'quoteBestExactInput') return;
    expect(buy.args?.[0]).toMatchObject({
      tokenIn: ZERO_ADDRESS,
      feeMode: FeeMode.FROM_INPUT,
    });
    expect(buy.args?.[0].tokenOut.toLowerCase()).toBe(token.address.toLowerCase());
    expect(sell.args?.[0]).toMatchObject({
      tokenOut: ZERO_ADDRESS,
      amountIn: 1_000n,
      feeMode: FeeMode.FROM_OUTPUT,
    });
    expect(sell.args?.[0].tokenIn.toLowerCase()).toBe(token.address.toLowerCase());
  });

  it('requires two continuous non-empty routes before using provided-route tax simulation', () => {
    const buyQuote = quote(ZERO_ADDRESS, token.address);
    const sellQuote = quote(token.address, ZERO_ADDRESS);

    expect(hasCompleteHandlerTaxRoutes({ buyQuote, sellQuote }, token.address)).toBe(true);
    expect(hasCompleteHandlerTaxRoutes({ buyQuote }, token.address)).toBe(false);
    expect(hasCompleteHandlerTaxRoutes({ buyQuote: { ...buyQuote, amountOut: 0n }, sellQuote }, token.address)).toBe(false);
    expect(hasCompleteHandlerTaxRoutes({ buyQuote, sellQuote: quote(token.address, token.address) }, token.address)).toBe(false);
  });
});
