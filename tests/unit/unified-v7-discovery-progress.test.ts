import {
  decodeFunctionData,
  encodeFunctionResult,
  getAddress,
} from 'viem';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import {
  clearUnifiedRouteCacheForTests,
  setUnifiedRouteCache,
  type UnifiedRouteCacheIdentity,
} from '../../src/ecosystems/evm/domains/unified/core/route-cache';
import type {
  UnifiedExactOutputPlan,
  UnifiedExecutionPlan,
} from '../../src/ecosystems/evm/domains/unified/core/types';
import { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { UnifiedSinglePlanV7QuoteSource } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/quote-source';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { buildBscInternalAggregatorIntent } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-intent';
import { BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/internal-market-aggregator';

const rpcCallMock = vi.hoisted(() => vi.fn());
const detailsMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock('../../src/ecosystems/evm/domains/unified/core/rpc-client', () => ({
  createUnifiedQuoteRpcClient: () => ({ call: rpcCallMock }),
}));

vi.mock('../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-details', () => ({
  loadBscInternalAggregatorDetails: detailsMock,
}));

const TOKEN_IN = '0x55d398326f99059fF775485246999027B3197955' as const;
const TOKEN_OUT = '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d' as const;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as const;
const ZERO_HASH = `0x${'0'.repeat(64)}` as const;

function plan(amountOut: bigint, routeByte: string): UnifiedExecutionPlan {
  const routeHash = `0x${routeByte.repeat(64)}` as const;
  return {
    mainRoute: {
      legs: [{
        protocolType: 0,
        venueKey: ZERO_HASH,
        adapter: '0x1111111111111111111111111111111111111111',
        tokenIn: TOKEN_IN,
        tokenOut: TOKEN_OUT,
        pool: '0x2222222222222222222222222222222222222222',
        fee: 25,
        adapterData: '0x',
        poolHops: 1,
      }],
      poolHopCount: 1,
      routeHash,
    },
    feeRoute: { legs: [], poolHopCount: 0, routeHash: ZERO_HASH },
    feeAnchor: ZERO_ADDRESS,
    feeSettlement: ZERO_ADDRESS,
    sourceFeeAmount: 0n,
    expectedUserAmountOut: amountOut,
    userAmountOutMin: amountOut - 1n,
    expectedSettledFee: 0n,
    feeAmountOutMin: 0n,
    behaviorFlags: 0n,
    planHash: routeHash,
  };
}

function exactOutputPlan(
  requiredAmountIn: bigint,
  maxAmountIn: bigint,
  routeByte: string,
): UnifiedExactOutputPlan {
  const routeHash = `0x${routeByte.repeat(64)}` as const;
  const outputToken = '0x858552b90a876e72c8ffdf4630ac2ed6c267ffff' as const;
  return {
    executionPlan: {
      ...plan(10n * 10n ** 18n, routeByte),
      mainRoute: {
        legs: [{
          protocolType: 7,
          venueKey: ZERO_HASH,
          adapter: BSC_UNIFIED_V7_PROFILE.internalAdapter,
          tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
          tokenOut: outputToken,
          pool: outputToken,
          fee: 0,
          adapterData: '0x',
          poolHops: 1,
        }],
        poolHopCount: 1,
        routeHash,
      },
      planHash: routeHash,
    },
    requiredAmountIn,
    maxAmountIn,
    planHash: routeHash,
  };
}

function context(payAmount: string): QuoteRequestContext {
  return {
    chainId: 56,
    inputToken: { chainId: 56, address: TOKEN_IN, symbol: 'USDT', name: 'USDT', decimals: 18 },
    outputToken: { chainId: 56, address: TOKEN_OUT, symbol: 'USDC', name: 'USDC', decimals: 18 },
    payAmount,
    receiveAmount: '',
    quoteSide: 'exactIn',
    slippageBps: 100,
    feeMode: 'FROM_INPUT',
  };
}

function identity(): UnifiedRouteCacheIdentity {
  return {
    chainId: 56,
    protocolVersion: BSC_UNIFIED_V7_PROFILE.protocolVersion,
    quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
    executor: BSC_UNIFIED_V7_PROFILE.executor,
    tokenIn: TOKEN_IN,
    tokenOut: TOKEN_OUT,
    quoteSide: 'exactIn',
    mode: 'standard',
    profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
    abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
  };
}

describe('Unified V7 amount-change discovery', () => {
  afterEach(() => {
    clearUnifiedRouteCacheForTests();
    rpcCallMock.mockReset();
    detailsMock.mockReset().mockResolvedValue(undefined);
  });

  it('returns internal quotes without starting or waiting for detail reads', async () => {
    const request = context('2');
    request.internalAggregatorIntent = buildBscInternalAggregatorIntent({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match: { kind: 'openfour', mainTokenAddress: TOKEN_OUT, raisedTokenAddress: TOKEN_IN, isSell: false },
      inputToken: request.inputToken, outputToken: request.outputToken,
      actualRaisedTokenAddress: TOKEN_IN, quoteSide: 'exactIn',
      capabilityRevision: 'test', openFourAntiSniperEnabled: false,
    });
    const cachedPlan = plan(20n, '1');
    await setUnifiedRouteCache({
      identity: { ...identity(), mode: 'internal' }, plan: cachedPlan,
      routeHash: cachedPlan.mainRoute.routeHash, origin: 'trade', lastUsedAt: Date.now(),
      lastBestDiscoveryAmountKey: 'exactIn:1000000000000000000',
    });
    const completeQuotes: Array<() => void> = [];
    rpcCallMock.mockImplementation(({ data }: { data: `0x${string}` }) => {
      const { functionName } = decodeFunctionData({ abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI, data });
      return new Promise((resolve) => {
        completeQuotes.push(() => resolve({ data: encodeFunctionResult({
          abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI, functionName,
          result: [true, cachedPlan, ZERO_HASH],
        }) }));
      });
    });
    const pending = new UnifiedSinglePlanV7QuoteSource().quote(request, { requestKey: 'parallel-internal' });
    await vi.waitFor(() => {
      expect(completeQuotes).toHaveLength(2);
      expect(detailsMock).not.toHaveBeenCalled();
    });
    completeQuotes.forEach((complete) => complete());
    const result = await pending;
    expect(result.preview?.route?.advancedDetails).toMatchObject({
      routeHash: cachedPlan.mainRoute.routeHash,
      poolHopCount: 1,
      legs: [expect.objectContaining({ poolAddress: '0x2222222222222222222222222222222222222222',
        tokenIn: getAddress(TOKEN_IN), tokenOut: getAddress(TOKEN_OUT), fee: 25 })],
    });
    expect(detailsMock).not.toHaveBeenCalled();
  });

  it('publishes the current-amount cached route before immediately applying completed full discovery', async () => {
    const cachedPlan = plan(20n, '1');
    const discoveredPlan = plan(30n, '2');
    await setUnifiedRouteCache({
      identity: identity(),
      plan: cachedPlan,
      routeHash: cachedPlan.mainRoute.routeHash,
      origin: 'trade',
      lastUsedAt: Date.now(),
      lastPriceBestDiscoveredAt: Date.now(),
      lastBestDiscoveryAmountKey: 'exactIn:1000000000000000000',
      lastBestDiscoveryAttemptedAt: Date.now(),
    });

    let finishDiscovery: (() => void) | undefined;
    rpcCallMock.mockImplementation(({ data }: { data: `0x${string}` }) => {
      const decoded = decodeFunctionData({ abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI, data });
      const selectedPlan = decoded.functionName === 'quoteCachedExactInputV7' ? cachedPlan : discoveredPlan;
      const response = {
        data: encodeFunctionResult({
          abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
          functionName: decoded.functionName,
          result: [true, selectedPlan, ZERO_HASH],
        }),
      };
      if (decoded.functionName === 'quoteCachedExactInputV7') return Promise.resolve(response);
      return new Promise((resolve) => {
        finishDiscovery = () => resolve(response);
      });
    });

    const onProgress = vi.fn();
    const pending = new UnifiedSinglePlanV7QuoteSource().quote(context('2'), {
      requestKey: 'amount-2',
      onProgress,
    });

    await vi.waitFor(() => expect(onProgress).toHaveBeenCalledOnce());
    expect(onProgress.mock.calls[0]?.[0]).toMatchObject({
      requestKey: 'amount-2',
      outputAmount: '20',
      provisional: true,
    });

    expect(finishDiscovery).toBeTypeOf('function');
    finishDiscovery?.();
    const finalQuote = await pending;
    expect(finalQuote).toMatchObject({
      requestKey: 'amount-2',
      outputAmount: '30',
    });
    expect(finalQuote.provisional).toBeUndefined();
    expect(rpcCallMock).toHaveBeenCalledTimes(2);
  });

  it('reprices an internal Exact Output discovery on its fixed route before exposing the amount', async () => {
    const discoveredPlan = exactOutputPlan(596_000_000_000n, 656_000_000_000n, '3');
    const verifiedPlan = exactOutputPlan(64_000_000_000n, 71_000_000_000n, '3');
    const outputToken = discoveredPlan.executionPlan.mainRoute.legs[0]!.tokenOut;
    const internalContext: QuoteRequestContext = {
      chainId: 56,
      inputToken: {
        chainId: 56,
        address: ZERO_ADDRESS,
        symbol: 'BNB',
        name: 'BNB',
        decimals: 18,
      },
      outputToken: {
        chainId: 56,
        address: outputToken,
        symbol: 'MBanana',
        name: 'MBanana',
        decimals: 18,
      },
      payAmount: '',
      receiveAmount: '10',
      quoteSide: 'exactOut',
      slippageBps: 100,
      feeMode: 'FROM_INPUT',
      internalAggregatorIntent: {
        provider: 'bsc-internal-aggregator-v1',
        chainId: 56,
        kind: 'fourmeme',
        direction: 'buy',
        quoteSide: 'exactOut',
        selectedInputTokenAddress: ZERO_ADDRESS,
        selectedOutputTokenAddress: outputToken,
        nativeIn: true,
        nativeOut: false,
        quoteParamTokenInAddress: ZERO_ADDRESS,
        quoteParamTokenOutAddress: outputToken,
        routeInputTokenAddress: BSC_UNIFIED_V7_PROFILE.wrappedNative,
        routeOutputTokenAddress: outputToken,
        mainTokenAddress: outputToken,
        actualRaisedTokenAddress: ZERO_ADDRESS,
        settlementRouteTokenAddress: BSC_UNIFIED_V7_PROFILE.wrappedNative,
        venueKey: ZERO_HASH,
        adapterAddress: BSC_UNIFIED_V7_PROFILE.internalAdapter,
        adapterData: '0x',
        adapterDataHash: ZERO_HASH,
        quoteEngineAddress: BSC_UNIFIED_V7_PROFILE.quoteFacade,
        swapExecutorAddress: BSC_UNIFIED_V7_PROFILE.executor,
        approvalSpenderAddress: BSC_UNIFIED_V7_PROFILE.executor,
        capabilityRevision: 'test',
        configVersion: 'test',
      },
    };
    const calledFunctions: string[] = [];
    rpcCallMock.mockImplementation(({ data }: { data: `0x${string}` }) => {
      const decoded = decodeFunctionData({ abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI, data });
      calledFunctions.push(decoded.functionName);
      const selectedPlan = decoded.functionName === 'quoteCachedExactOutputV7'
        ? verifiedPlan
        : discoveredPlan;
      return Promise.resolve({
        data: encodeFunctionResult({
          abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
          functionName: decoded.functionName,
          result: [true, selectedPlan, ZERO_HASH],
        }),
      });
    });

    const quote = await new UnifiedSinglePlanV7QuoteSource().quote(internalContext, {
      requestKey: 'internal-exact-output-10',
    });

    expect(calledFunctions).toEqual([
      'quoteInternalExactOutputV7',
      'quoteCachedExactOutputV7',
    ]);
    expect(quote.inputAmount).toBe(verifiedPlan.requiredAmountIn.toString());
    expect(quote.inputAmount).not.toBe(discoveredPlan.requiredAmountIn.toString());
    expect(quote.outputAmount).toBe((10n * 10n ** 18n).toString());
    expect(quote.provisional).toBeUndefined();
  });
});
