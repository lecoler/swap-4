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
  buildHandlerTaxBuyQuoteFromSellHashItem,
  buildHandlerTaxBuyQuoteFromRouteItem,
  buildHandlerTaxBuyQuoteItem,
  buildHandlerTaxBuyRouteHashFromSellQuoteItem,
  buildHandlerTaxReverseHashItem,
  buildHandlerTaxReverseQuoteItem,
  hasCompleteHandlerTaxRoutes,
} from '../../src/ecosystems/evm/domains/handler/handler-tax-quotes';
import { reverseHandlerTaxRoute } from '../../src/ecosystems/evm/domains/handler/handler-tax-route-pair';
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
const USDT = '0x55d398326f99059fF775485246999027B3197955';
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
        adapterData: encodeAbiParameters(V2_PATH, [[tokenIn, tokenOut]]),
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

  it('builds a direction-correct buy quote call', () => {
    const buyItem = buildHandlerTaxBuyQuoteItem({ chainId: 56, targetToken: token });

    expect(buyItem?.id).toBe(`handler.taxBuyQuote.${token.address.toLowerCase()}`);

    const buy = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: buyItem!.callData });
    expect(buy.functionName).toBe('quoteBestExactInput');
    if (buy.functionName !== 'quoteBestExactInput') return;
    expect(buy.args?.[0]).toMatchObject({
      tokenIn: ZERO_ADDRESS,
      feeMode: FeeMode.FROM_INPUT,
    });
    expect(buy.args?.[0].tokenOut.toLowerCase()).toBe(token.address.toLowerCase());
  });

  it('re-quotes a reusable buy route at the fixed tax sample instead of reusing its old amountOut', () => {
    const reusable = quote(WBNB, token.address, 99_999n);
    const item = buildHandlerTaxBuyQuoteFromRouteItem({
      chainId: 56,
      targetToken: token,
      route: reusable.route,
    });
    const decoded = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: item!.callData });
    expect(decoded.functionName).toBe('quoteRouteExactInput');
    if (decoded.functionName !== 'quoteRouteExactInput') return;
    expect(decoded.args[0]).toMatchObject({
      tokenIn: ZERO_ADDRESS,
      amountIn: 1_000_000_000_000_000n,
      feeMode: FeeMode.FROM_INPUT,
    });
    expect(decoded.args[0].tokenOut.toLowerCase()).toBe(token.address.toLowerCase());
    expect(decoded.args[1].routeHash).toBe(reusable.route.routeHash);
  });

  it('reuses a V2 token-to-base seed route as the paired sell route', () => {
    const sellQuote = quote(token.address, WBNB, 500n);
    sellQuote.route.legs[0].adapterData = encodeAbiParameters(V2_PATH, [[token.address, WBNB]]);
    const hashItem = buildHandlerTaxBuyRouteHashFromSellQuoteItem({
      chainId: 56,
      targetToken: token,
      sellQuote,
      baseToken: WBNB,
    });

    expect(hashItem?.id).toBe(`handler.taxBuyRouteHashFromSell.${token.address.toLowerCase()}`);
    const hashCall = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: hashItem!.callData });
    expect(hashCall.functionName).toBe('hashRoute');
    if (hashCall.functionName !== 'hashRoute') return;
    expect(hashCall.args[0].legs[0].tokenIn.toLowerCase()).toBe(WBNB.toLowerCase());
    expect(hashCall.args[0].legs[0].tokenOut.toLowerCase()).toBe(token.address.toLowerCase());

    const buyRouteHash = `0x${'b'.repeat(64)}` as const;
    const hashed = hashItem!.decode(encodeFunctionResult({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'hashRoute',
      result: buyRouteHash,
    }));
    const buyItem = buildHandlerTaxBuyQuoteFromSellHashItem({ chainId: 56, hashedRoute: hashed });
    const buyCall = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: buyItem!.callData });
    expect(buyCall.functionName).toBe('quoteRouteExactInput');
    if (buyCall.functionName !== 'quoteRouteExactInput') return;
    expect(buyCall.args[0]).toMatchObject({
      tokenIn: ZERO_ADDRESS,
      amountIn: 1_000_000_000_000_000n,
      feeMode: FeeMode.FROM_INPUT,
    });
    expect(buyCall.args[1].routeHash).toBe(buyRouteHash);
    const entry = buyItem!.decode(encodeFunctionResult({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'quoteRouteExactInput',
      result: quote(WBNB, token.address),
    }));
    expect(entry.sellQuote).toBe(sellQuote);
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
    expect(hasCompleteHandlerTaxRoutes({
      buyQuote,
      sellQuote: {
        ...sellQuote,
        route: {
          ...sellQuote.route,
          legs: [{ ...sellQuote.route.legs[0], pool: '0x9999999999999999999999999999999999999999' }],
        },
      },
    }, token.address)).toBe(false);
  });

  it('accepts complete reverse routes that contain multiple continuous pool legs', () => {
    const buyQuote = quote(WBNB, token.address);
    buyQuote.route = {
      legs: [
        {
          ...buyQuote.route.legs[0],
          tokenIn: WBNB,
          tokenOut: USDT,
          pool: '0x3333333333333333333333333333333333333333',
          adapterData: encodeAbiParameters(V2_PATH, [[WBNB, USDT]]),
        },
        {
          ...buyQuote.route.legs[0],
          tokenIn: USDT,
          tokenOut: token.address,
          pool: '0x4444444444444444444444444444444444444444',
          adapterData: encodeAbiParameters(V2_PATH, [[USDT, token.address]]),
        },
      ],
      poolHopCount: 2,
      routeHash: `0x${'7'.repeat(64)}`,
    };
    const reversed = reverseHandlerTaxRoute(buyQuote.route);
    expect(reversed.ok).toBe(true);
    if (!reversed.ok) return;
    const sellQuote = {
      ...quote(token.address, WBNB),
      route: { ...reversed.route, routeHash: `0x${'8'.repeat(64)}` as `0x${string}` },
    };

    expect(hasCompleteHandlerTaxRoutes({ buyQuote, sellQuote }, token.address, WBNB)).toBe(true);
  });
});
