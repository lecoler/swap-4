import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  encodeFunctionResult,
  parseAbiParameters,
} from 'viem';
import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import {
  buildHandlerTaxBuyQuoteItem,
  buildHandlerTaxReverseHashItem,
  buildHandlerTaxReverseQuoteItem,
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
const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const V2_PATH = parseAbiParameters('address[] path');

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

  it('hashes a reversed V2 route before building a route-specific sell quote', () => {
    const buyQuote = quote(WBNB, token.address);
    buyQuote.route.legs[0].adapterData = encodeAbiParameters(V2_PATH, [[WBNB, token.address]]);
    const hashItem = buildHandlerTaxReverseHashItem({ chainId: 56, targetToken: token, buyQuote });

    expect(hashItem?.id).toBe(`handler.taxReverseHash.${token.address.toLowerCase()}`);
    const hashCall = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: hashItem!.callData });
    expect(hashCall.functionName).toBe('hashRoute');
    if (hashCall.functionName !== 'hashRoute') return;
    expect(hashCall.args[0]).toMatchObject({
      routeHash: `0x${'0'.repeat(64)}`,
    });
    expect(hashCall.args[0].legs[0].tokenIn.toLowerCase()).toBe(token.address.toLowerCase());
    expect(hashCall.args[0].legs[0].tokenOut.toLowerCase()).toBe(WBNB.toLowerCase());

    const reverseHash = `0x${'a'.repeat(64)}` as const;
    const hashEntry = hashItem!.decode(encodeFunctionResult({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'hashRoute',
      result: reverseHash,
    }));
    expect(hashEntry).toMatchObject({ token, buyQuote, routeHash: reverseHash });
    expect(hashEntry.reverseRoute.routeHash).toBe(reverseHash);

    const quoteItem = buildHandlerTaxReverseQuoteItem({ chainId: 56, hashedRoute: hashEntry });
    expect(quoteItem?.id).toBe(`handler.taxReverseQuote.${token.address.toLowerCase()}`);
    const reverseQuoteCall = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: quoteItem!.callData });
    expect(reverseQuoteCall.functionName).toBe('quoteRouteExactInput');
    if (reverseQuoteCall.functionName !== 'quoteRouteExactInput') return;
    expect(reverseQuoteCall.args[0]).toMatchObject({
      tokenOut: ZERO_ADDRESS,
      amountIn: buyQuote.amountOut,
      feeMode: FeeMode.FROM_OUTPUT,
    });
    expect(reverseQuoteCall.args[0].tokenIn.toLowerCase()).toBe(token.address.toLowerCase());
    expect(reverseQuoteCall.args[1].routeHash).toBe(reverseHash);
  });

  it('does not build reverse-route calls from invalid inputs', () => {
    const buyQuote = quote(WBNB, token.address);
    buyQuote.route.legs[0].adapterData = '0x1234';
    expect(buildHandlerTaxReverseHashItem({ chainId: 56, targetToken: token, buyQuote })).toBeUndefined();

    const validBuyQuote = quote(WBNB, token.address, 0n);
    validBuyQuote.route.legs[0].adapterData = encodeAbiParameters(V2_PATH, [[WBNB, token.address]]);
    expect(buildHandlerTaxReverseHashItem({ chainId: 56, targetToken: token, buyQuote: validBuyQuote })).toBeUndefined();

    const reverseRoute = quote(token.address, WBNB).route;
    expect(buildHandlerTaxReverseQuoteItem({
      chainId: 56,
      hashedRoute: { token, buyQuote: quote(WBNB, token.address), reverseRoute, routeHash: `0x${'0'.repeat(64)}` },
    })).toBeUndefined();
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
