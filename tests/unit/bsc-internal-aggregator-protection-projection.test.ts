import { describe, expect, it } from 'vitest';
import { BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/internal-market-aggregator';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { buildBscInternalAggregatorIntent } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-intent';
import { appendBscInternalMarketLeg } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-route';
import type { BscInternalAggregatorRawQuote } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-types';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { reprojectFreshBscInternalAggregatorQuote } from '../../src/ecosystems/evm/features/swap/page/bsc-internal-aggregator-protection-projection';

const account = '0x9999999999999999999999999999999999999999' as const;
const main = '0x1111111111111111111111111111111111111111' as const;
const raised = '0x2222222222222222222222222222222222222222' as const;

function fixture() {
  const match = { kind: 'fourmeme' as const, mainTokenAddress: main, raisedTokenAddress: raised, isSell: false };
  const intent = buildBscInternalAggregatorIntent({
    profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
    match,
    inputToken: { chainId: 56, address: raised, symbol: 'R', name: 'R', decimals: 18 },
    outputToken: { chainId: 56, address: main, symbol: 'MAIN', name: 'MAIN', decimals: 18 },
    actualRaisedTokenAddress: raised,
    capabilityRevision: 'revision',
    quoteSide: 'exactIn',
  })!;
  const route = {
    ...appendBscInternalMarketLeg({ intent }),
    routeHash: `0x${'12'.repeat(32)}` as const,
  };
  const params = { tokenIn: raised, tokenOut: main, amountIn: 100n, amountOut: 0n, feeMode: 0 as const };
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
    kind: 'fourmeme',
    match,
    intent,
    selectedInputToken: raised,
    selectedOutputToken: main,
    nativeIn: false,
    nativeOut: false,
    quoteParamTokenIn: raised,
    quoteParamTokenOut: main,
    routeInputToken: raised,
    routeOutputToken: main,
    mainToken: main,
    actualRaisedToken: raised,
    settlementRouteToken: raised,
    params,
    route,
    quote: contractQuote,
    effectiveSlippageBps: 100,
    previewAmountOutMin: 990n,
    quoteEngine: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.quoteEngine,
    swapExecutor: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.swapExecutor,
    approvalSpender: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.approvalSpender,
    adapter: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.internalMarketAdapter,
    venueKey: intent.venueKey,
    adapterDataHash: intent.adapterDataHash,
    capabilityRevision: intent.capabilityRevision,
    configVersion: intent.configVersion,
    routeCacheIdentity: 'route-cache',
    executionIdentityBase: 'base',
    executableIdentity: 'base|100|990',
    recipient: account,
    quotedAt: 1_000,
  };
  const quote: QuoteResult = {
    sourceId: 'fourmeme',
    requestKey: 'old',
    inputAmount: '100',
    outputAmount: '1000',
    minReceiveAmount: '990',
    routeLabel: '内盘聚合 · FourMeme',
    routeTokens: [raised, main],
    preview: {
      previewQuoteId: 'old-preview',
      quoteSide: 'EXACT_INPUT',
      expectedAmountOut: '1000',
      amountOutMin: '990',
      expiresAt: new Date(16_000).toISOString(),
    },
    raw,
  };
  return { intent, quote };
}

describe('BSC 内盘聚合滑点本地重投影', () => {
  it('只改滑点时同步复用 amountOut，并忽略合约 raw 90% 容差', () => {
    const { intent, quote } = fixture();
    const result = reprojectFreshBscInternalAggregatorQuote({
      quote,
      requestKey: 'new',
      amountIn: '100',
      slippageBps: 200,
      inputTokenAddress: raised,
      outputTokenAddress: main,
      account,
      intent,
      now: 2_000,
    });
    const raw = result?.raw as BscInternalAggregatorRawQuote;

    expect(result?.requestKey).toBe('new');
    expect(result?.outputAmount).toBe('1000');
    expect(result?.minReceiveAmount).toBe('980');
    expect(result?.preview?.amountOutMin).toBe('980');
    expect(raw.quote.amountOutMin).toBe(900n);
    expect(raw.previewAmountOutMin).toBe(980n);
    expect(raw.executableIdentity).toBe('base|200|980');
  });

  it('金额、Intent 或 freshness 变化时拒绝本地伪续期', () => {
    const { intent, quote } = fixture();
    const base = {
      quote,
      requestKey: 'new',
      amountIn: '100',
      slippageBps: 200,
      inputTokenAddress: raised,
      outputTokenAddress: main,
      account,
      intent,
      now: 2_000,
    };

    expect(reprojectFreshBscInternalAggregatorQuote({ ...base, amountIn: '101' })).toBeUndefined();
    expect(reprojectFreshBscInternalAggregatorQuote({
      ...base,
      intent: { ...intent, capabilityRevision: 'changed' },
    })).toBeUndefined();
    expect(reprojectFreshBscInternalAggregatorQuote({ ...base, now: 16_000 })).toBeUndefined();
  });
});
