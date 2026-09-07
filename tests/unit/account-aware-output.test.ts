import {
  decodeFunctionData,
  encodeFunctionResult,
} from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getChain, ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { SWAP_EXECUTOR_ABI } from '../../src/ecosystems/evm/domains/routefi/onchain/abi';
import {
  buildAccountAwareOutputRequest,
  computeAccountAwareAutoSlippage,
  resolveAccountAwareOutputState,
  type AccountAwareOutputRequest,
  type AccountAwareOutputSnapshot,
} from '../../src/ecosystems/evm/domains/routefi/onchain/account-aware-output';
import {
  clearAccountAwareOutputSimulationForTests,
  simulateAccountAwareOutput,
} from '../../src/ecosystems/evm/domains/routefi/onchain/account-aware-output-simulation';
import { getRouteFiOnchainConfig } from '../../src/ecosystems/evm/domains/routefi/onchain/config';
import { FeeMode } from '../../src/ecosystems/evm/domains/routefi/onchain/fee-mode';
import { callRouteFiRpcWithFailover } from '../../src/ecosystems/evm/domains/routefi/onchain/quote-rpc-client';
import type { RouteFiOnchainRawQuote } from '../../src/ecosystems/evm/domains/routefi/onchain/types';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

vi.mock('../../src/ecosystems/evm/domains/routefi/onchain/quote-rpc-client', () => ({
  callRouteFiRpcWithFailover: vi.fn(),
}));

const account = '0x1111111111111111111111111111111111111111' as const;
const recipient = '0x2222222222222222222222222222222222222222' as const;
const tokenOutAddress = '0x3333333333333333333333333333333333333333' as const;
const tokenInAddress = '0x6666666666666666666666666666666666666666' as const;
const routeHash = `0x${'a'.repeat(64)}` as const;
const emptyBytes32 = `0x${'0'.repeat(64)}` as const;

const bnb: Token = {
  chainId: 56,
  address: ZERO_ADDRESS,
  symbol: 'BNB',
  decimals: 18,
};
const tokenOut: Token = {
  chainId: 56,
  address: tokenOutAddress,
  symbol: 'OUT',
  decimals: 18,
};
const erc20TokenIn: Token = {
  chainId: 56,
  address: tokenInAddress,
  symbol: 'IN',
  decimals: 18,
};

function rawQuote(amountOut = 1_000n): RouteFiOnchainRawQuote {
  const config = getRouteFiOnchainConfig(56);
  if (!config.enabled) throw new Error('BSC RouteFi config missing');
  return {
    config,
    params: {
      tokenIn: ZERO_ADDRESS,
      tokenOut: tokenOutAddress,
      amountIn: 100n,
      amountOut: 0n,
      feeMode: FeeMode.FROM_INPUT,
    },
    quote: {
      ok: true,
      route: {
        legs: [{
          protocolType: 1,
          venueKey: emptyBytes32,
          adapter: '0x4444444444444444444444444444444444444444',
          tokenIn: ZERO_ADDRESS,
          tokenOut: tokenOutAddress,
          pool: '0x5555555555555555555555555555555555555555',
          fee: 2_500,
          adapterData: '0x',
          poolHops: 1,
        }],
        poolHopCount: 1,
        routeHash,
      },
      amountIn: 100n,
      amountOut,
      amountOutMin: 990n,
      requiredAmountIn: 100n,
      maxAmountIn: 0n,
      feeAmount: 0n,
      feeToken: ZERO_ADDRESS,
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: emptyBytes32,
    },
  };
}

function quote(raw = rawQuote()): QuoteResult {
  return { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
    sourceId: 'routefi',
    requestKey: 'quote-key',
    inputAmount: raw.params.amountIn.toString(),
    outputAmount: raw.quote.amountOut.toString(),
    routeLabel: 'RouteFi',
    routeTokens: [raw.params.tokenIn, raw.params.tokenOut],
    raw,
  };
}

function erc20RawQuote(): RouteFiOnchainRawQuote {
  const raw = rawQuote();
  raw.params.tokenIn = tokenInAddress;
  raw.quote.route.legs[0] = {
    ...raw.quote.route.legs[0]!,
    tokenIn: tokenInAddress,
  };
  return raw;
}

function request(raw = rawQuote()) {
  const result = buildAccountAwareOutputRequest({
    enabled: true,
    chainId: 56,
    walletChainId: 56,
    account,
    recipient,
    editedSide: 'pay',
    currentQuoteKey: 'quote-key',
    executablePreviewKey: 'quote-key',
    quote: quote(raw),
    inputToken: bnb,
    outputToken: tokenOut,
    balanceReady: true,
    balanceSufficient: true,
  });
  if (!result) throw new Error('Expected account-aware request');
  return result;
}

function snapshot(
  current: AccountAwareOutputRequest,
  overrides: Partial<AccountAwareOutputSnapshot> = {},
): AccountAwareOutputSnapshot {
  const raw = current.quote.raw as RouteFiOnchainRawQuote;
  return {
    schemaVersion: 1,
    identity: current.identity,
    chainId: current.chainId,
    account: current.account,
    swapExecutor: raw.config.contracts.swapExecutor,
    tokenIn: raw.params.tokenIn,
    tokenOut: raw.params.tokenOut,
    amountIn: raw.params.amountIn.toString(),
    feeMode: raw.params.feeMode,
    routeHash: raw.quote.route.routeHash,
    recipient: current.recipient,
    seedQuoteKey: current.quote.requestKey,
    feeConfigVersion: getChain(current.chainId).feeConfigVersion,
    allowanceContextKey: current.allowanceContextKey,
    allowanceRevision: current.allowanceRevision,
    quotedAmountOut: current.quotedAmountOut.toString(),
    simulatedAmountOut: '850',
    dynamicDeductionBps: 1_500,
    marketBufferBps: 100,
    accountAutoSlippageBps: 1_600,
    createdAt: 1,
    expiresAt: 10,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  clearAccountAwareOutputSimulationForTests();
});

describe('account-aware automatic slippage', () => {
  it.each([1, 8453, 42161, 196, 4663, 860621])('enables verified Exact Input simulation on chain %i with normal prerequisites', (chainId) => {
    const raw = rawQuote();
    const config = getRouteFiOnchainConfig(chainId);
    if (!config.enabled) throw new Error('Expected configured RouteFi chain');
    raw.config = config;
    const input = { enabled: true, chainId, walletChainId: chainId, account, recipient,
      editedSide: 'pay' as const, currentQuoteKey: 'quote-key', executablePreviewKey: 'quote-key',
      quote: quote(raw), inputToken: { ...bnb, chainId }, outputToken: { ...tokenOut, chainId },
      balanceReady: true, balanceSufficient: true };
    expect(buildAccountAwareOutputRequest(input)?.chainId).toBe(chainId);
    expect(buildAccountAwareOutputRequest({ ...input, walletChainId: 999 })).toBeUndefined();
    expect(buildAccountAwareOutputRequest({ ...input, editedSide: 'receive' })).toBeUndefined();
    expect(buildAccountAwareOutputRequest({ ...input, balanceSufficient: false })).toBeUndefined();
    const erc20 = erc20RawQuote();
    erc20.config = config;
    expect(buildAccountAwareOutputRequest({ ...input, quote: quote(erc20),
      inputToken: { ...erc20TokenIn, chainId }, allowanceContextKey: 'unapproved' })).toBeUndefined();
  });

  it('rounds the observed account deduction upward and adds the existing 1% buffer', () => {
    expect(computeAccountAwareAutoSlippage({
      quotedAmountOut: 4_017_420_529_767_761n,
      simulatedAmountOut: 3_575_482_428_334_170n,
    })).toEqual({
      dynamicDeductionBps: 1_101,
      accountAutoSlippageBps: 1_201,
      exceedsMaximum: false,
    });
  });

  it('never turns a simulated gain into negative slippage', () => {
    expect(computeAccountAwareAutoSlippage({
      quotedAmountOut: 1_000n,
      simulatedAmountOut: 1_001n,
    })).toMatchObject({ dynamicDeductionBps: 0, accountAutoSlippageBps: 100 });
  });

  it('rejects a zero simulated output and flags values above the shared 80% limit', () => {
    expect(() => computeAccountAwareAutoSlippage({
      quotedAmountOut: 1_000n,
      simulatedAmountOut: 0n,
    })).toThrow('ACCOUNT_OUTPUT_ZERO');
    expect(computeAccountAwareAutoSlippage({
      quotedAmountOut: 1_000n,
      simulatedAmountOut: 100n,
    }).exceedsMaximum).toBe(true);
  });

  it('only creates requests for connected BSC exact-input RouteFi contexts', () => {
    expect(request()).toMatchObject({ chainId: 56, account, recipient, allowanceReady: true });
    expect(buildAccountAwareOutputRequest({
      enabled: true,
      chainId: 56,
      walletChainId: 56,
      account,
      editedSide: 'receive',
      currentQuoteKey: 'quote-key',
      executablePreviewKey: 'quote-key',
      quote: quote(),
      inputToken: bnb,
      outputToken: tokenOut,
      balanceReady: true,
      balanceSufficient: true,
    })).toBeUndefined();
  });

  it('skips ERC-20 account simulation until the current allowance is sufficient', () => {
    const raw = erc20RawQuote();
    const config = getRouteFiOnchainConfig(56);
    if (!config.enabled) throw new Error('BSC RouteFi config missing');
    const build = (allowance?: bigint) => buildAccountAwareOutputRequest({
      enabled: true,
      chainId: 56,
      walletChainId: 56,
      account,
      recipient,
      editedSide: 'pay',
      currentQuoteKey: 'quote-key',
      executablePreviewKey: 'quote-key',
      quote: quote(raw),
      inputToken: erc20TokenIn,
      outputToken: tokenOut,
      balanceReady: true,
      balanceSufficient: true,
      allowanceContextKey: 'allowance-context',
      allowanceSnapshot: allowance === undefined ? undefined : {
        chainId: 56,
        account,
        token: tokenInAddress,
        spender: config.contracts.swapExecutor,
        status: 'ready',
        allowance,
        revision: 1,
        observedAt: 1,
      },
    });

    expect(build()).toBeUndefined();
    expect(build(99n)).toBeUndefined();
    expect(build(100n)).toMatchObject({ allowanceReady: true, allowanceSufficient: true });
  });

  it('uses the final fixed route with diagnostic minOut=1 in a read-only account call', async () => {
    vi.mocked(callRouteFiRpcWithFailover).mockResolvedValue({
      data: encodeFunctionResult({
        abi: SWAP_EXECUTOR_ABI,
        functionName: 'swapExactInputWithRoute',
        result: 850n,
      }),
    });
    const current = request();
    const outcome = await simulateAccountAwareOutput(current, () => 1_700_000_000_000);

    expect(outcome).toMatchObject({
      status: 'ready',
      snapshot: {
        quotedAmountOut: '1000',
        simulatedAmountOut: '850',
        dynamicDeductionBps: 1_500,
        accountAutoSlippageBps: 1_600,
      },
    });
    const rpcInput = vi.mocked(callRouteFiRpcWithFailover).mock.calls[0]?.[1];
    expect(rpcInput).toMatchObject({ account, value: 100n, gas: 12_000_000n });
    const decoded = decodeFunctionData({ abi: SWAP_EXECUTOR_ABI, data: rpcInput!.data });
    expect(decoded.functionName).toBe('swapExactInputWithRoute');
    expect(decoded.args[2]).toBe(1n);
    expect(decoded.args[3]).toBe(recipient);
  });

  it('serializes different simulations for the same chain/account scope', async () => {
    type RpcResponse = Awaited<ReturnType<typeof callRouteFiRpcWithFailover>>;
    let resolveFirst!: (value: RpcResponse) => void;
    let resolveSecond!: (value: RpcResponse) => void;
    vi.mocked(callRouteFiRpcWithFailover)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));

    const first = simulateAccountAwareOutput(request(rawQuote(1_000n)));
    const second = simulateAccountAwareOutput(request(rawQuote(2_000n)));
    expect(callRouteFiRpcWithFailover).toHaveBeenCalledTimes(1);

    resolveFirst({
      data: encodeFunctionResult({
        abi: SWAP_EXECUTOR_ABI,
        functionName: 'swapExactInputWithRoute',
        result: 900n,
      }),
    });
    await first;
    await vi.waitFor(() => expect(callRouteFiRpcWithFailover).toHaveBeenCalledTimes(2));

    resolveSecond({
      data: encodeFunctionResult({
        abi: SWAP_EXECUTOR_ABI,
        functionName: 'swapExactInputWithRoute',
        result: 1_800n,
      }),
    });
    await expect(second).resolves.toMatchObject({ status: 'ready' });
  });

  it('skips stale queued simulations and runs only the latest request for a scope', async () => {
    type RpcResponse = Awaited<ReturnType<typeof callRouteFiRpcWithFailover>>;
    let resolveFirst!: (value: RpcResponse) => void;
    let resolveLatest!: (value: RpcResponse) => void;
    vi.mocked(callRouteFiRpcWithFailover)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveLatest = resolve; }))
      .mockResolvedValue({
        data: encodeFunctionResult({
          abi: SWAP_EXECUTOR_ABI,
          functionName: 'swapExactInputWithRoute',
          result: 2_700n,
        }),
      });

    const first = simulateAccountAwareOutput(request(rawQuote(1_000n)));
    const staleQueued = simulateAccountAwareOutput(request(rawQuote(2_000n)));
    const latest = simulateAccountAwareOutput(request(rawQuote(3_000n)));
    expect(callRouteFiRpcWithFailover).toHaveBeenCalledTimes(1);

    resolveFirst({
      data: encodeFunctionResult({
        abi: SWAP_EXECUTOR_ABI,
        functionName: 'swapExactInputWithRoute',
        result: 900n,
      }),
    });
    await first;
    await vi.waitFor(() => expect(callRouteFiRpcWithFailover).toHaveBeenCalledTimes(2));

    resolveLatest({
      data: encodeFunctionResult({
        abi: SWAP_EXECUTOR_ABI,
        functionName: 'swapExactInputWithRoute',
        result: 2_700n,
      }),
    });
    await expect(staleQueued).resolves.toMatchObject({
      status: 'unavailable',
      identity: request(rawQuote(2_000n)).identity,
    });
    await expect(latest).resolves.toMatchObject({
      status: 'ready',
      snapshot: {
        quotedAmountOut: '3000',
        simulatedAmountOut: '2700',
      },
    });
    expect(callRouteFiRpcWithFailover).toHaveBeenCalledTimes(2);
  });

  it('keeps an expired snapshot available while the same identity revalidates', () => {
    const current = request();
    expect(resolveAccountAwareOutputState(current, {
      status: 'ready',
      snapshot: snapshot(current),
    }, 11)).toMatchObject({
      status: 'pending',
      identity: current.identity,
      lastKnownGood: { accountAutoSlippageBps: 1_600 },
    });
  });

  it('keeps the previous display snapshot while the same identity is revalidating', () => {
    const current = request();
    const previous = snapshot(current);
    expect(resolveAccountAwareOutputState(current, {
      status: 'simulating',
      identity: current.identity,
      startedAt: 12,
      lastKnownGood: previous,
    })).toMatchObject({
      status: 'pending',
      identity: current.identity,
      lastKnownGood: { accountAutoSlippageBps: 1_600 },
    });
  });

  it('keeps the last successful snapshot when a background refresh is temporarily unavailable', () => {
    const current = request();
    const previous = snapshot(current);
    const unavailable = {
      status: 'unavailable' as const,
      identity: current.identity,
      retryAt: 100,
      lastKnownGood: previous,
    };

    expect(resolveAccountAwareOutputState(current, unavailable, 50)).toMatchObject({
      status: 'unavailable',
      identity: current.identity,
      lastKnownGood: { accountAutoSlippageBps: 1_600 },
    });
    expect(resolveAccountAwareOutputState(current, unavailable, 101)).toMatchObject({
      status: 'pending',
      identity: current.identity,
      lastKnownGood: { accountAutoSlippageBps: 1_600 },
    });
  });

  it('keeps the cached slippage while the same route refreshes its quoted output', () => {
    const previousRequest = request(rawQuote(1_000n));
    const refreshedRequest = request(rawQuote(1_100n));
    expect(refreshedRequest.identity).not.toBe(previousRequest.identity);

    expect(resolveAccountAwareOutputState(refreshedRequest, {
      status: 'ready',
      snapshot: snapshot(previousRequest),
    })).toMatchObject({
      status: 'pending',
      identity: refreshedRequest.identity,
      lastKnownGood: {
        quotedAmountOut: '1000',
        accountAutoSlippageBps: 1_600,
      },
    });
  });

  it('drops the cached slippage when the fixed route changes', () => {
    const previousRequest = request(rawQuote(1_000n));
    const refreshedRaw = rawQuote(1_100n);
    refreshedRaw.quote.route = {
      ...refreshedRaw.quote.route,
      routeHash: `0x${'b'.repeat(64)}`,
    };
    const refreshedRequest = request(refreshedRaw);

    expect(resolveAccountAwareOutputState(refreshedRequest, {
      status: 'ready',
      snapshot: snapshot(previousRequest),
    })).toEqual({
      status: 'pending',
      identity: refreshedRequest.identity,
    });
  });
});
