import {
  decodeFunctionData,
  encodeErrorResult,
  encodeFunctionResult,
} from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import type {
  UnifiedExactOutputPlan,
  UnifiedExecutionPlan,
  UnifiedV7RawQuote,
} from '../../src/ecosystems/evm/domains/unified/core/types';
import {
  clearBscUnifiedTransferTaxInFlightForTests,
  simulateBscUnifiedPathTax,
  simulateBscUnifiedTransferTax,
} from '../../src/ecosystems/evm/domains/unified/chains/bsc/tax-simulator-client';
import { BSC_UNIFIED_TAX_SIMULATOR_V1_ABI } from '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-abi';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';

const rpcCallMock = vi.hoisted(() => vi.fn());
const readEvidenceMock = vi.hoisted(() => vi.fn());
const writeEvidenceMock = vi.hoisted(() => vi.fn());
const readTransferEvidenceMock = vi.hoisted(() => vi.fn());
const writeTransferEvidenceMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/unified/core/rpc-client', () => ({
  createUnifiedQuoteRpcClient: vi.fn(() => ({ call: rpcCallMock })),
}));

vi.mock('../../src/ecosystems/evm/domains/unified/core/simulator-evidence-cache', () => ({
  buildUnifiedSimulatorEvidenceKey: vi.fn(() => 'evidence-key'),
  readUnifiedSimulatorEvidence: readEvidenceMock,
  writeUnifiedSimulatorEvidence: writeEvidenceMock,
}));

vi.mock('../../src/ecosystems/evm/domains/unified/core/transfer-tax-evidence-cache', () => ({
  buildUnifiedTransferTaxEvidenceKey: vi.fn((input) => [
    input.token.toLowerCase(),
    input.recipient.toLowerCase(),
  ].join(':')),
  readUnifiedTransferTaxEvidence: readTransferEvidenceMock,
  writeUnifiedTransferTaxEvidence: writeTransferEvidenceMock,
}));

const TOKEN_IN = '0x1111111111111111111111111111111111111111' as const;
const TOKEN_OUT = '0x2222222222222222222222222222222222222222' as const;
const ADAPTER = '0x3333333333333333333333333333333333333333' as const;
const POOL = '0x4444444444444444444444444444444444444444' as const;
const ROUTE_HASH = `0x${'a'.repeat(64)}` as const;
const PLAN_HASH = `0x${'b'.repeat(64)}` as const;
const ZERO_HASH = `0x${'0'.repeat(64)}` as const;
const RECIPIENT = '0x5555555555555555555555555555555555555555' as const;

const tokenIn: Token = { chainId: 56, address: TOKEN_IN, symbol: 'IN', decimals: 18 };
const tokenOut: Token = { chainId: 56, address: TOKEN_OUT, symbol: 'OUT', decimals: 18 };

function executionPlan(expectedUserAmountOut: bigint): UnifiedExecutionPlan {
  return {
    mainRoute: {
      legs: [{
        protocolType: 1,
        venueKey: ZERO_HASH,
        adapter: ADAPTER,
        tokenIn: TOKEN_IN,
        tokenOut: TOKEN_OUT,
        pool: POOL,
        fee: 2_500,
        adapterData: '0x',
        poolHops: 1,
      }],
      poolHopCount: 1,
      routeHash: ROUTE_HASH,
    },
    feeRoute: { legs: [], poolHopCount: 0, routeHash: ZERO_HASH },
    feeAnchor: '0x0000000000000000000000000000000000000000',
    feeSettlement: '0x0000000000000000000000000000000000000000',
    sourceFeeAmount: 0n,
    expectedUserAmountOut,
    userAmountOutMin: expectedUserAmountOut * 99n / 100n,
    expectedSettledFee: 0n,
    feeAmountOutMin: 0n,
    behaviorFlags: 0n,
    planHash: PLAN_HASH,
  };
}

function exactOutputRaw(): UnifiedV7RawQuote {
  const execution = executionPlan(1_000n);
  const plan: UnifiedExactOutputPlan = {
    executionPlan: execution,
    requiredAmountIn: 500n,
    maxAmountIn: 510n,
    planHash: PLAN_HASH,
  };
  return {
    kind: 'unified-single-plan-v7',
    profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
    abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
    mode: 'standard',
    quoteSide: 'exactOut',
    deploymentLane: 'primary-v23',
    quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
    executor: BSC_UNIFIED_V7_PROFILE.executor,
    approvalSpender: BSC_UNIFIED_V7_PROFILE.executor,
    attemptGasLimit: BSC_UNIFIED_V7_PROFILE.attemptGasLimit,
    request: { tokenIn: TOKEN_IN, tokenOut: TOKEN_OUT, amountOut: 1_000n, slippageBps: 100 },
    plan,
    executionPlan: execution,
    route: execution.mainRoute,
    quotedAt: 1,
    params: { tokenIn: TOKEN_IN, tokenOut: TOKEN_OUT, amountIn: 0n, amountOut: 1_000n, feeMode: 2 },
    quote: {
      ok: true,
      route: execution.mainRoute,
      amountIn: 500n,
      amountOut: 1_000n,
      amountOutMin: 0n,
      requiredAmountIn: 500n,
      maxAmountIn: 510n,
      feeAmount: 0n,
      feeToken: '0x0000000000000000000000000000000000000000',
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: ZERO_HASH,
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

beforeEach(() => {
  clearBscUnifiedTransferTaxInFlightForTests();
  rpcCallMock.mockReset();
  readEvidenceMock.mockReset().mockResolvedValue(undefined);
  writeEvidenceMock.mockReset().mockResolvedValue(undefined);
  readTransferEvidenceMock.mockReset().mockResolvedValue(undefined);
  writeTransferEvidenceMock.mockReset().mockResolvedValue(undefined);
});

describe('BSC Unified tax simulator', () => {
  it('encodes and decodes a wallet-recipient transfer-tax probe', async () => {
    rpcCallMock.mockRejectedValueOnce({
      data: encodeErrorResult({
        abi: BSC_UNIFIED_TAX_SIMULATOR_V1_ABI,
        errorName: 'TransferTaxSimulationResult',
        args: [100n, 97n, 300n, 1_000n, ROUTE_HASH, RECIPIENT],
      }),
    });

    await expect(simulateBscUnifiedTransferTax({
      raw: exactOutputRaw(),
      token: tokenOut,
      recipient: RECIPIENT,
      account: RECIPIENT,
    })).resolves.toMatchObject({
      transferSent: 100n,
      transferReceived: 97n,
      transferTaxBps: 300,
      actualAmountInA: 1_000n,
      fundingRouteHash: ROUTE_HASH,
      recipient: RECIPIENT,
    });

    const decoded = decodeFunctionData({
      abi: BSC_UNIFIED_TAX_SIMULATOR_V1_ABI,
      data: rpcCallMock.mock.calls[0]![0].data,
    });
    expect(decoded.functionName).toBe('simulateTransferTax');
    expect(decoded.args?.[0]).toMatchObject({
      quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
      executor: BSC_UNIFIED_V7_PROFILE.executor,
      token: TOKEN_OUT,
      recipient: RECIPIENT,
      slippageBps: 8_000,
      fundingMode: 0,
      attemptGasLimit: BSC_UNIFIED_V7_PROFILE.attemptGasLimit,
    });
    expect(writeTransferEvidenceMock).toHaveBeenCalledTimes(1);
  });

  it('skips native transfer probes without calling RPC', async () => {
    await expect(simulateBscUnifiedTransferTax({
      raw: exactOutputRaw(),
      token: {
        chainId: 56,
        address: '0x0000000000000000000000000000000000000000',
        symbol: 'BNB',
        decimals: 18,
      },
      recipient: RECIPIENT,
    })).resolves.toBeUndefined();
    expect(rpcCallMock).not.toHaveBeenCalled();
  });

  it('deduplicates concurrent transfer probes with the same identity', async () => {
    let rejectRpc: ((reason: unknown) => void) | undefined;
    rpcCallMock.mockImplementationOnce(() => new Promise((_, reject) => {
      rejectRpc = reject;
    }));
    const first = simulateBscUnifiedTransferTax({ raw: exactOutputRaw(), token: tokenOut, recipient: RECIPIENT });
    const second = simulateBscUnifiedTransferTax({ raw: exactOutputRaw(), token: tokenOut, recipient: RECIPIENT });
    await vi.waitFor(() => expect(rpcCallMock).toHaveBeenCalledTimes(1));
    rejectRpc?.({
      data: encodeErrorResult({
        abi: BSC_UNIFIED_TAX_SIMULATOR_V1_ABI,
        errorName: 'TransferTaxSimulationResult',
        args: [100n, 100n, 0n, 1_000n, ROUTE_HASH, RECIPIENT],
      }),
    });
    await expect(Promise.all([first, second])).resolves.toEqual([
      expect.objectContaining({ transferTaxBps: 0 }),
      expect.objectContaining({ transferTaxBps: 0 }),
    ]);
    expect(rpcCallMock).toHaveBeenCalledTimes(1);
  });

  it('converts an Exact Output route into a same-route Exact Input probe before simulation', async () => {
    const probePlan = executionPlan(900n);
    rpcCallMock
      .mockResolvedValueOnce({
        data: encodeFunctionResult({
          abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
          functionName: 'quoteCachedExactInputV7',
          result: [true, probePlan, ZERO_HASH],
        }),
      })
      .mockRejectedValueOnce({
        data: encodeErrorResult({
          abi: BSC_UNIFIED_TAX_SIMULATOR_V1_ABI,
          errorName: 'PathTaxSimulationResult',
          args: [900n, 855n, 500n, 500n, ZERO_HASH, ROUTE_HASH],
        }),
      });

    await expect(simulateBscUnifiedPathTax({
      raw: exactOutputRaw(),
      tokenIn,
      tokenOut,
    })).resolves.toMatchObject({
      expectedUserAmountOut: 900n,
      actualUserAmountOut: 855n,
      uncoveredPathTaxBps: 500,
      pathRouteHash: ROUTE_HASH,
    });

    expect(rpcCallMock).toHaveBeenCalledTimes(2);
    const quoteCall = rpcCallMock.mock.calls[0]![0];
    expect(quoteCall.gas).toBe(BSC_UNIFIED_V7_PROFILE.quoteCallGas);
    const decodedQuote = decodeFunctionData({
      abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
      data: quoteCall.data,
    });
    expect(decodedQuote.functionName).toBe('quoteCachedExactInputV7');
    expect(decodedQuote.args?.[0]).toMatchObject({
      tokenIn: TOKEN_IN,
      tokenOut: TOKEN_OUT,
      amountIn: 500n,
      slippageBps: 100,
    });
    expect((decodedQuote.args?.[1] as UnifiedExecutionPlan).mainRoute.routeHash).toBe(ROUTE_HASH);

    const simulatorCall = rpcCallMock.mock.calls[1]![0];
    const decodedSimulator = decodeFunctionData({
      abi: BSC_UNIFIED_TAX_SIMULATOR_V1_ABI,
      data: simulatorCall.data,
    });
    expect(decodedSimulator.functionName).toBe('simulatePathTax');
    expect((decodedSimulator.args?.[0] as unknown as { pathSeedPlan: UnifiedExecutionPlan }).pathSeedPlan)
      .toMatchObject({ expectedUserAmountOut: 900n, mainRoute: { routeHash: ROUTE_HASH } });
  });

  it('does not simulate when the Exact Input probe changes the cached route', async () => {
    const mismatched = executionPlan(900n);
    mismatched.mainRoute.routeHash = `0x${'c'.repeat(64)}`;
    rpcCallMock.mockResolvedValueOnce({
      data: encodeFunctionResult({
        abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
        functionName: 'quoteCachedExactInputV7',
        result: [true, mismatched, ZERO_HASH],
      }),
    });

    await expect(simulateBscUnifiedPathTax({
      raw: exactOutputRaw(),
      tokenIn,
      tokenOut,
    })).resolves.toBeUndefined();
    expect(rpcCallMock).toHaveBeenCalledTimes(1);
  });
});
