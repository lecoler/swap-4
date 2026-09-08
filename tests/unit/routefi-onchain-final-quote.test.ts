import { decodeFunctionData } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../src/ecosystems/evm/config/swap-transaction-policy';
import { ERC20_ABI, SWAP_EXECUTOR_ABI } from '../../src/ecosystems/evm/domains/routefi/onchain/abi';
import { FeeMode } from '../../src/ecosystems/evm/domains/routefi/onchain/fee-mode';
import { getRouteFiOnchainConfig } from '../../src/ecosystems/evm/domains/routefi/onchain/config';
import { routeFiVenueKey } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';
import type {
  QuoteParams,
  RouteFiOnchainQuoteResult,
  RouteFiOnchainRawQuote,
  RouteFiOnchainRoute,
} from '../../src/ecosystems/evm/domains/routefi/onchain/types';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { buildRouteFiOnchainFinalQuote } from '../../src/ecosystems/evm/domains/routefi/onchain/final-quote';
import {
  clearSwapAllowanceSnapshots,
  writeSwapAllowanceSnapshot,
} from '../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot';
import { MAX_UINT256_APPROVAL } from '../../src/ecosystems/evm/domains/wallet/approval';

const account = '0x1111111111111111111111111111111111111111' as const;
const recipient = '0x4444444444444444444444444444444444444444' as const;
const usdtAddress = '0x55d398326f99059ff775485246999027b3197955' as const;
const memeAddress = '0x2222222222222222222222222222222222222222' as const;
const baseUsdcAddress = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as const;
const ethereumUsdtAddress = '0xdAC17F958D2ee523a2206206994597C13D831ec7' as const;
const routeHash = `0x${'a'.repeat(64)}` as const;
const emptyBytes32 = `0x${'0'.repeat(64)}` as const;
const nowMs = 1_700_000_000_000;
const expectedDeadline = BigInt(
  Math.floor(nowMs / 1000) + EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
);

beforeEach(() => clearSwapAllowanceSnapshots());

const bnb: Token = {
  chainId: 56,
  address: ZERO_ADDRESS,
  symbol: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: usdtAddress,
  symbol: 'USDT',
  decimals: 18,
};

const meme: Token = {
  chainId: 56,
  address: memeAddress,
  symbol: 'MEME',
  decimals: 18,
};

const baseUsdc: Token = {
  chainId: 8453,
  address: baseUsdcAddress,
  symbol: 'USDC',
  decimals: 6,
};

const ethereumUsdt: Token = {
  chainId: 1,
  address: ethereumUsdtAddress,
  symbol: 'USDT',
  decimals: 6,
};

interface RawQuoteOverrides {
  params?: Partial<QuoteParams>;
  quote?: Partial<Omit<RouteFiOnchainQuoteResult, 'route'>> & {
    route?: Partial<RouteFiOnchainRoute>;
  };
}

function rawQuote(overrides: RawQuoteOverrides = {}): RouteFiOnchainRawQuote {
  const config = getRouteFiOnchainConfig(56);
  if (!config.enabled) throw new Error('BSC RouteFi Onchain config missing');
  const base: RouteFiOnchainRawQuote = {
    config,
    params: {
      tokenIn: bnb.address,
      tokenOut: usdt.address,
      amountIn: 100n,
      amountOut: 0n,
      feeMode: FeeMode.FROM_INPUT,
    },
    quote: {
      ok: true,
      route: {
        legs: [
          {
            protocolType: 1,
            venueKey: emptyBytes32,
            adapter: '0x3333333333333333333333333333333333333333',
            tokenIn: bnb.address,
            tokenOut: usdt.address,
            pool: '0x4444444444444444444444444444444444444444',
            fee: 2500,
            adapterData: '0x',
            poolHops: 1,
          },
        ],
        poolHopCount: 1,
        routeHash,
      },
      amountIn: 100n,
      amountOut: 300n,
      amountOutMin: 297n,
      requiredAmountIn: 100n,
      maxAmountIn: 0n,
      feeAmount: 0n,
      feeToken: ZERO_ADDRESS,
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: emptyBytes32,
    },
  };
  return {
    ...base,
    ...overrides,
    params: { ...base.params, ...overrides.params },
    quote: {
      ...base.quote,
      ...overrides.quote,
      route: {
        ...base.quote.route,
        ...overrides.quote?.route,
      },
    },
  };
}

function quoteResult(raw: RouteFiOnchainRawQuote): QuoteResult {
  return { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
    sourceId: 'routefi',
    requestKey: 'request-1',
    inputAmount: raw.quote.amountIn.toString(),
    outputAmount: raw.quote.amountOut.toString(),
    routeLabel: 'RouteFi Onchain',
    routeTokens: [raw.params.tokenIn, raw.params.tokenOut],
    raw,
  };
}

function withFstRoute(raw: RouteFiOnchainRawQuote): RouteFiOnchainRawQuote {
  return {
    ...raw,
    quote: {
      ...raw.quote,
      route: {
        ...raw.quote.route,
        legs: raw.quote.route.legs.map((leg) => ({ ...leg, protocolType: 0, venueKey: routeFiVenueKey('FST_SWAP') })),
      },
    },
  };
}

function publicClient(allowance: bigint) {
  return {
    readContract: vi.fn().mockResolvedValue(allowance),
  };
}

function normalizeDecodedAddresses(value: unknown): unknown {
  if (typeof value === 'string' && /^0x[a-fA-F0-9]{40}$/.test(value)) return value.toLowerCase();
  if (Array.isArray(value)) return value.map((item) => normalizeDecodedAddresses(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, nestedValue]) => [key, normalizeDecodedAddresses(nestedValue)]),
    );
  }
  return value;
}

describe('buildRouteFiOnchainFinalQuote', () => {
  it('uses cache-only allowance on the submit path and never reads the client', async () => {
    const raw = rawQuote({
      params: { tokenIn: usdt.address, tokenOut: ZERO_ADDRESS, amountIn: 100n, amountOut: 0n, feeMode: FeeMode.FROM_INPUT },
    });
    const client = publicClient(0n);
    writeSwapAllowanceSnapshot({
      chainId: 56,
      token: usdt.address,
      account,
      spender: raw.config.contracts.swapExecutor,
      allowance: 100n,
    });

    const finalQuote = await buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: usdt,
      account,
      baseSlippageBps: 100,
      publicClient: client,
      allowanceMode: 'cache-only',
      now: () => nowMs,
    });

    expect(finalQuote.needApprove).toBe(false);
    expect(client.readContract).not.toHaveBeenCalled();
  });

  it('rejects cache-only submission when allowance readiness is missing', async () => {
    const raw = rawQuote({
      params: { tokenIn: usdt.address, tokenOut: ZERO_ADDRESS, amountIn: 100n, amountOut: 0n, feeMode: FeeMode.FROM_INPUT },
    });
    const client = publicClient(100n);

    await expect(buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: usdt,
      account,
      baseSlippageBps: 100,
      publicClient: client,
      allowanceMode: 'cache-only',
    })).rejects.toThrow('ROUTEFI_ALLOWANCE_NOT_READY');
    expect(client.readContract).not.toHaveBeenCalled();
  });

  it('builds a native BNB exact-input swap without approval', async () => {
    const raw = rawQuote();
    const client = publicClient(0n);

    const finalQuote = await buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: bnb,
      account,
      baseSlippageBps: 100,
      publicClient: client,
      now: () => nowMs,
    });

    expect(client.readContract).not.toHaveBeenCalled();
    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.approveTx).toBeUndefined();
    expect(finalQuote.swapTx).toMatchObject({
      to: raw.config.contracts.swapExecutor,
      value: '100',
    });
    const decoded = decodeFunctionData({ abi: SWAP_EXECUTOR_ABI, data: finalQuote.swapTx.data });
    expect(decoded.functionName).toBe('swapExactInputWithRoute');
    expect(normalizeDecodedAddresses(decoded.args)).toEqual([
      raw.params,
      raw.quote.route,
      297n,
      account,
      expectedDeadline,
    ]);
  });

  it('uses the Base SwapExecutor as both swap target and the default unlimited approval spender', async () => {
    const config = getRouteFiOnchainConfig(8453);
    if (!config.enabled) throw new Error('Base RouteFi Onchain config missing');
    const baseRaw: RouteFiOnchainRawQuote = {
      ...rawQuote(),
      config,
      params: {
        tokenIn: baseUsdc.address,
        tokenOut: ZERO_ADDRESS,
        amountIn: 1_000_000n,
        amountOut: 0n,
        feeMode: FeeMode.FROM_OUTPUT,
      },
      quote: {
        ...rawQuote().quote,
        route: {
          ...rawQuote().quote.route,
          legs: rawQuote().quote.route.legs.map((leg) => ({
            ...leg,
            tokenIn: baseUsdc.address,
            tokenOut: ZERO_ADDRESS,
          })),
        },
        amountIn: 1_000_000n,
        requiredAmountIn: 1_000_000n,
      },
    };

    const finalQuote = await buildRouteFiOnchainFinalQuote({
      chainId: 8453,
      quote: quoteResult(baseRaw),
      inputToken: baseUsdc,
      account,
      baseSlippageBps: 100,
      publicClient: publicClient(0n),
      now: () => nowMs,
    });
    const approve = decodeFunctionData({ abi: ERC20_ABI, data: finalQuote.approveTx?.data ?? '0x' });

    expect(finalQuote.needApprove).toBe(true);
    expect(finalQuote.approveTx?.to).toBe(baseUsdc.address);
    expect(approve.functionName).toBe('approve');
    expect(approve.args).toEqual([config.contracts.swapExecutor, MAX_UINT256_APPROVAL]);
    expect(finalQuote.swapTx.to).toBe(config.contracts.swapExecutor);
  });

  it('encodes the custom recipient for exact-input and exact-output swaps', async () => {
    const exactInputRaw = rawQuote();
    const exactInput = await buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(exactInputRaw),
      inputToken: bnb,
      account,
      recipient,
      baseSlippageBps: 100,
      publicClient: publicClient(0n),
      now: () => nowMs,
    });
    const exactInputDecoded = decodeFunctionData({ abi: SWAP_EXECUTOR_ABI, data: exactInput.swapTx.data });
    expect(normalizeDecodedAddresses(exactInputDecoded.args)).toEqual([
      exactInputRaw.params,
      exactInputRaw.quote.route,
      297n,
      recipient,
      expectedDeadline,
    ]);

    const exactOutputRaw = rawQuote({
      params: { amountIn: 0n, amountOut: 300n },
      quote: { amountIn: 100n, amountOut: 300n, requiredAmountIn: 100n, maxAmountIn: 120n },
    });
    const exactOutput = await buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(exactOutputRaw),
      inputToken: bnb,
      account,
      recipient,
      publicClient: publicClient(0n),
      now: () => nowMs,
    });
    const exactOutputDecoded = decodeFunctionData({ abi: SWAP_EXECUTOR_ABI, data: exactOutput.swapTx.data });
    expect(normalizeDecodedAddresses(exactOutputDecoded.args)).toEqual([
      exactOutputRaw.params,
      exactOutputRaw.quote.route,
      300n,
      120n,
      recipient,
      expectedDeadline,
    ]);
  });

  it('skips ERC20 approval when allowance already covers exact input', async () => {
    const raw = rawQuote({
      params: { tokenIn: usdt.address, tokenOut: ZERO_ADDRESS, amountIn: 100n, amountOut: 0n, feeMode: FeeMode.FROM_INPUT },
    });
    const client = publicClient(100n);

    const finalQuote = await buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: usdt,
      account,
      baseSlippageBps: 100,
      publicClient: client,
      now: () => nowMs,
    });

    expect(client.readContract).toHaveBeenCalledWith(
      expect.objectContaining({
        address: usdt.address,
        functionName: 'allowance',
        args: [account, raw.config.contracts.swapExecutor.toLowerCase()],
      }),
    );
    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.approveTx).toBeUndefined();
    expect(finalQuote.swapTx.value).toBeUndefined();
  });

  it('adds ERC20 approval for exact input when allowance is insufficient', async () => {
    const raw = rawQuote({
      params: { tokenIn: usdt.address, tokenOut: ZERO_ADDRESS, amountIn: 100n, amountOut: 0n, feeMode: FeeMode.FROM_INPUT },
    });

    const finalQuote = await buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: usdt,
      account,
      approvalMode: 'exact',
      baseSlippageBps: 100,
      publicClient: publicClient(10n),
      now: () => nowMs,
    });

    expect(finalQuote.needApprove).toBe(true);
    expect(finalQuote.approveTx?.to).toBe(usdt.address);
    const decoded = decodeFunctionData({ abi: ERC20_ABI, data: finalQuote.approveTx!.data });
    expect(decoded.functionName).toBe('approve');
    expect(decoded.args).toEqual([raw.config.contracts.swapExecutor, 100n]);
  });

  it('builds reset and max approval calls for a nonzero insufficient Ethereum USDT allowance', async () => {
    const baseRaw = rawQuote({
      params: {
        tokenIn: ethereumUsdt.address,
        tokenOut: ZERO_ADDRESS,
        amountIn: 100n,
        amountOut: 0n,
        feeMode: FeeMode.FROM_INPUT,
      },
    });
    const raw: RouteFiOnchainRawQuote = {
      ...baseRaw,
      config: {
        enabled: true,
        chainId: 1,
        chainName: 'Ethereum',
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        contracts: {
          quoteEngine: '0x7Df448A6b2633F58c0F47EF54eF186A8ca184D9c',
          swapExecutor: '0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36',
        },
        defaultSlippageBps: 100,
        defaultDeadlineSeconds: 300,
      },
    };

    const finalQuote = await buildRouteFiOnchainFinalQuote({
      chainId: 1,
      quote: quoteResult(raw),
      inputToken: ethereumUsdt,
      account,
      approvalMode: 'exact',
      baseSlippageBps: 100,
      publicClient: publicClient(10n),
      now: () => nowMs,
    });

    expect(finalQuote.needApprove).toBe(true);
    expect(finalQuote.approveTxs).toHaveLength(2);
    const approvalAmounts = finalQuote.approveTxs!.map((tx) => {
      const decoded = decodeFunctionData({ abi: ERC20_ABI, data: tx.data });
      expect(decoded.functionName).toBe('approve');
      expect(decoded.args[0]).toBe(raw.config.contracts.swapExecutor);
      return decoded.args[1];
    });
    expect(approvalAmounts).toEqual([0n, 100n]);
    expect(finalQuote.approveTx).toEqual(finalQuote.approveTxs?.[0]);
  });

  it('uses maxAmountIn as native value for exact-output swaps', async () => {
    const raw = rawQuote({
      params: { tokenIn: ZERO_ADDRESS, tokenOut: usdt.address, amountIn: 0n, amountOut: 300n, feeMode: FeeMode.FROM_INPUT },
      quote: { amountIn: 100n, amountOut: 300n, amountOutMin: 0n, maxAmountIn: 120n },
    });

    const finalQuote = await buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: bnb,
      account,
      publicClient: publicClient(0n),
      now: () => nowMs,
    });

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.swapTx.value).toBe('120');
    const decoded = decodeFunctionData({ abi: SWAP_EXECUTOR_ABI, data: finalQuote.swapTx.data });
    expect(decoded.functionName).toBe('swapExactOutputWithRoute');
    expect(normalizeDecodedAddresses(decoded.args)).toEqual([
      raw.params,
      raw.quote.route,
      300n,
      120n,
      account,
      expectedDeadline,
    ]);
  });

  it('executes taxed Exact Output compatibility as fixed Exact Input with the user target as minOut', async () => {
    const baseRaw = rawQuote({
      params: {
        tokenIn: ZERO_ADDRESS,
        tokenOut: usdt.address,
        amountIn: 120n,
        amountOut: 0n,
        feeMode: FeeMode.FROM_INPUT,
      },
      quote: {
        amountIn: 100n,
        amountOut: 309n,
        amountOutMin: 0n,
        requiredAmountIn: 100n,
        maxAmountIn: 120n,
      },
    });
    const raw: RouteFiOnchainRawQuote = {
      ...baseRaw,
      exactOutputCompatibility: {
        mode: 'tax-compensated-exact-input',
        requestedAmountOut: 300n,
        grossAmountOut: 309n,
        taxBps: 280,
        marketSlippageBps: 100,
      },
    };

    const finalQuote = await buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: bnb,
      account,
      publicClient: publicClient(0n),
      baseSlippageBps: 380,
      now: () => nowMs,
    });

    expect(finalQuote.swapTx.value).toBe('120');
    const decoded = decodeFunctionData({ abi: SWAP_EXECUTOR_ABI, data: finalQuote.swapTx.data });
    expect(decoded.functionName).toBe('swapExactInputWithRoute');
    expect(normalizeDecodedAddresses(decoded.args)).toEqual([
      raw.params,
      raw.quote.route,
      300n,
      account,
      expectedDeadline,
    ]);
  });

  it('approves maxAmountIn for ERC20 exact-output swaps', async () => {
    const raw = rawQuote({
      params: { tokenIn: meme.address, tokenOut: usdt.address, amountIn: 0n, amountOut: 300n, feeMode: FeeMode.FROM_OUTPUT },
      quote: { amountIn: 100n, amountOut: 300n, amountOutMin: 0n, maxAmountIn: 120n },
    });

    const finalQuote = await buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: meme,
      account,
      approvalMode: 'exact',
      publicClient: publicClient(119n),
      now: () => nowMs,
    });

    expect(finalQuote.needApprove).toBe(true);
    const decoded = decodeFunctionData({ abi: ERC20_ABI, data: finalQuote.approveTx!.data });
    expect(decoded.functionName).toBe('approve');
    expect(decoded.args).toEqual([raw.config.contracts.swapExecutor, 120n]);
    expect(finalQuote.swapTx.value).toBeUndefined();
  });

  it('ignores removed execution-mode input and always includes the fixed route', async () => {
    const raw = rawQuote();
    const legacyModeKey = ['execution', 'Mode'].join('');
    const legacyModeValue = ['fast', '-', 'swap'].join('');

    const finalQuote = await buildRouteFiOnchainFinalQuote({
      ...{ [legacyModeKey]: legacyModeValue },
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: bnb,
      account,
      baseSlippageBps: 100,
      publicClient: publicClient(0n),
      now: () => nowMs,
    });

    const decoded = decodeFunctionData({ abi: SWAP_EXECUTOR_ABI, data: finalQuote.swapTx.data });
    expect(finalQuote.finalQuoteId).toBe('onchain-fixed-route-request-1');
    expect(decoded.functionName).toBe('swapExactInputWithRoute');
    expect(normalizeDecodedAddresses(decoded.args)).toEqual([
      raw.params,
      raw.quote.route,
      297n,
      account,
      expectedDeadline,
    ]);
  });

  it('keeps exact-output swaps on the fixed route', async () => {
    const raw = rawQuote({
      params: { tokenIn: ZERO_ADDRESS, tokenOut: usdt.address, amountIn: 0n, amountOut: 300n, feeMode: FeeMode.FROM_INPUT },
      quote: { amountIn: 100n, amountOut: 300n, amountOutMin: 0n, maxAmountIn: 120n },
    });

    const finalQuote = await buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: bnb,
      account,
      publicClient: publicClient(0n),
      now: () => nowMs,
    });

    const decoded = decodeFunctionData({ abi: SWAP_EXECUTOR_ABI, data: finalQuote.swapTx.data });
    expect(finalQuote.finalQuoteId).toBe('onchain-fixed-route-request-1');
    expect(decoded.functionName).toBe('swapExactOutputWithRoute');
  });

  it('applies additive FST slippage only to exact-input calldata', async () => {
    const raw = withFstRoute(rawQuote({ quote: { amountOut: 1_000n, amountOutMin: 990n } }));
    const finalQuote = await buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: bnb,
      account,
      publicClient: publicClient(0n),
      now: () => nowMs,
      baseSlippageBps: 100,
    });

    const decoded = decodeFunctionData({ abi: SWAP_EXECUTOR_ABI, data: finalQuote.swapTx.data });
    expect(decoded.functionName).toBe('swapExactInputWithRoute');
    expect(normalizeDecodedAddresses(decoded.args)).toEqual([
      raw.params,
      raw.quote.route,
      890n,
      account,
      expectedDeadline,
    ]);
  });

  it('keeps fresh QuoteEngine maxAmountIn for FST exact-output native value and calldata', async () => {
    const raw = withFstRoute(rawQuote({
      params: { tokenIn: ZERO_ADDRESS, tokenOut: usdt.address, amountIn: 0n, amountOut: 300n, feeMode: FeeMode.FROM_INPUT },
      quote: { amountIn: 100n, amountOut: 300n, amountOutMin: 0n, requiredAmountIn: 100n, maxAmountIn: 120n },
    }));
    const finalQuote = await buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: bnb,
      account,
      publicClient: publicClient(0n),
      now: () => nowMs,
      baseSlippageBps: 100,
    });

    expect(finalQuote.swapTx.value).toBe('120');
    const decoded = decodeFunctionData({ abi: SWAP_EXECUTOR_ABI, data: finalQuote.swapTx.data });
    expect(normalizeDecodedAddresses(decoded.args)).toEqual([
      raw.params,
      raw.quote.route,
      300n,
      120n,
      account,
      expectedDeadline,
    ]);
  });

  it('uses raw FST exact-output maxAmountIn for the allowance threshold', async () => {
    const raw = withFstRoute(rawQuote({
      params: { tokenIn: meme.address, tokenOut: usdt.address, amountIn: 0n, amountOut: 300n, feeMode: FeeMode.FROM_OUTPUT },
      quote: { amountIn: 100n, amountOut: 300n, amountOutMin: 0n, requiredAmountIn: 100n, maxAmountIn: 120n },
    }));
    const finalQuote = await buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: meme,
      account,
      publicClient: publicClient(120n),
      now: () => nowMs,
      baseSlippageBps: 100,
    });
    expect(finalQuote.needApprove).toBe(false);
  });

  it('requires explicit base slippage for exact-input final quotes', async () => {
    const raw = rawQuote();
    await expect(buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: bnb,
      account,
      publicClient: publicClient(0n),
      now: () => nowMs,
    })).rejects.toThrow('ROUTEFI_SUBMIT_SLIPPAGE_REQUIRED');
  });

  it('does not build a transaction when the quote has no route legs', async () => {
    const raw = rawQuote({ quote: { route: { legs: [], poolHopCount: 0, routeHash } } });

    await expect(buildRouteFiOnchainFinalQuote({
      chainId: 56,
      quote: quoteResult(raw),
      inputToken: bnb,
      account,
      publicClient: publicClient(0n),
      now: () => nowMs,
    })).rejects.toThrow('NO_ROUTE');
  });
});
