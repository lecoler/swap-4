import '../fixtures/legacy-bsc-profile';
import { decodeFunctionData, toFunctionSelector } from 'viem';
import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { ProtocolType } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';
import { getEvmSwapEngine, isUnifiedSwapChain } from '../../src/ecosystems/evm/domains/unified/core/chain-engine';
import { buildUnifiedRouteCacheKey } from '../../src/ecosystems/evm/domains/unified/core/route-cache';
import type { UnifiedExecutionPlan, UnifiedV7RawQuote } from '../../src/ecosystems/evm/domains/unified/core/types';
import { BSC_UNIFIED_HOT_TOKENS, getBscUnifiedHotTokens } from '../../src/ecosystems/evm/domains/unified/chains/bsc/hot-tokens';
import {
  BSC_UNIFIED_V7_PROFILE,
  resolveBscUnifiedV7DeploymentLane,
} from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import {
  UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI,
  UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
} from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { buildUnifiedV7SwapTx } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/final-quote';
import { UnifiedSinglePlanV7QuoteSource } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/quote-source';

const ACCOUNT = '0x489988D19a52A5a2f450F057F4ADEc9028a70edA' as const;
const USDT = '0x55d398326f99059fF775485246999027B3197955' as const;
const ZERO_HASH = `0x${'0'.repeat(64)}` as const;
const route = { legs: [], poolHopCount: 0, routeHash: ZERO_HASH };
const plan: UnifiedExecutionPlan = {
  mainRoute: route,
  feeRoute: route,
  feeAnchor: ZERO_ADDRESS,
  feeSettlement: ZERO_ADDRESS,
  sourceFeeAmount: 0n,
  expectedUserAmountOut: 2n,
  userAmountOutMin: 1n,
  expectedSettledFee: 0n,
  feeAmountOutMin: 0n,
  behaviorFlags: 0n,
  planHash: ZERO_HASH,
};

function exactInputRaw(): UnifiedV7RawQuote {
  return {
    kind: 'unified-single-plan-v7',
    profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
    abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
    mode: 'standard',
    quoteSide: 'exactIn',
    deploymentLane: 'primary-v26',
    quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
    executor: BSC_UNIFIED_V7_PROFILE.executor,
    approvalSpender: BSC_UNIFIED_V7_PROFILE.executor,
    attemptGasLimit: BSC_UNIFIED_V7_PROFILE.attemptGasLimit,
    request: { tokenIn: ZERO_ADDRESS, tokenOut: USDT, amountIn: 10n, slippageBps: 100 },
    plan,
    executionPlan: plan,
    route,
    quotedAt: 1,
    params: { tokenIn: ZERO_ADDRESS, tokenOut: USDT, amountIn: 10n, amountOut: 2n, feeMode: 2 },
    quote: {
      ok: true,
      route,
      amountIn: 10n,
      amountOut: 2n,
      amountOutMin: 1n,
      requiredAmountIn: 10n,
      maxAmountIn: 10n,
      feeAmount: 0n,
      feeToken: ZERO_ADDRESS,
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: ZERO_HASH,
    },
    config: {
      enabled: true,
      chainId: 56,
      chainName: 'BSC',
      nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
      contracts: {
        quoteEngine: BSC_UNIFIED_V7_PROFILE.quoteFacade,
        swapExecutor: BSC_UNIFIED_V7_PROFILE.executor,
      },
      defaultSlippageBps: 100,
      defaultDeadlineSeconds: 300,
    },
  };
}

describe('BSC Unified Single-Plan V7 isolation', () => {
  it('binds the current BSC deployment and keeps its previous Executor revocable', () => {
    expect(BSC_UNIFIED_V7_PROFILE.quoteFacade)
      .toBe('0x65D38161De6FE7377297EF3A845C0c9Ffa312AB7');
    expect(BSC_UNIFIED_V7_PROFILE.executor)
      .toBe('0x131d9aBF313Ca1239F37649284a005c37BEd41C5');
    expect(BSC_UNIFIED_V7_PROFILE.profileRevision)
      .toBe('bsc-single-plan-v7-20260831-v26');
    expect(BSC_UNIFIED_V7_PROFILE.quoteCallGas).toBe(55_000_000n);
    expect(BSC_UNIFIED_V7_PROFILE.helpers.tokenPriceLens)
      .toBe('0xfF276Fb1452197Bc32c5C7bCe62bd5368cD8C67d');
    expect(BSC_UNIFIED_V7_PROFILE.helpers.runtimeHashes.tokenPriceLens)
      .toBe('0xaed7cb7275e6a8937ab6ddbdca524ee139206440c3247a3fa806c0687f70ba70');
    expect(BSC_UNIFIED_V7_PROFILE.historicalSpenders)
      .toContain('0x713034FBfB494Fd0fFd1acf3AD79388431971417');
    expect(BSC_UNIFIED_V7_PROFILE.historicalSpenders)
      .toContain('0x649924bC268F4fDbc75BAC26E6a5BA3e69c1afCC');
    expect(BSC_UNIFIED_V7_PROFILE.historicalSpenders)
      .toContain('0xA6383c2da8AA2B7ab00e3B95ba01Efe0E68B9EE1');
    expect(BSC_UNIFIED_V7_PROFILE.historicalSpenders)
      .toContain('0x6bb474e4BCBCE51cC10B0be2F1D37B40AF43331b');
    expect(ProtocolType.INTERNAL_MARKET).toBe(7);
  });

  it('uses the V26 deployment lane for every mode and quote side', () => {
    for (const mode of ['standard', 'parent-child', 'internal'] as const) {
      for (const quoteSide of ['exactIn', 'exactOut'] as const) {
        expect(resolveBscUnifiedV7DeploymentLane(mode, quoteSide)).toEqual({
          id: 'primary-v26',
          quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
          executor: BSC_UNIFIED_V7_PROFILE.executor,
          quoteCallGas: 55_000_000n,
          attemptGasLimit: 30_000_000n,
        });
      }
    }
  });

  it('keeps every V26 public selector ABI-compatible with Single-Plan V7', () => {
    const expectedSelectors = {
      quoteBestExactInputV7: '0x97421ed8',
      quoteCachedExactInputV7: '0x49100c88',
      quoteCachedInternalExactInputV7: '0xc28b423e',
      quoteChildExactInputV7: '0x8f09c155',
      quoteInternalExactInputV7: '0x8f8fe54b',
      quoteBestExactOutputV7: '0x239384c6',
      quoteCachedExactOutputV7: '0x5a5c0050',
      quoteChildExactOutputV7: '0x6dbfb5ec',
      quoteInternalExactOutputV7: '0x5eb4eebe',
      swapExactInputV7: '0x69a51130',
      swapExactOutputV7: '0x4a398949',
    } as const;
    const items = [...UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI, ...UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI];

    for (const item of items) {
      if (item.type !== 'function') continue;
      expect(toFunctionSelector(item)).toBe(expectedSelectors[item.name as keyof typeof expectedSelectors]);
    }
  });

  it('exposes a Unified identity instead of impersonating the legacy RouteFi source', () => {
    expect(new UnifiedSinglePlanV7QuoteSource().id).toBe('unified-v7');
  });

  it('only migrates BSC and leaves expansion slots for other EVM chains', () => {
    expect(getEvmSwapEngine(56)).toBe('unified');
    expect(isUnifiedSwapChain(56)).toBe(true);
    for (const chainId of [1, 42161, 8453, 196, 202105]) {
      expect(getEvmSwapEngine(chainId)).toBe('legacy');
      expect(isUnifiedSwapChain(chainId)).toBe(false);
    }
  });

  it('namespaces a route by chain, deployment, side, mode and adapter revisions', () => {
    const identity = {
      chainId: 56,
      protocolVersion: BSC_UNIFIED_V7_PROFILE.protocolVersion,
      quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
      executor: BSC_UNIFIED_V7_PROFILE.executor,
      tokenIn: ZERO_ADDRESS as `0x${string}`,
      tokenOut: USDT,
      quoteSide: 'exactIn' as const,
      mode: 'standard' as const,
      profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
      abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
    };
    const bscKey = buildUnifiedRouteCacheKey(identity);
    expect(buildUnifiedRouteCacheKey({ ...identity, chainId: 8453 })).not.toBe(bscKey);
    expect(buildUnifiedRouteCacheKey({ ...identity, quoteSide: 'exactOut' })).not.toBe(bscKey);
    expect(buildUnifiedRouteCacheKey({ ...identity, mode: 'parent-child' })).not.toBe(bscKey);
    expect(buildUnifiedRouteCacheKey({ ...identity, quoteFacade: ACCOUNT })).not.toBe(bscKey);
  });

  it('keeps the verified hot tokens BSC-only and keeps their metadata intact', () => {
    expect(BSC_UNIFIED_HOT_TOKENS).toHaveLength(21);
    expect(BSC_UNIFIED_HOT_TOKENS.find((token) => token.symbol === 'BNCB')).toMatchObject({
      address: '0x4902c5ebc598265ed2212b559b042de8a5eeec3f', decimals: 18,
    });
    expect(BSC_UNIFIED_HOT_TOKENS.find((token) => token.symbol === 'FIST')).toMatchObject({ decimals: 6 });
    expect(BSC_UNIFIED_HOT_TOKENS.filter((token) => ['DJTB', 'MSTRB', 'GOOGLB', 'NFLXB'].includes(token.symbol)))
      .toEqual([
        { chainId: 56, symbol: 'DJTB', address: '0xf2ec508422174ee564de98187db9359d318afb6b', decimals: 18 },
        { chainId: 56, symbol: 'MSTRB', address: '0xe87afb3076aeb0f9b14e368de8145ae6a2826a14', decimals: 18 },
        { chainId: 56, symbol: 'GOOGLB', address: '0x3f53de71c126bdabae20f9cd64848d317f6c3238', decimals: 18 },
        { chainId: 56, symbol: 'NFLXB', address: '0xd6829ea836b6fa224d099d40e54b31262f874631', decimals: 18 },
      ]);
    expect(getBscUnifiedHotTokens(1)).toEqual([]);
  });

  it('encodes the V7 executor with the exact returned plan and native value', () => {
    const raw = exactInputRaw();
    const tx = buildUnifiedV7SwapTx(
      raw,
      { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 },
      ACCOUNT,
    );
    expect(tx.to).toBe(BSC_UNIFIED_V7_PROFILE.executor);
    expect(tx.value).toBe('10');
    const decoded = decodeFunctionData({ abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI, data: tx.data });
    expect(decoded.functionName).toBe('swapExactInputV7');
    expect(decoded.args?.[0]).toEqual(raw.request);
    expect(decoded.args?.[1]).toEqual(raw.plan);
    expect(decoded.args?.[2]).toBe(ACCOUNT);
    expect(decoded.args?.[3]).toBe(1n);
    expect(decoded.args?.[4]).toBe(30_000_000n);
  });

  it('keeps parent-child execution open so the final estimate can expose the executor error', () => {
    const raw = { ...exactInputRaw(), mode: 'parent-child' as const };
    const tx = buildUnifiedV7SwapTx(
      raw,
      { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 },
      ACCOUNT,
    );
    const decoded = decodeFunctionData({ abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI, data: tx.data });

    expect(decoded.functionName).toBe('swapExactInputV7');
    expect(decoded.args?.[0]).toEqual(raw.request);
    expect(decoded.args?.[1]).toEqual(raw.plan);
  });

  it('encodes child/internal Exact Output with the shared V26 executor and Gas limit', () => {
    const exactOutputPlan = {
      executionPlan: plan,
      requiredAmountIn: 10n,
      maxAmountIn: 12n,
      planHash: ZERO_HASH,
    };
    const raw: UnifiedV7RawQuote = {
      ...exactInputRaw(),
      mode: 'internal',
      quoteSide: 'exactOut',
      deploymentLane: 'primary-v26',
      quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
      executor: BSC_UNIFIED_V7_PROFILE.executor,
      approvalSpender: BSC_UNIFIED_V7_PROFILE.executor,
      attemptGasLimit: BSC_UNIFIED_V7_PROFILE.attemptGasLimit,
      request: { tokenIn: ZERO_ADDRESS, tokenOut: USDT, amountOut: 2n, slippageBps: 100 },
      plan: exactOutputPlan,
      executionPlan: plan,
    };
    const tx = buildUnifiedV7SwapTx(
      raw,
      { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 },
      ACCOUNT,
    );
    const decoded = decodeFunctionData({ abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI, data: tx.data });

    expect(tx.to).toBe(BSC_UNIFIED_V7_PROFILE.executor);
    expect(tx.value).toBe('12');
    expect(decoded.functionName).toBe('swapExactOutputV7');
    expect(decoded.args?.[4]).toBe(30_000_000n);
  });
});
