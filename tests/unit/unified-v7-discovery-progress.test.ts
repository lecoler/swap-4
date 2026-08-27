import {
  decodeFunctionData,
  encodeFunctionResult,
} from 'viem';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import {
  clearUnifiedRouteCacheForTests,
  setUnifiedRouteCache,
  type UnifiedRouteCacheIdentity,
} from '../../src/ecosystems/evm/domains/unified/core/route-cache';
import type { UnifiedExecutionPlan } from '../../src/ecosystems/evm/domains/unified/core/types';
import { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { UnifiedSinglePlanV7QuoteSource } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/quote-source';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';

const rpcCallMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/unified/core/rpc-client', () => ({
  createUnifiedQuoteRpcClient: () => ({ call: rpcCallMock }),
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
    });

    expect(finishDiscovery).toBeTypeOf('function');
    finishDiscovery?.();
    await expect(pending).resolves.toMatchObject({
      requestKey: 'amount-2',
      outputAmount: '30',
    });
    expect(rpcCallMock).toHaveBeenCalledTimes(2);
  });
});
