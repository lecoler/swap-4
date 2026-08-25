import { getAbiItem, toFunctionSelector } from 'viem';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildUnifiedV7ProtocolLabels,
  buildUnifiedV7ChildHints,
  resolveUnifiedV7QuoteFunctionName,
  selectPreferredUnifiedV7Plan,
  shouldRediscoverUnifiedV7Route,
} from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/quote-source';
import {
  buildUnifiedV7DiscardedQuoteDiagnostic,
  clearUnifiedV7DevelopmentDiagnosticForTests,
  dismissUnifiedV7DevelopmentDiagnostic,
  recheckUnifiedV7DiscardedQuoteComparisons,
  retainUnifiedV7DevelopmentDiagnostic,
} from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/development-diagnostic';
import { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { routeFiVenueKey } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type {
  UnifiedExactOutputPlan,
  UnifiedExecutionPlan,
} from '../../src/ecosystems/evm/domains/unified/core/types';

function exactInputPlan(expectedUserAmountOut: bigint): UnifiedExecutionPlan {
  return {
    expectedUserAmountOut,
    mainRoute: { routeHash: `0x${'a'.repeat(64)}` },
  } as UnifiedExecutionPlan;
}

function exactOutputPlan(requiredAmountIn: bigint): UnifiedExactOutputPlan {
  return {
    requiredAmountIn,
    executionPlan: { mainRoute: { routeHash: `0x${'a'.repeat(64)}` } },
  } as UnifiedExactOutputPlan;
}

describe('Unified V7 route refresh fallback', () => {
  afterEach(() => clearUnifiedV7DevelopmentDiagnosticForTests());
  it('passes only configured mother tokens to V7 child discovery', () => {
    const context: Pick<QuoteRequestContext, 'inputToken' | 'outputToken'> = {
      inputToken: {
        chainId: 56,
        address: '0x0000000000000000000000000000000000000000',
        symbol: 'BNB',
        name: 'BNB',
        decimals: 18,
      },
      outputToken: {
        chainId: 56,
        address: '0xc0a2ecac63df3e0f1ffb0f7fa16fb554cda71586',
        symbol: 'ZUZU',
        name: 'ZUZU',
        decimals: 18,
        v2Routing: {
          routerAddress: '0xc0e6eef914d7bb0d4e6f72bc64ed69383fdb06e4',
          additionalBaseAddresses: ['0xbfdc0e91698b4f7252d5a8903e4682c5733460c5'],
          tokenListVersion: 'test-child-v1',
        },
      },
    };

    expect(buildUnifiedV7ChildHints(context)).toEqual([{
      childToken: '0xc0A2eCac63Df3e0f1fFB0F7fA16fB554CdA71586',
      router: '0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4',
      baseTokens: ['0xbfdc0e91698b4F7252d5a8903E4682c5733460C5'],
    }]);
  });

  it('keeps a configured mother token when it is the opposite trade endpoint', () => {
    const context: Pick<QuoteRequestContext, 'inputToken' | 'outputToken'> = {
      inputToken: {
        chainId: 56,
        address: '0x671ECbCb89EE3F85E2199294E723D309d98C4444',
        symbol: '哭哭马',
        name: '哭哭马',
        decimals: 18,
      },
      outputToken: {
        chainId: 56,
        address: '0xabe8f9D58a1A84a11b7E8B2c61f08458586b3a72',
        symbol: '酷马',
        name: '酷马',
        decimals: 18,
        v2Routing: {
          routerAddress: '0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4',
          additionalBaseAddresses: ['0x671ECbCb89EE3F85E2199294E723D309d98C4444'],
          tokenListVersion: 'test-child-parent-v1',
        },
      },
    };

    expect(buildUnifiedV7ChildHints(context)[0]?.baseTokens).toEqual([
      '0x671ECbCb89EE3F85E2199294E723D309d98C4444',
    ]);
    expect(buildUnifiedV7ChildHints({
      inputToken: context.outputToken,
      outputToken: context.inputToken,
    })[0]?.baseTokens).toEqual([
      '0x671ECbCb89EE3F85E2199294E723D309d98C4444',
    ]);
  });

  it('rediscovers a parent-child plan when cached refresh reports CHILD_PAIR_MISSING', () => {
    expect(shouldRediscoverUnifiedV7Route('parent-child', 'CHILD_PAIR_MISSING')).toBe(true);
  });

  it('does not reinterpret CHILD_PAIR_MISSING for unrelated trade modes', () => {
    expect(shouldRediscoverUnifiedV7Route('standard', 'CHILD_PAIR_MISSING')).toBe(false);
    expect(shouldRediscoverUnifiedV7Route('internal', 'CHILD_PAIR_MISSING')).toBe(false);
  });

  it('uses Unified V7 quote methods for BSC internal markets', () => {
    expect(resolveUnifiedV7QuoteFunctionName('internal', 'exactIn', false))
      .toBe('quoteInternalExactInputV7');
    expect(resolveUnifiedV7QuoteFunctionName('internal', 'exactIn', true))
      .toBe('quoteCachedInternalExactInputV7');
    expect(resolveUnifiedV7QuoteFunctionName('internal', 'exactOut', false))
      .toBe('quoteInternalExactOutputV7');
    expect(resolveUnifiedV7QuoteFunctionName('internal', 'exactOut', true))
      .toBe('quoteCachedExactOutputV7');
  });

  it('locks the current explicit-route internal Exact Output selector', () => {
    const item = getAbiItem({
      abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
      name: 'quoteInternalExactOutputV7',
    });
    if (!item || item.type !== 'function') throw new Error('Exact Output ABI item missing');
    expect(toFunctionSelector(item)).toBe('0x5eb4eebe');
  });

  it.each([
    ['fourmeme', 'FourMeme'],
    ['openfour', 'OpenFour'],
    ['flap', 'Flap'],
    ['cheese', 'Cheese'],
  ] as const)('projects the %s venue name into the route protocol badges', (kind, label) => {
    const tokenIn = '0x1111111111111111111111111111111111111111' as const;
    const tokenOut = '0x2222222222222222222222222222222222222222' as const;
    const route = {
      legs: [{
        protocolType: 7,
        venueKey: routeFiVenueKey('FOUR_MEME'),
        adapter: '0x3333333333333333333333333333333333333333' as const,
        tokenIn,
        tokenOut,
        pool: tokenOut,
        fee: 0,
        adapterData: '0x' as const,
        poolHops: 1,
      }],
      poolHopCount: 1,
      routeHash: `0x${'11'.repeat(32)}` as const,
    };
    const intent = { kind } as QuoteRequestContext['internalAggregatorIntent'];

    expect(buildUnifiedV7ProtocolLabels('internal', route, intent)).toEqual([label]);
  });

  it('keeps existing deterministic route rediscovery rules', () => {
    expect(shouldRediscoverUnifiedV7Route('standard', 'PLAN_STALE')).toBe(true);
    expect(shouldRediscoverUnifiedV7Route('parent-child', 'FIXED_LEG_FAILED')).toBe(true);
    expect(shouldRediscoverUnifiedV7Route('parent-child', 'RPC_TIMEOUT')).toBe(false);
  });

  it('keeps a reusable exact-input route when V7 best discovery returns less output', () => {
    const cached = exactInputPlan(5_464n);
    const discovered = exactInputPlan(320n);

    expect(selectPreferredUnifiedV7Plan('exactIn', cached, discovered)).toBe(cached);
    expect(selectPreferredUnifiedV7Plan('exactIn', cached, exactInputPlan(5_465n)))
      .not.toBe(cached);
  });

  it('keeps a reusable exact-output route unless discovery requires less input', () => {
    const cached = exactOutputPlan(1_000n);
    const discovered = exactOutputPlan(1_100n);

    expect(selectPreferredUnifiedV7Plan('exactOut', cached, discovered)).toBe(cached);
    expect(selectPreferredUnifiedV7Plan('exactOut', cached, exactOutputPlan(999n)))
      .not.toBe(cached);
  });

  it('builds a focused development diagnostic and rechecks the discarded route', async () => {
    const middleToken = '0x5555555555555555555555555555555555555555' as const;
    const firstLeg = {
      protocolType: 1,
      venueKey: `0x${'c'.repeat(64)}`,
      adapter: '0x3333333333333333333333333333333333333333',
      tokenIn: '0x1111111111111111111111111111111111111111',
      tokenOut: middleToken,
      pool: '0x4444444444444444444444444444444444444444',
      fee: 2500,
      adapterData: '0x',
      poolHops: 1,
    } as const;
    const secondLeg = {
      ...firstLeg,
      tokenIn: middleToken,
      tokenOut: '0x2222222222222222222222222222222222222222',
      pool: '0x6666666666666666666666666666666666666666',
    } as const;
    const selected = {
      ...exactInputPlan(5_464n),
      mainRoute: { routeHash: `0x${'a'.repeat(64)}`, legs: [firstLeg, secondLeg], poolHopCount: 2 },
    } as UnifiedExecutionPlan;
    const discarded = {
      ...exactInputPlan(320n),
      mainRoute: { routeHash: `0x${'b'.repeat(64)}`, legs: [firstLeg, secondLeg], poolHopCount: 2 },
    } as UnifiedExecutionPlan;

    const comparison: Parameters<typeof buildUnifiedV7DiscardedQuoteDiagnostic>[0] = {
      side: 'exactIn',
      selected: { source: 0, plan: selected },
      discarded: { source: 1, plan: discarded },
      inputToken: {
        address: '0x1111111111111111111111111111111111111111',
        symbol: 'BNB',
        decimals: 18,
      },
      outputToken: {
        address: '0x2222222222222222222222222222222222222222',
        symbol: 'USDT',
        decimals: 3,
      },
      tokenSymbols: { [middleToken.toLowerCase()]: 'WBNB' },
      request: {
        tokenIn: '0x1111111111111111111111111111111111111111',
        tokenOut: '0x2222222222222222222222222222222222222222',
        amountIn: 1_000_000_000_000_000_000n,
        slippageBps: 100,
      },
    };
    await recheckUnifiedV7DiscardedQuoteComparisons(
      [comparison],
      async () => ({ ...discarded, expectedUserAmountOut: 310n }),
    );
    const diagnostic = buildUnifiedV7DiscardedQuoteDiagnostic(comparison);

    expect(diagnostic).toContain('已丢弃非最优报价');
    expect(diagnostic).toContain('丢弃来源：最新合约方报价');
    expect(diagnostic).toContain('丢弃路径：BNB → WBNB → USDT');
    expect(diagnostic).toContain('池子 1（BNB → WBNB）：0x4444444444444444444444444444444444444444');
    expect(diagnostic).toContain('池子 2（WBNB → USDT）：0x6666666666666666666666666666666666666666');
    expect(diagnostic).toContain('报价数量：0.32 USDT');
    expect(diagnostic).toContain('实际报价数量（固定路径复查）：0.31 USDT');
    expect(diagnostic).not.toContain('采用报价');
    expect(diagnostic).not.toContain('routeHash');
    expect(diagnostic).not.toContain('protocolType');
    expect(diagnostic).not.toContain('raw=');
  });

  it('formats Exact Output request, payment, and difference with input/output token decimals', () => {
    const selected = exactOutputPlan(1_500_000_000_000_000_000n);
    const discarded = {
      ...exactOutputPlan(2_000_000_000_000_000_000n),
      executionPlan: { mainRoute: { routeHash: `0x${'b'.repeat(64)}` } },
    } as UnifiedExactOutputPlan;

    const diagnostic = buildUnifiedV7DiscardedQuoteDiagnostic({
      side: 'exactOut',
      selected: { source: 1, plan: selected },
      discarded: {
        source: 0,
        plan: discarded,
        recheck: { status: 'success', plan: exactOutputPlan(1_900_000_000_000_000_000n) },
      },
      inputToken: {
        address: '0x1111111111111111111111111111111111111111',
        symbol: 'BNB',
        decimals: 18,
      },
      outputToken: {
        address: '0x2222222222222222222222222222222222222222',
        symbol: 'USDT',
        decimals: 6,
      },
      tokenSymbols: {},
      request: {
        tokenIn: '0x1111111111111111111111111111111111111111',
        tokenOut: '0x2222222222222222222222222222222222222222',
        amountOut: 1_000_000n,
        slippageBps: 100,
      },
    });

    expect(diagnostic).toContain('丢弃来源：缓存路径报价');
    expect(diagnostic).toContain('报价数量：2 BNB');
    expect(diagnostic).toContain('实际报价数量（固定路径复查）：1.9 BNB');
  });

  it('does not report a discarded quote when both candidates use the same route', () => {
    expect(buildUnifiedV7DiscardedQuoteDiagnostic({
      side: 'exactIn',
      selected: { source: 0, plan: exactInputPlan(5_464n) },
      discarded: { source: 1, plan: exactInputPlan(320n) },
      inputToken: {
        address: '0x1111111111111111111111111111111111111111',
        symbol: 'BNB',
        decimals: 18,
      },
      outputToken: {
        address: '0x2222222222222222222222222222222222222222',
        symbol: 'USDT',
        decimals: 3,
      },
      tokenSymbols: {},
      request: {
        tokenIn: '0x1111111111111111111111111111111111111111',
        tokenOut: '0x2222222222222222222222222222222222222222',
        amountIn: 1_000n,
        slippageBps: 100,
      },
    })).toBeUndefined();
  });

  it('retains the latest development diagnostic across quote refreshes for the same route identity', () => {
    expect(retainUnifiedV7DevelopmentDiagnostic('route-a', 'discarded route details'))
      .toBe('discarded route details');
    expect(retainUnifiedV7DevelopmentDiagnostic('route-a'))
      .toBe('discarded route details');
    expect(retainUnifiedV7DevelopmentDiagnostic('route-a', 'new details'))
      .toBe('new details');
  });

  it('clears the retained development diagnostic when the route identity changes', () => {
    retainUnifiedV7DevelopmentDiagnostic('route-a', 'discarded route details');
    expect(retainUnifiedV7DevelopmentDiagnostic('route-b')).toBeUndefined();
  });

  it('keeps a dismissed diagnostic hidden until a different diagnostic is produced', () => {
    retainUnifiedV7DevelopmentDiagnostic('route-a', 'discarded route details');
    dismissUnifiedV7DevelopmentDiagnostic('discarded route details');

    expect(retainUnifiedV7DevelopmentDiagnostic('route-a')).toBeUndefined();
    expect(retainUnifiedV7DevelopmentDiagnostic('route-a', 'discarded route details')).toBeUndefined();
    expect(retainUnifiedV7DevelopmentDiagnostic('route-a', 'different route details'))
      .toBe('different route details');
  });
});
