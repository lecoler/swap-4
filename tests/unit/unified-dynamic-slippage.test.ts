import {
  decodeFunctionData,
  encodeFunctionResult,
} from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { callUnifiedRpcWithFailover } from '../../src/ecosystems/evm/domains/unified/core/rpc-client';
import type {
  UnifiedExecutionPlan,
  UnifiedV7RawQuote,
} from '../../src/ecosystems/evm/domains/unified/core/types';
import {
  buildUnifiedDynamicSlippageRequest,
  resolveUnifiedDynamicSlippageState,
  stabilizeUnifiedDynamicSlippageOutcome,
  UNIFIED_DYNAMIC_DIAGNOSTIC_SLIPPAGE_BPS,
  type UnifiedDynamicSlippageRequest,
  type UnifiedDynamicSlippageSnapshot,
} from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/dynamic-slippage';
import {
  clearUnifiedDynamicSlippageSimulationForTests,
  simulateUnifiedDynamicSlippage,
} from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/dynamic-slippage-simulation';
import {
  UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI,
  UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
} from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';

vi.mock('../../src/ecosystems/evm/domains/unified/core/rpc-client', () => ({
  callUnifiedRpcWithFailover: vi.fn(),
}));

const account = '0x1111111111111111111111111111111111111111' as const;
const recipient = '0x2222222222222222222222222222222222222222' as const;
const tokenOutAddress = '0x3333333333333333333333333333333333333333' as const;
const adapter = '0x4444444444444444444444444444444444444444' as const;
const pool = '0x5555555555555555555555555555555555555555' as const;
const routeHash = `0x${'a'.repeat(64)}` as const;
const planHash = `0x${'b'.repeat(64)}` as const;
const venueKey = `0x${'0'.repeat(64)}` as const;

const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const wbnb: Token = {
  chainId: 56,
  address: BSC_UNIFIED_V7_PROFILE.wrappedNative,
  symbol: 'WBNB',
  decimals: 18,
};
const tokenOut: Token = { chainId: 56, address: tokenOutAddress, symbol: 'OUT', decimals: 18 };

function plan(expectedUserAmountOut = 1_000n): UnifiedExecutionPlan {
  const mainRoute = {
    legs: [{
      protocolType: 1,
      venueKey,
      adapter,
      tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
      tokenOut: tokenOutAddress,
      pool,
      fee: 2_500,
      adapterData: '0x' as const,
      poolHops: 1,
    }],
    poolHopCount: 1,
    routeHash,
  };
  return {
    mainRoute,
    feeRoute: { legs: [], poolHopCount: 0, routeHash: `0x${'0'.repeat(64)}` },
    feeAnchor: ZERO_ADDRESS,
    feeSettlement: ZERO_ADDRESS,
    sourceFeeAmount: 0n,
    expectedUserAmountOut,
    userAmountOutMin: expectedUserAmountOut * 99n / 100n,
    expectedSettledFee: 0n,
    feeAmountOutMin: 0n,
    behaviorFlags: 0n,
    planHash,
  };
}

function rawQuote(expectedUserAmountOut = 1_000n, mode: UnifiedV7RawQuote['mode'] = 'standard'): UnifiedV7RawQuote {
  const executionPlan = plan(expectedUserAmountOut);
  return {
    kind: 'unified-single-plan-v7',
    profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
    abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
    mode,
    quoteSide: 'exactIn',
    deploymentLane: 'primary-v26',
    quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
    executor: BSC_UNIFIED_V7_PROFILE.executor,
    approvalSpender: BSC_UNIFIED_V7_PROFILE.executor,
    attemptGasLimit: BSC_UNIFIED_V7_PROFILE.attemptGasLimit,
    request: {
      tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
      tokenOut: tokenOutAddress,
      amountIn: 100n,
      slippageBps: 100,
    },
    plan: executionPlan,
    executionPlan,
    route: executionPlan.mainRoute,
    quotedAt: 1,
    params: {
      tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
      tokenOut: tokenOutAddress,
      amountIn: 100n,
      amountOut: 0n,
      feeMode: 2,
    },
    quote: {
      ok: true,
      route: executionPlan.mainRoute,
      amountIn: 100n,
      amountOut: expectedUserAmountOut,
      amountOutMin: executionPlan.userAmountOutMin,
      requiredAmountIn: 100n,
      maxAmountIn: 100n,
      feeAmount: 0n,
      feeToken: ZERO_ADDRESS,
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: `0x${'0'.repeat(64)}`,
    },
    config: {
      enabled: true,
      chainId: 56,
      chainName: 'BNB Smart Chain',
      nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
      contracts: {
        quoteEngine: BSC_UNIFIED_V7_PROFILE.quoteFacade,
        swapExecutor: BSC_UNIFIED_V7_PROFILE.executor,
      },
      defaultSlippageBps: 100,
      defaultDeadlineSeconds: 0,
    },
  };
}

function exactOutputRawQuote(
  amountOut = 1_000n,
  mode: UnifiedV7RawQuote['mode'] = 'standard',
  requiredAmountIn = 100n,
): UnifiedV7RawQuote {
  const exactInput = rawQuote(amountOut, mode);
  const exactOutputPlan = {
    executionPlan: exactInput.executionPlan,
    requiredAmountIn,
    maxAmountIn: requiredAmountIn + 10n,
    planHash,
  };
  return {
    ...exactInput,
    quoteSide: 'exactOut',
    request: {
      tokenIn: exactInput.request.tokenIn,
      tokenOut: exactInput.request.tokenOut,
      amountOut,
      slippageBps: 100,
    },
    plan: exactOutputPlan,
    params: {
      ...exactInput.params,
      amountIn: exactOutputPlan.requiredAmountIn,
      amountOut,
    },
    quote: {
      ...exactInput.quote,
      amountIn: exactOutputPlan.requiredAmountIn,
      amountOut,
      requiredAmountIn: exactOutputPlan.requiredAmountIn,
      maxAmountIn: exactOutputPlan.maxAmountIn,
    },
  };
}

function quote(raw = rawQuote(), requestKey = 'quote-key'): QuoteResult {
  return {
    sourceId: 'unified-v7',
    requestKey,
    inputAmount: '100',
    outputAmount: raw.executionPlan.expectedUserAmountOut.toString(),
    routeLabel: 'Unified',
    routeTokens: [raw.request.tokenIn, raw.request.tokenOut],
    raw,
  };
}

function request(
  raw = rawQuote(),
  requestKey = 'quote-key',
  editedSide: 'pay' | 'receive' = raw.quoteSide === 'exactIn' ? 'pay' : 'receive',
): UnifiedDynamicSlippageRequest {
  const result = buildUnifiedDynamicSlippageRequest({
    enabled: true,
    scopeKey: 'scope:amount:route',
    chainId: 56,
    walletChainId: 56,
    account,
    recipient,
    editedSide,
    currentQuoteKey: requestKey,
    executablePreviewKey: requestKey,
    quote: quote(raw, requestKey),
    inputToken: bnb,
    outputToken: tokenOut,
    balanceReady: true,
    balanceSufficient: true,
  });
  if (!result) throw new Error('Expected Unified dynamic slippage request');
  return result;
}

function snapshot(current: UnifiedDynamicSlippageRequest): UnifiedDynamicSlippageSnapshot {
  const raw = current.quote.raw as UnifiedV7RawQuote;
  return {
    schemaVersion: 1,
    identity: current.identity,
    scopeKey: current.scopeKey,
    chainId: current.chainId,
    account: current.account,
    quoteFacade: raw.quoteFacade,
    executor: raw.executor,
    tokenIn: raw.request.tokenIn,
    tokenOut: raw.request.tokenOut,
    amountIn: '100',
    routeHash,
    recipient: current.recipient,
    profileRevision: raw.profileRevision,
    abiAdapterRevision: raw.abiAdapterRevision,
    allowanceContextKey: current.allowanceContextKey,
    allowanceRevision: current.allowanceRevision,
    diagnosticPlanHash: planHash,
    quotedAmountOut: '1000',
    simulatedAmountOut: '850',
    dynamicDeductionBps: 1_500,
    marketBufferBps: 100,
    accountAutoSlippageBps: 1_600,
    createdAt: 1,
    expiresAt: 10,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  clearUnifiedDynamicSlippageSimulationForTests();
});

describe('Unified V7 dedicated dynamic slippage', () => {
  it('accepts ordinary quotes from either input side and internal Exact Input', () => {
    expect(request()).toMatchObject({ chainId: 56, account, recipient });
    expect(request(exactOutputRawQuote())).toMatchObject({ chainId: 56, account, recipient });
    expect(buildUnifiedDynamicSlippageRequest({
      enabled: true,
      scopeKey: 'scope',
      chainId: 56,
      walletChainId: 56,
      account,
      editedSide: 'pay',
      currentQuoteKey: 'quote-key',
      executablePreviewKey: 'quote-key',
      quote: quote(exactOutputRawQuote()),
      inputToken: bnb,
      outputToken: tokenOut,
      balanceReady: true,
      balanceSufficient: true,
    })).toBeUndefined();
    expect(buildUnifiedDynamicSlippageRequest({
      enabled: true,
      scopeKey: 'scope',
      chainId: 56,
      walletChainId: 56,
      account,
      editedSide: 'pay',
      currentQuoteKey: 'quote-key',
      executablePreviewKey: 'quote-key',
      quote: quote(rawQuote(1_000n, 'internal')),
      inputToken: bnb,
      outputToken: tokenOut,
      balanceReady: true,
      balanceSufficient: true,
    })).toMatchObject({ chainId: 56, account });
  });

  it('keeps insufficient balance and ERC-20 allowance as measurement eligibility gates', () => {
    const common = {
      enabled: true,
      scopeKey: 'scope',
      chainId: 56,
      walletChainId: 56,
      account,
      editedSide: 'pay' as const,
      currentQuoteKey: 'quote-key',
      executablePreviewKey: 'quote-key',
      outputToken: tokenOut,
      balanceReady: true,
    };
    expect(buildUnifiedDynamicSlippageRequest({
      ...common,
      quote: quote(),
      inputToken: bnb,
      balanceSufficient: false,
    })).toBeUndefined();
    expect(buildUnifiedDynamicSlippageRequest({
      ...common,
      quote: quote(),
      inputToken: wbnb,
      balanceSufficient: true,
    })).toBeUndefined();
  });

  it('keeps its protection identity stable across same-route quote output and request-key refreshes', () => {
    const first = request(rawQuote(1_000n), 'quote-key-a');
    const refreshed = request(rawQuote(1_100n), 'quote-key-b');
    expect(refreshed.identity).toBe(first.identity);
    expect(resolveUnifiedDynamicSlippageState(refreshed, {
      status: 'ready',
      snapshot: snapshot(first),
    }, 5)).toMatchObject({ status: 'ready', snapshot: { accountAutoSlippageBps: 1_600 } });
  });

  it('re-quotes the same V7 route at diagnostic slippage before the read-only account simulation', async () => {
    const diagnosticPlan = plan(1_000n);
    vi.mocked(callUnifiedRpcWithFailover)
      .mockResolvedValueOnce({
        data: encodeFunctionResult({
          abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
          functionName: 'quoteCachedExactInputV7',
          result: [true, diagnosticPlan, `0x${'0'.repeat(64)}`],
        }),
      })
      .mockResolvedValueOnce({
        data: encodeFunctionResult({
          abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI,
          functionName: 'swapExactInputV7',
          result: 850n,
        }),
      });

    const outcome = await simulateUnifiedDynamicSlippage(request(), () => 1_700_000_000_000);
    expect(outcome).toMatchObject({
      status: 'ready',
      snapshot: {
        quotedAmountOut: '1000',
        simulatedAmountOut: '850',
        dynamicDeductionBps: 1_500,
        accountAutoSlippageBps: 1_600,
      },
    });
    expect(callUnifiedRpcWithFailover).toHaveBeenCalledTimes(2);
    const quoteCall = vi.mocked(callUnifiedRpcWithFailover).mock.calls[0]?.[1];
    const decodedQuote = decodeFunctionData({
      abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
      data: quoteCall!.data,
    });
    expect(decodedQuote.functionName).toBe('quoteCachedExactInputV7');
    expect((decodedQuote.args![0] as { slippageBps: number }).slippageBps)
      .toBe(UNIFIED_DYNAMIC_DIAGNOSTIC_SLIPPAGE_BPS);
    expect((decodedQuote.args![1] as UnifiedExecutionPlan).mainRoute.routeHash).toBe(routeHash);

    const swapCall = vi.mocked(callUnifiedRpcWithFailover).mock.calls[1]?.[1];
    expect(swapCall).toMatchObject({ account, value: 100n, gas: 12_000_000n });
    const decodedSwap = decodeFunctionData({
      abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI,
      data: swapCall!.data,
    });
    expect(decodedSwap.functionName).toBe('swapExactInputV7');
    expect(decodedSwap.args![3]).toBe(1n);
  });

  it('uses the internal cached quote method and marks the account deduction as additional to the quoted tax', async () => {
    const internal = request(rawQuote(1_000n, 'internal'));
    vi.mocked(callUnifiedRpcWithFailover)
      .mockResolvedValueOnce({ data: encodeFunctionResult({
        abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
        functionName: 'quoteCachedInternalExactInputV7', result: [true, plan(1_000n), `0x${'0'.repeat(64)}`],
      }) })
      .mockResolvedValueOnce({ data: encodeFunctionResult({
        abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI, functionName: 'swapExactInputV7', result: 980n,
      }) });
    const result = await simulateUnifiedDynamicSlippage(internal);
    expect(result).toMatchObject({ status: 'ready', snapshot: { dynamicDeductionBps: 200, taxBasis: 'additional' } });
    const decoded = decodeFunctionData({ abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
      data: vi.mocked(callUnifiedRpcWithFailover).mock.calls[0]![1].data });
    expect(decoded.functionName).toBe('quoteCachedInternalExactInputV7');
    expect(vi.mocked(callUnifiedRpcWithFailover).mock.calls[1]![1]).toMatchObject({ account, value: 100n });
    expect(buildUnifiedDynamicSlippageRequest({ enabled: true, scopeKey: 'internal-out', chainId: 56, walletChainId: 56,
      account, editedSide: 'receive', currentQuoteKey: 'quote-key', executablePreviewKey: 'quote-key',
      quote: quote(exactOutputRawQuote(1_000n, 'internal')), inputToken: bnb, outputToken: tokenOut,
      balanceReady: true, balanceSufficient: true })).toBeUndefined();
  });

  it('keeps a last-known-good exact-output measurement within the same UI amount scope', () => {
    const first = request(exactOutputRawQuote(1_000n), 'quote-key-a');
    const refreshedRaw = exactOutputRawQuote(1_000n, 'standard', 101n);
    const refreshed = request(refreshedRaw, 'quote-key-b');

    expect(refreshed.identity).not.toBe(first.identity);
    expect(resolveUnifiedDynamicSlippageState(refreshed, {
      status: 'ready',
      snapshot: snapshot(first),
    }, 5)).toMatchObject({
      status: 'pending',
      lastKnownGood: { accountAutoSlippageBps: 1_600 },
    });
  });

  it('stabilizes one-basis-point simulation noise within the same UI amount scope', () => {
    const current = request(exactOutputRawQuote(), 'quote-key-a');
    const previous = snapshot(current);
    const next = {
      ...previous,
      identity: `${previous.identity}:refresh`,
      amountIn: '101',
      dynamicDeductionBps: previous.dynamicDeductionBps + 1,
      accountAutoSlippageBps: previous.accountAutoSlippageBps + 1,
    };

    expect(stabilizeUnifiedDynamicSlippageOutcome(previous, {
      status: 'ready',
      snapshot: next,
    })).toMatchObject({
      status: 'ready',
      snapshot: {
        identity: next.identity,
        amountIn: '101',
        dynamicDeductionBps: previous.dynamicDeductionBps,
        accountAutoSlippageBps: previous.accountAutoSlippageBps,
      },
    });

    const materialChange = {
      ...next,
      dynamicDeductionBps: previous.dynamicDeductionBps + 2,
      accountAutoSlippageBps: previous.accountAutoSlippageBps + 2,
    };
    expect(stabilizeUnifiedDynamicSlippageOutcome(previous, {
      status: 'ready',
      snapshot: materialChange,
    })).toMatchObject({
      snapshot: {
        dynamicDeductionBps: materialChange.dynamicDeductionBps,
        accountAutoSlippageBps: materialChange.accountAutoSlippageBps,
      },
    });
  });

  it('normalizes Exact Output to its required input on the same route before simulation', async () => {
    const diagnosticPlan = plan(1_000n);
    vi.mocked(callUnifiedRpcWithFailover)
      .mockResolvedValueOnce({
        data: encodeFunctionResult({
          abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
          functionName: 'quoteCachedExactInputV7',
          result: [true, diagnosticPlan, `0x${'0'.repeat(64)}`],
        }),
      })
      .mockResolvedValueOnce({
        data: encodeFunctionResult({
          abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI,
          functionName: 'swapExactInputV7',
          result: 900n,
        }),
      });

    const outcome = await simulateUnifiedDynamicSlippage(request(exactOutputRawQuote()));
    expect(outcome).toMatchObject({
      status: 'ready',
      snapshot: { amountIn: '100', simulatedAmountOut: '900' },
    });
    const quoteCall = vi.mocked(callUnifiedRpcWithFailover).mock.calls[0]?.[1];
    expect(quoteCall?.gas).toBe(BSC_UNIFIED_V7_PROFILE.quoteCallGas);
    const decodedQuote = decodeFunctionData({
      abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
      data: quoteCall!.data,
    });
    expect(decodedQuote.functionName).toBe('quoteCachedExactInputV7');
    expect((decodedQuote.args![0] as { amountIn: bigint }).amountIn).toBe(100n);
    expect((decodedQuote.args![1] as UnifiedExecutionPlan).mainRoute.routeHash).toBe(routeHash);

    const swapCall = vi.mocked(callUnifiedRpcWithFailover).mock.calls[1]?.[1];
    const decodedSwap = decodeFunctionData({
      abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI,
      data: swapCall!.data,
    });
    expect(decodedSwap.functionName).toBe('swapExactInputV7');
    expect(swapCall).toMatchObject({ value: 100n });
  });
});
