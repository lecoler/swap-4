import { decodeFunctionData } from 'viem';
import { beforeEach, describe, expect, it } from 'vitest';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import {
  buildV2ChildFinalQuote,
} from '../../src/ecosystems/evm/domains/quotes/v2-child/v2-child-final-quote';
import { V2_ROUTER_SWAP_ABI } from '../../src/ecosystems/evm/domains/quotes/v2-child/v2-routing-abi';
import type {
  Token,
} from '../../src/ecosystems/evm/domains/routefi/types';
import {
  clearSwapAllowanceSnapshots,
  writeSwapAllowanceSnapshot,
} from '../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot';

const account = '0x1111111111111111111111111111111111111111';
const handler = '0xa270A777C2E834719b3311f929eDA4160F4AA7F8';
const router = '0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4';
const wrappedNative = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const child = '0x64E4fea6e4F3637025c7Bcd878E2B238B01f7D4e';
const now = 1_800_000_000_000;

const nativeToken: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  decimals: 18,
};
const childToken: Token = {
  chainId: 56,
  address: child,
  symbol: 'insurance',
  decimals: 18,
};

function buildQuote(input: {
  method: 1 | 2 | 4 | 5;
  quoteKind: 0 | 1;
  value: bigint;
}): QuoteResult {
  return {
    sourceId: 'evm-v2-child',
    requestKey: `request-${input.method}`,
    inputAmount: '1',
    outputAmount: '2',
    routeLabel: 'BNB → insurance',
    routeTokens: [wrappedNative, child],
    raw: {
      kind: 'evm-v2-child',
      handlerAddress: handler,
      abiVersion: 'v2-routing-v1',
      routerAddress: router,
      quoteKind: input.quoteKind,
      executionSlippageBps: 200,
      contracts: { contract: router },
      swap: {
        method: input.method,
        router,
        quotedAmountIn: 1_000n,
        quotedAmountOut: 2_000n,
        amountIn: 1_000n,
        amountOut: 2_000n,
        amountOutMin: 1_960n,
        amountInMax: 1_020n,
        path: [wrappedNative, child],
        value: input.value,
      },
      amounts: [1_000n, 2_000n],
    },
  };
}

describe('evm-v2-child final quote', () => {
  beforeEach(() => {
    clearSwapAllowanceSnapshots();
  });

  it('builds exact-input native calldata with the RouteFi deadline policy', async () => {
    const result = await buildV2ChildFinalQuote({
      chainId: 56,
      quote: buildQuote({ method: 1, quoteKind: 0, value: 1_000n }),
      inputToken: nativeToken,
      account,
      now: () => now,
    });
    const decoded = decodeFunctionData({
      abi: V2_ROUTER_SWAP_ABI,
      data: result.swapTx.data,
    });

    expect(result.swapTx.to).toBe(router);
    expect(result.swapTx.value).toBe('1000');
    expect(decoded.functionName).toBe(
      'swapExactETHForTokensSupportingFeeOnTransferTokens',
    );
    expect(decoded.args?.[0]).toBe(1_960n);
    expect(decoded.args?.[2]).toBe(account);
    expect(decoded.args?.[3]).toBe(1_800_001_200n);
  });

  it('uses amountInMax as native value for exact output', async () => {
    const result = await buildV2ChildFinalQuote({
      chainId: 56,
      quote: buildQuote({ method: 4, quoteKind: 1, value: 1_020n }),
      inputToken: nativeToken,
      account,
      now: () => now,
    });
    const decoded = decodeFunctionData({
      abi: V2_ROUTER_SWAP_ABI,
      data: result.swapTx.data,
    });

    expect(result.swapTx.value).toBe('1020');
    expect(decoded.functionName).toBe('swapETHForExactTokens');
    expect(decoded.args?.[0]).toBe(2_000n);
    expect(decoded.args?.[3]).toBe(1_800_001_200n);
  });

  it('uses the shared allowance-not-ready signal when the ERC-20 snapshot is unresolved', async () => {
    await expect(buildV2ChildFinalQuote({
      chainId: 56,
      quote: buildQuote({ method: 2, quoteKind: 0, value: 0n }),
      inputToken: childToken,
      account,
      allowanceMode: 'cache-only',
      now: () => now,
    })).rejects.toThrow('SWAP_ALLOWANCE_NOT_READY');
  });

  it('builds an independent direct approval plan for V2 ERC-20 input', async () => {
    writeSwapAllowanceSnapshot({
      chainId: 56,
      account,
      token: child,
      spender: router,
      allowance: 0n,
    });

    const result = await buildV2ChildFinalQuote({
      chainId: 56,
      quote: buildQuote({ method: 2, quoteKind: 0, value: 0n }),
      inputToken: childToken,
      account,
      allowanceMode: 'cache-only',
      approvalMode: 'exact',
      now: () => now,
    });

    expect(result.needApprove).toBe(true);
    expect(result.approval?.spender).toBe(router);
    expect(result.approval?.decision.plan).toMatchObject({
      status: 'action-required',
      strategy: 'direct',
      requiredAmount: 1_000n,
      targetAmount: 1_000n,
      steps: [{ kind: 'approve', amount: 1_000n }],
    });
    expect(result.approveTxs).toHaveLength(1);
  });

  it('keeps V2 on the single trade action path when allowance is sufficient', async () => {
    writeSwapAllowanceSnapshot({
      chainId: 56,
      account,
      token: child,
      spender: router,
      allowance: 1_020n,
    });

    const result = await buildV2ChildFinalQuote({
      chainId: 56,
      quote: buildQuote({ method: 5, quoteKind: 1, value: 0n }),
      inputToken: childToken,
      account,
      allowanceMode: 'cache-only',
      approvalMode: 'exact',
      now: () => now,
    });

    expect(result.needApprove).toBe(false);
    expect(result.approval?.requiredAmount).toBe(1_020n);
    expect(result.approval?.decision.plan.status).toBe('satisfied');
    expect(result.approveTxs).toBeUndefined();
  });
});
