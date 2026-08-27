import { getAbiItem, toFunctionSelector } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  buildUnifiedV7BestDiscoveryAmountKey,
  buildUnifiedV7ProtocolLabels,
  buildUnifiedV7ChildHints,
  resolveUnifiedV7QuoteFunctionName,
  shouldRunUnifiedV7BestDiscovery,
  shouldRediscoverUnifiedV7Route,
} from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/quote-source';
import { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { routeFiVenueKey } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';

describe('Unified V7 route refresh fallback', () => {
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

  it('passes the published SENTIS/FSD child relationship without rewriting its mother token', () => {
    expect(buildUnifiedV7ChildHints({
      inputToken: {
        chainId: 56,
        address: '0x8Fd0d741e09a98e82256C63F25f90301eA71A83e',
        symbol: 'SENTIS',
        name: 'Sentism AI Token',
        decimals: 18,
      },
      outputToken: {
        chainId: 56,
        address: '0x2EcaF6fB6a2C1d34602261109F48b38091Bf3E59',
        symbol: 'FSD',
        name: 'First Shot DAO',
        decimals: 18,
        v2Routing: {
          routerAddress: '0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4',
          additionalBaseAddresses: ['0x8Fd0d741e09a98e82256C63F25f90301eA71A83e'],
          tokenListVersion: '20260827T001324Z',
        },
      },
    })).toEqual([{
      childToken: '0x2EcaF6fB6a2C1d34602261109F48b38091Bf3E59',
      router: '0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4',
      baseTokens: ['0x8Fd0d741e09a98e82256C63F25f90301eA71A83e'],
    }]);
  });

  it('starts full discovery immediately when the user amount changes', () => {
    const amountKey = buildUnifiedV7BestDiscoveryAmountKey({
      tokenIn: '0x1111111111111111111111111111111111111111',
      tokenOut: '0x2222222222222222222222222222222222222222',
      amountIn: 2n,
      slippageBps: 100,
    });
    expect(amountKey).toBe('exactIn:2');
    expect(shouldRunUnifiedV7BestDiscovery({
      lastBestDiscoveryAmountKey: 'exactIn:1',
      lastBestDiscoveryAttemptedAt: 9_999,
      lastPriceBestDiscoveredAt: 9_999,
    }, amountKey, 10_000)).toBe(true);
  });

  it('uses cached-route refresh for the same amount until the discovery interval elapses', () => {
    const cached = {
      lastBestDiscoveryAmountKey: 'exactOut:3',
      lastBestDiscoveryAttemptedAt: 10_000,
      lastPriceBestDiscoveredAt: 10_000,
    };
    expect(shouldRunUnifiedV7BestDiscovery(cached, 'exactOut:3', 39_999)).toBe(false);
    expect(shouldRunUnifiedV7BestDiscovery(cached, 'exactOut:3', 40_000)).toBe(true);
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
    expect(shouldRediscoverUnifiedV7Route('standard', 'SMALL_POOL')).toBe(true);
  });
});
