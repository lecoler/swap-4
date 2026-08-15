import { beforeEach, describe, expect, it } from 'vitest';
import { decodeFunctionData } from 'viem';
import { BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/internal-market-aggregator';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { buildBscInternalAggregatorIntent } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-intent';
import { appendBscInternalMarketLeg } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-route';
import { BSC_INTERNAL_AGGREGATOR_EXECUTOR_ABI } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-executor-abi';
import { buildBscInternalAggregatorFinalQuote } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-final-quote';
import type { BscInternalAggregatorRawQuote } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-types';
import {
  clearSwapAllowanceSnapshots,
  writeSwapAllowanceSnapshot,
} from '../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot';

const account = '0x9999999999999999999999999999999999999999' as const;
const mainAddress = '0x1111111111111111111111111111111111111111' as const;
const mainToken: Token = {
  chainId: 56,
  address: mainAddress,
  symbol: 'MAIN',
  name: 'Main',
  decimals: 18,
};

function buildQuote(
  inputToken: Token,
  actualRaised: `0x${string}`,
  outputToken: Token = mainToken,
  isSell = false,
  kind: 'fourmeme' | 'cheese' = 'cheese',
): QuoteResult {
  const match = {
    kind,
    mainTokenAddress: mainAddress,
    raisedTokenAddress: actualRaised,
    isSell,
  };
  const intent = buildBscInternalAggregatorIntent({
    profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
    match,
    inputToken,
    outputToken,
    actualRaisedTokenAddress: actualRaised,
    capabilityRevision: `${kind}:revision`,
    quoteSide: 'exactIn',
  })!;
  const route = {
    ...appendBscInternalMarketLeg({ intent }),
    routeHash: `0x${'78'.repeat(32)}` as const,
  };
  const params = {
    tokenIn: intent.quoteParamTokenInAddress,
    tokenOut: intent.quoteParamTokenOutAddress,
    amountIn: 100n,
    amountOut: 0n,
    feeMode: 0 as const,
  };
  const contractQuote = {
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
  const raw: BscInternalAggregatorRawQuote = {
    executionProvider: 'bsc-internal-aggregator-v1',
    kind,
    match,
    intent,
    selectedInputToken: intent.selectedInputTokenAddress,
    selectedOutputToken: intent.selectedOutputTokenAddress,
    nativeIn: intent.nativeIn,
    nativeOut: intent.nativeOut,
    quoteParamTokenIn: intent.quoteParamTokenInAddress,
    quoteParamTokenOut: intent.quoteParamTokenOutAddress,
    routeInputToken: intent.routeInputTokenAddress,
    routeOutputToken: intent.routeOutputTokenAddress,
    mainToken: mainAddress,
    actualRaisedToken: actualRaised,
    settlementRouteToken: intent.settlementRouteTokenAddress,
    params,
    route,
    quote: contractQuote,
    effectiveSlippageBps: 100,
    previewAmountOutMin: 990n,
    quoteEngine: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.quoteEngine,
    swapExecutor: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.swapExecutor,
    approvalSpender: intent.approvalSpenderAddress,
    adapter: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.internalMarketAdapter,
    venueKey: intent.venueKey,
    adapterDataHash: intent.adapterDataHash,
    capabilityRevision: intent.capabilityRevision,
    configVersion: intent.configVersion,
    routeCacheIdentity: 'route-cache',
    executionIdentityBase: 'executable-base',
    executableIdentity: 'executable-base|100|990',
    recipient: account,
    quotedAt: 1_000_000,
  };
  return {
    sourceId: kind,
    requestKey: 'request',
    inputAmount: '100',
    outputAmount: '1000',
    routeLabel: `内盘聚合 · ${kind === 'fourmeme' ? 'FourMeme' : 'Cheese'}`,
    routeTokens: [inputToken.address, outputToken.address],
    raw,
  };
}

describe('BSC 内盘聚合 FinalQuote', () => {
  beforeEach(() => clearSwapAllowanceSnapshots());

  it('Native BNB 不授权、发送 value，并忽略合约 raw 90% 最小接收', async () => {
    const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', name: 'BNB', decimals: 18 };
    const finalQuote = await buildBscInternalAggregatorFinalQuote({
      chainId: 56,
      quote: buildQuote(bnb, ZERO_ADDRESS),
      inputToken: bnb,
      outputToken: mainToken,
      account,
      effectiveSlippageBps: 100,
      now: () => 1_000_000,
    });

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.approval).toBeUndefined();
    expect(finalQuote.swapTx.to).toBe(BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.swapExecutor);
    expect(finalQuote.swapTx.value).toBe('100');
    const decoded = decodeFunctionData({
      abi: BSC_INTERNAL_AGGREGATOR_EXECUTOR_ABI,
      data: finalQuote.swapTx.data,
    });
    expect(decoded.functionName).toBe('swapExactInputWithRoute');
    expect(decoded.args?.[2]).toBe(990n);
    expect(decoded.args?.[2]).not.toBe(900n);
    expect(decoded.args?.[3]).toBe(account);
  });

  it('ERC-20 只向聚合 Executor 请求 amountIn allowance', async () => {
    const raised: Token = {
      chainId: 56,
      address: '0x2222222222222222222222222222222222222222',
      symbol: 'RAISED',
      name: 'Raised',
      decimals: 18,
    };
    writeSwapAllowanceSnapshot({
      chainId: 56,
      token: raised.address,
      account,
      spender: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.approvalSpender,
      allowance: 0n,
    });
    const finalQuote = await buildBscInternalAggregatorFinalQuote({
      chainId: 56,
      quote: buildQuote(raised, raised.address),
      inputToken: raised,
      outputToken: mainToken,
      account,
      effectiveSlippageBps: 100,
      approvalMode: 'exact',
      allowanceMode: 'cache-only',
      now: () => 1_000_000,
    });

    expect(finalQuote.needApprove).toBe(true);
    expect(finalQuote.approval).toMatchObject({
      spender: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.swapExecutor,
      requiredAmount: 100n,
    });
    expect(finalQuote.swapTx.value).toBeUndefined();
  });

  it('卖出内盘币时授权主币，并把实际募集币作为 Executor 输出边界', async () => {
    const raised: Token = {
      chainId: 56,
      address: '0x2222222222222222222222222222222222222222',
      symbol: 'RAISED',
      name: 'Raised',
      decimals: 18,
    };
    writeSwapAllowanceSnapshot({
      chainId: 56,
      token: mainToken.address,
      account,
      spender: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.approvalSpender,
      allowance: 0n,
    });
    const finalQuote = await buildBscInternalAggregatorFinalQuote({
      chainId: 56,
      quote: buildQuote(mainToken, raised.address, raised, true),
      inputToken: mainToken,
      outputToken: raised,
      account,
      effectiveSlippageBps: 100,
      approvalMode: 'exact',
      allowanceMode: 'cache-only',
      now: () => 1_000_000,
    });

    expect(finalQuote.approval).toMatchObject({
      token: mainToken.address,
      spender: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.swapExecutor,
      requiredAmount: 100n,
    });
    expect(finalQuote.swapTx.value).toBeUndefined();
    const decoded = decodeFunctionData({
      abi: BSC_INTERNAL_AGGREGATOR_EXECUTOR_ABI,
      data: finalQuote.swapTx.data,
    });
    expect(decoded.functionName).toBe('swapExactInputWithRoute');
    expect(decoded.args?.[0]).toMatchObject({
      tokenIn: mainToken.address,
      tokenOut: raised.address,
      amountIn: 100n,
    });
  });

  it('FourMeme V2 聚合卖出只向官方 TokenManager 请求主代币 allowance', async () => {
    const raised: Token = {
      chainId: 56,
      address: '0x2222222222222222222222222222222222222222',
      symbol: 'RAISED',
      name: 'Raised',
      decimals: 18,
    };
    const tokenManager = BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.venues.fourmeme.sellApprovalSpender!;
    writeSwapAllowanceSnapshot({
      chainId: 56,
      token: mainToken.address,
      account,
      spender: tokenManager,
      allowance: 0n,
    });
    const finalQuote = await buildBscInternalAggregatorFinalQuote({
      chainId: 56,
      quote: buildQuote(mainToken, raised.address, raised, true, 'fourmeme'),
      inputToken: mainToken,
      outputToken: raised,
      account,
      effectiveSlippageBps: 100,
      approvalMode: 'exact',
      allowanceMode: 'cache-only',
      now: () => 1_000_000,
    });

    expect(finalQuote.approval).toMatchObject({
      token: mainToken.address,
      spender: tokenManager,
      requiredAmount: 100n,
    });
    expect(finalQuote.approveTx?.to).toBe(mainToken.address);
    expect(finalQuote.swapTx.to).toBe(BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.swapExecutor);
  });

  it('拒绝 recipient、滑点、capability 与 protection identity 过期', async () => {
    const raised: Token = {
      chainId: 56,
      address: '0x2222222222222222222222222222222222222222',
      symbol: 'RAISED',
      name: 'Raised',
      decimals: 18,
    };
    writeSwapAllowanceSnapshot({
      chainId: 56,
      token: raised.address,
      account,
      spender: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.approvalSpender,
      allowance: 100n,
    });
    const quote = buildQuote(raised, raised.address);
    const build = (candidate: QuoteResult, overrides = {}) => buildBscInternalAggregatorFinalQuote({
      chainId: 56,
      quote: candidate,
      inputToken: raised,
      outputToken: mainToken,
      account,
      effectiveSlippageBps: 100,
      allowanceMode: 'cache-only' as const,
      now: () => 1_000_000,
      ...overrides,
    });

    await expect(build(quote, {
      recipient: '0x8888888888888888888888888888888888888888',
    })).rejects.toThrow('EXECUTION_IDENTITY_CHANGED');
    await expect(build(quote, { effectiveSlippageBps: 200 })).rejects.toThrow('EXECUTION_IDENTITY_CHANGED');

    const raw = quote.raw as BscInternalAggregatorRawQuote;
    await expect(build({
      ...quote,
      raw: { ...raw, capabilityRevision: 'changed' },
    })).rejects.toThrow('EXECUTION_IDENTITY_CHANGED');
    await expect(build({
      ...quote,
      raw: { ...raw, executableIdentity: 'tampered' },
    })).rejects.toThrow('PROTECTION_CHANGED');
  });

  it('拒绝超过 30 秒的 stale raw quote', async () => {
    const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', name: 'BNB', decimals: 18 };
    await expect(buildBscInternalAggregatorFinalQuote({
      chainId: 56,
      quote: buildQuote(bnb, ZERO_ADDRESS),
      inputToken: bnb,
      outputToken: mainToken,
      account,
      effectiveSlippageBps: 100,
      now: () => 1_030_001,
    })).rejects.toThrow('EXECUTION_IDENTITY_CHANGED');
  });
});
