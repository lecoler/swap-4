import { describe, expect, it } from 'vitest';
import { decodeFunctionData, encodeFunctionResult } from 'viem';
import { BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/internal-market-aggregator';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import {
  hashBscInternalAggregatorRoute,
  quoteBscInternalAggregatorFixedRoute,
  type BscInternalAggregatorReadClient,
} from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-client';
import { BSC_INTERNAL_AGGREGATOR_QUOTE_ABI } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-quote-abi';
import { assertSuccessfulBscInternalAggregatorQuote } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-quote';
import { buildBscInternalAggregatorIntent } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-intent';

const hash = `0x${'12'.repeat(32)}` as const;
const main = '0x1111111111111111111111111111111111111111' as const;
const route = {
  legs: [{
    protocolType: 7,
    venueKey: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.venues.cheese.venueKey,
    adapter: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.internalMarketAdapter,
    tokenIn: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c' as const,
    tokenOut: main,
    pool: main,
    fee: 0,
    adapterData: '0x' as const,
    poolHops: 1,
  }],
  poolHopCount: 1,
  routeHash: hash,
};

describe('BSC 内盘聚合 RPC client', () => {
  it('hashRoute 使用最小 ABI 编码并解码 bytes32', async () => {
    let called = false;
    const client: BscInternalAggregatorReadClient = {
      async call(input) {
        called = true;
        const decoded = decodeFunctionData({ abi: BSC_INTERNAL_AGGREGATOR_QUOTE_ABI, data: input.data });
        expect(decoded.functionName).toBe('hashRoute');
        expect(input.to).toBe(BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.quoteEngine);
        return {
          data: encodeFunctionResult({
            abi: BSC_INTERNAL_AGGREGATOR_QUOTE_ABI,
            functionName: 'hashRoute',
            result: hash,
          }),
        };
      },
    };

    await expect(hashBscInternalAggregatorRoute({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      route: { ...route, routeHash: `0x${'00'.repeat(32)}` },
      client,
    })).resolves.toBe(hash);
    expect(called).toBe(true);
  });

  it('固定路线询价保留 Native QuoteParams 零地址并传入当前滑点', async () => {
    const params = { tokenIn: ZERO_ADDRESS as `0x${string}`, tokenOut: main, amountIn: 100n, amountOut: 0n, feeMode: 0 as const };
    const result = {
      ok: true,
      route,
      amountIn: 100n,
      amountOut: 1_000n,
      amountOutMin: 900n,
      requiredAmountIn: 0n,
      maxAmountIn: 0n,
      feeAmount: 0n,
      feeToken: ZERO_ADDRESS as `0x${string}`,
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: `0x${'00'.repeat(32)}` as const,
    };
    const client: BscInternalAggregatorReadClient = {
      async call(input) {
        const decoded = decodeFunctionData({ abi: BSC_INTERNAL_AGGREGATOR_QUOTE_ABI, data: input.data });
        expect(decoded.functionName).toBe('quoteRouteExactInput');
        expect(decoded.args?.[0]).toMatchObject({ tokenIn: ZERO_ADDRESS, amountIn: 100n, feeMode: 0 });
        expect(decoded.args?.[2]).toBe(100);
        return {
          data: encodeFunctionResult({
            abi: BSC_INTERNAL_AGGREGATOR_QUOTE_ABI,
            functionName: 'quoteRouteExactInput',
            result,
          }),
        };
      },
    };

    await expect(quoteBscInternalAggregatorFixedRoute({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      params,
      route,
      slippageBps: 100,
      client,
    })).resolves.toMatchObject({ amountOut: 1_000n, amountOutMin: 900n });
  });

  it.each([0n, 1_001n])('raw amountOutMin=%s 不参与成功报价校验', (rawAmountOutMin) => {
    const inputToken = route.legs[0]!.tokenIn;
    const intent = buildBscInternalAggregatorIntent({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match: { kind: 'cheese', mainTokenAddress: main, raisedTokenAddress: ZERO_ADDRESS, isSell: false },
      inputToken: { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', name: 'BNB', decimals: 18 },
      outputToken: { chainId: 56, address: main, symbol: 'MAIN', name: 'MAIN', decimals: 18 },
      actualRaisedTokenAddress: ZERO_ADDRESS,
      capabilityRevision: 'revision',
      quoteSide: 'exactIn',
    })!;
    expect(intent.routeInputTokenAddress).toBe(inputToken);
    const params = { tokenIn: ZERO_ADDRESS as `0x${string}`, tokenOut: main, amountIn: 100n, amountOut: 0n, feeMode: 0 as const };
    expect(() => assertSuccessfulBscInternalAggregatorQuote({
      params,
      route,
      intent,
      quote: {
        ok: true,
        route,
        amountIn: 100n,
        amountOut: 1_000n,
        amountOutMin: rawAmountOutMin,
        requiredAmountIn: 0n,
        maxAmountIn: 0n,
        feeAmount: 0n,
        feeToken: ZERO_ADDRESS as `0x${string}`,
        candidateCount: 1n,
        failedCandidateCount: 0n,
        reason: `0x${'00'.repeat(32)}`,
      },
    })).not.toThrow();
  });

  it('ok=false、零输出或未知成功 reason 均拒绝进入可执行报价', () => {
    const intent = buildBscInternalAggregatorIntent({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match: { kind: 'cheese', mainTokenAddress: main, raisedTokenAddress: ZERO_ADDRESS, isSell: false },
      inputToken: { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', name: 'BNB', decimals: 18 },
      outputToken: { chainId: 56, address: main, symbol: 'MAIN', name: 'MAIN', decimals: 18 },
      actualRaisedTokenAddress: ZERO_ADDRESS,
      capabilityRevision: 'revision',
      quoteSide: 'exactIn',
    })!;
    const params = { tokenIn: ZERO_ADDRESS as `0x${string}`, tokenOut: main, amountIn: 100n, amountOut: 0n, feeMode: 0 as const };
    const validQuote = {
      ok: true,
      route,
      amountIn: 100n,
      amountOut: 1_000n,
      amountOutMin: 900n,
      requiredAmountIn: 0n,
      maxAmountIn: 0n,
      feeAmount: 0n,
      feeToken: ZERO_ADDRESS as `0x${string}`,
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: `0x${'00'.repeat(32)}` as const,
    };
    expect(() => assertSuccessfulBscInternalAggregatorQuote({
      params, route, intent, quote: { ...validQuote, ok: false },
    })).toThrow('NO_ROUTE');
    expect(() => assertSuccessfulBscInternalAggregatorQuote({
      params, route, intent, quote: { ...validQuote, amountOut: 0n },
    })).toThrow('QUOTE_INVALID');
    expect(() => assertSuccessfulBscInternalAggregatorQuote({
      params,
      route,
      intent,
      quote: { ...validQuote, reason: `0x${'ff'.repeat(32)}` },
    })).toThrow('QUOTE_REASON_UNEXPECTED');
  });
});
