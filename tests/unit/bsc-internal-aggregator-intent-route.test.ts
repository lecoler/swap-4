import { describe, expect, it } from 'vitest';
import { getAddress, keccak256 } from 'viem';
import { BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/internal-market-aggregator';
import { BSC_TOKEN_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/tokens';
import { BSC_WBNB_ADDRESS } from '../../src/ecosystems/evm/config/chain-addresses';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { getFourMemeContracts } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-contracts';
import {
  buildBscInternalAggregatorIntent,
  buildBscInternalAggregatorIntentKey,
} from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-intent';
import {
  appendBscInternalMarketLeg,
  buildBscInternalAggregatorProtocolLabels,
  validateBscInternalAggregatorRoute,
} from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-route';
import { routeFiVenueKey } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';

const main = '0x1111111111111111111111111111111111111111' as const;
const raised = '0x2222222222222222222222222222222222222222' as const;
const adapter = BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.internalMarketAdapter;

function token(address: `0x${string}`, symbol: string): Token {
  return { chainId: 56, address, symbol, name: symbol, decimals: 18 };
}

describe('BSC 内盘聚合 intent 与 Route', () => {
  const platforms = ['fourmeme', 'openfour', 'flap', 'cheese'] as const;

  it('分别保留 Native QuoteParams 零地址与 Route WBNB 边界', () => {
    const intent = buildBscInternalAggregatorIntent({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match: { kind: 'cheese', mainTokenAddress: main, raisedTokenAddress: ZERO_ADDRESS, isSell: false },
      inputToken: token(ZERO_ADDRESS, 'BNB'),
      outputToken: token(main, 'MAIN'),
      actualRaisedTokenAddress: ZERO_ADDRESS,
      capabilityRevision: 'cheese:revision',
      quoteSide: 'exactIn',
    });

    expect(intent).toMatchObject({
      nativeIn: true,
      quoteParamTokenInAddress: ZERO_ADDRESS,
      routeInputTokenAddress: BSC_WBNB_ADDRESS,
      settlementRouteTokenAddress: BSC_WBNB_ADDRESS,
    });
    expect(buildBscInternalAggregatorIntentKey(intent)).toContain('bsc-internal-aggregator-v1');
  });

  it('FourMeme V2 卖出绑定官方 TokenManager，其余聚合输入继续绑定 Executor', () => {
    const tokenManager = getAddress(getFourMemeContracts(56)!.contract);
    const sellIntent = buildBscInternalAggregatorIntent({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match: { kind: 'fourmeme', mainTokenAddress: main, raisedTokenAddress: raised, isSell: true },
      inputToken: token(main, 'MAIN'),
      outputToken: token(raised, 'RAISED'),
      actualRaisedTokenAddress: raised,
      capabilityRevision: 'fourmeme:sell:revision',
      quoteSide: 'exactIn',
    })!;
    const buyIntent = buildBscInternalAggregatorIntent({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match: { kind: 'fourmeme', mainTokenAddress: main, raisedTokenAddress: raised, isSell: false },
      inputToken: token(raised, 'RAISED'),
      outputToken: token(main, 'MAIN'),
      actualRaisedTokenAddress: raised,
      capabilityRevision: 'fourmeme:buy:revision',
      quoteSide: 'exactIn',
    })!;

    expect(sellIntent.approvalSpenderAddress).toBe(tokenManager);
    expect(buyIntent.approvalSpenderAddress).toBe(
      BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.swapExecutor,
    );
    expect(buildBscInternalAggregatorIntentKey(sellIntent)).toContain(tokenManager.toLowerCase());
    expect(buildBscInternalAggregatorIntentKey(sellIntent)).not.toBe(
      buildBscInternalAggregatorIntentKey({
        ...sellIntent,
        approvalSpenderAddress: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.contracts.swapExecutor,
      }),
    );
  });

  it('OpenFour 开启 proof 要求时 fail closed，关闭时编码 options/proof', () => {
    const base = {
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match: { kind: 'openfour' as const, mainTokenAddress: main, raisedTokenAddress: raised, isSell: false },
      inputToken: token(raised, 'RAISED'),
      outputToken: token(main, 'MAIN'),
      actualRaisedTokenAddress: raised,
      capabilityRevision: 'openfour:revision',
      quoteSide: 'exactIn' as const,
    };
    expect(() => buildBscInternalAggregatorIntent({
      ...base,
      openFourAntiSniperEnabled: true,
    })).toThrow('BSC_INTERNAL_AGGREGATOR_OPENFOUR_PROOF_REQUIRED');
    const intent = buildBscInternalAggregatorIntent({
      ...base,
      openFourAntiSniperEnabled: false,
    });
    expect(intent?.adapterData).not.toBe('0x');
    expect(intent?.adapterDataHash).toBe(keccak256(intent!.adapterData));
  });

  it('直接募集币 Route 只包含一个末尾内盘 leg', () => {
    const intent = buildBscInternalAggregatorIntent({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match: { kind: 'fourmeme', mainTokenAddress: main, raisedTokenAddress: raised, isSell: false },
      inputToken: token(raised, 'RAISED'),
      outputToken: token(main, 'MAIN'),
      actualRaisedTokenAddress: raised,
      capabilityRevision: 'fourmeme:revision',
      quoteSide: 'exactIn',
    })!;
    const unhashed = appendBscInternalMarketLeg({ intent });
    const route = { ...unhashed, routeHash: `0x${'12'.repeat(32)}` as const };

    expect(route.legs).toHaveLength(1);
    expect(route.legs[0]).toMatchObject({
      protocolType: 7,
      adapter,
      tokenIn: raised,
      tokenOut: main,
      pool: main,
      poolHops: 1,
    });
    expect(validateBscInternalAggregatorRoute(route, intent)).toBe(route);
  });

  it('common-token Route 校验普通段并只在末尾追加一个内盘 leg', () => {
    const usdt = '0x55d398326f99059ff775485246999027b3197955' as const;
    const intent = buildBscInternalAggregatorIntent({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match: { kind: 'flap', mainTokenAddress: main, raisedTokenAddress: raised, isSell: false },
      inputToken: token(usdt, 'USDT'),
      outputToken: token(main, 'MAIN'),
      actualRaisedTokenAddress: raised,
      capabilityRevision: 'flap:revision',
      quoteSide: 'exactIn',
    })!;
    const route = appendBscInternalMarketLeg({
      intent,
      ordinaryLegs: [{
        protocolType: 1,
        venueKey: routeFiVenueKey('PANCAKE_V3'),
        adapter: '0x3333333333333333333333333333333333333333',
        tokenIn: usdt,
        tokenOut: raised,
        pool: '0x4444444444444444444444444444444444444444',
        fee: 2_500,
        adapterData: '0x',
        poolHops: 1,
      }],
    });

    expect(route.legs.map((leg) => leg.protocolType)).toEqual([1, 7]);
    expect(buildBscInternalAggregatorProtocolLabels(route, intent)).toEqual([
      'Pancake V3',
      'Flap',
    ]);
    expect(route.poolHopCount).toBe(2);
    expect(() => appendBscInternalMarketLeg({
      intent,
      ordinaryLegs: [{ ...route.legs[0]!, tokenOut: main }],
    })).toThrow();
  });

  it('允许包含四跳及以上的聚合 Route，不设置三跳前端上限', () => {
    const input = '0x55d398326f99059ff775485246999027b3197955' as const;
    const middleA = '0x3333333333333333333333333333333333333333' as const;
    const middleB = '0x4444444444444444444444444444444444444444' as const;
    const intent = buildBscInternalAggregatorIntent({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match: { kind: 'fourmeme', mainTokenAddress: main, raisedTokenAddress: raised, isSell: false },
      inputToken: token(input, 'USDT'),
      outputToken: token(main, 'MAIN'),
      actualRaisedTokenAddress: raised,
      capabilityRevision: 'four-hop:revision',
      quoteSide: 'exactIn',
    })!;
    const ordinaryLegs = [
      { tokenIn: input, tokenOut: middleA },
      { tokenIn: middleA, tokenOut: middleB },
      { tokenIn: middleB, tokenOut: raised },
    ].map((boundary, index) => ({
      protocolType: index + 1,
      venueKey: `0x${String(index + 1).padStart(2, '0').repeat(32)}` as `0x${string}`,
      adapter: '0x5555555555555555555555555555555555555555' as const,
      ...boundary,
      pool: `0x${String(index + 6).repeat(40)}` as `0x${string}`,
      fee: 2_500,
      adapterData: '0x' as const,
      poolHops: 1,
    }));
    const unhashed = appendBscInternalMarketLeg({ intent, ordinaryLegs });
    const route = { ...unhashed, routeHash: `0x${'78'.repeat(32)}` as const };

    expect(route.legs).toHaveLength(4);
    expect(route.poolHopCount).toBe(4);
    expect(validateBscInternalAggregatorRoute(route, intent)).toBe(route);
  });

  it.each(platforms)('%s 覆盖全部 common token 与实际募集币的 Exact Input Route invariant', (kind) => {
    const inputs = [
      ...BSC_TOKEN_PROFILE.commonTokens,
      token(raised, 'ACTUAL_RAISED'),
    ];
    expect(BSC_TOKEN_PROFILE.commonTokens.map((item) => item.symbol)).toEqual([
      'BNB',
      'WBNB',
      'ETH',
      'USDT',
      'USDC',
      'USD1',
      'FIST',
    ]);

    for (const selectedInputToken of inputs) {
      const intent = buildBscInternalAggregatorIntent({
        profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
        match: { kind, mainTokenAddress: main, raisedTokenAddress: raised, isSell: false },
        inputToken: selectedInputToken,
        outputToken: token(main, 'MAIN'),
        actualRaisedTokenAddress: raised,
        capabilityRevision: `${kind}:revision`,
        quoteSide: 'exactIn',
        openFourAntiSniperEnabled: kind === 'openfour' ? false : undefined,
      });
      expect(intent, `${kind}:${selectedInputToken.symbol}`).toBeDefined();
      const direct = intent!.routeInputTokenAddress.toLowerCase()
        === intent!.settlementRouteTokenAddress.toLowerCase();
      const ordinaryLegs = direct ? undefined : [{
        protocolType: 2,
        venueKey: `0x${'34'.repeat(32)}` as const,
        adapter: '0x3333333333333333333333333333333333333333' as const,
        tokenIn: intent!.routeInputTokenAddress,
        tokenOut: intent!.settlementRouteTokenAddress,
        pool: '0x4444444444444444444444444444444444444444' as const,
        fee: 2_500,
        adapterData: '0x' as const,
        poolHops: 1,
      }];
      const unhashed = appendBscInternalMarketLeg({ intent: intent!, ordinaryLegs });
      const route = { ...unhashed, routeHash: `0x${'56'.repeat(32)}` as const };
      const finalLeg = route.legs[route.legs.length - 1]!;

      expect(validateBscInternalAggregatorRoute(route, intent!)).toBe(route);
      expect(route.legs).toHaveLength(direct ? 1 : 2);
      expect(finalLeg).toMatchObject({
        protocolType: 7,
        venueKey: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE.venues[kind].venueKey,
        adapter,
        tokenIn: raised,
        tokenOut: main,
        pool: main,
        fee: 0,
        poolHops: 1,
      });
      expect(finalLeg.adapterData === '0x').toBe(kind !== 'openfour');
    }
  });

  it.each(platforms)('%s 拒绝 venueKey 被篡改的内盘末段', (kind) => {
    const intent = buildBscInternalAggregatorIntent({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match: { kind, mainTokenAddress: main, raisedTokenAddress: raised, isSell: false },
      inputToken: token(raised, 'RAISED'),
      outputToken: token(main, 'MAIN'),
      actualRaisedTokenAddress: raised,
      capabilityRevision: `${kind}:revision`,
      quoteSide: 'exactIn',
      openFourAntiSniperEnabled: kind === 'openfour' ? false : undefined,
    })!;
    const route = appendBscInternalMarketLeg({ intent });
    const invalid = {
      ...route,
      legs: [{ ...route.legs[0]!, venueKey: `0x${'ff'.repeat(32)}` as const }],
      routeHash: `0x${'12'.repeat(32)}` as const,
    };
    expect(() => validateBscInternalAggregatorRoute(invalid, intent)).toThrow();
  });

  it.each(platforms)('%s 卖出 common token 时将内盘 leg 放在路线首段', (kind) => {
    const usdt = '0x55d398326f99059ff775485246999027b3197955' as const;
    const intent = buildBscInternalAggregatorIntent({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match: { kind, mainTokenAddress: main, raisedTokenAddress: raised, isSell: true },
      inputToken: token(main, 'MAIN'),
      outputToken: token(usdt, 'USDT'),
      actualRaisedTokenAddress: raised,
      capabilityRevision: `${kind}:revision`,
      quoteSide: 'exactIn',
      openFourAntiSniperEnabled: kind === 'openfour' ? false : undefined,
    })!;
    const route = appendBscInternalMarketLeg({
      intent,
      ordinaryLegs: [{
        protocolType: 1,
        venueKey: routeFiVenueKey('PANCAKE_V3'),
        adapter: '0x3333333333333333333333333333333333333333',
        tokenIn: raised,
        tokenOut: usdt,
        pool: '0x4444444444444444444444444444444444444444',
        fee: 2_500,
        adapterData: '0x',
        poolHops: 1,
      }],
    });

    expect(intent.direction).toBe('sell');
    expect(route.legs.map((leg) => leg.protocolType)).toEqual([7, 1]);
    expect(route.legs[0]).toMatchObject({ tokenIn: main, tokenOut: raised });
    expect(route.legs[1]).toMatchObject({ tokenIn: raised, tokenOut: usdt });
    expect(buildBscInternalAggregatorProtocolLabels(route, intent)).toEqual([
      kind === 'fourmeme'
        ? 'FourMeme'
        : kind === 'openfour'
          ? 'OpenFour'
          : kind === 'flap'
            ? 'Flap'
            : 'Cheese',
      'Pancake V3',
    ]);
    expect(validateBscInternalAggregatorRoute(route, intent)).toBe(route);
  });

  it('默认保持 Exact Input 边界，只有 Unified runtime 显式授权时创建 Exact Output intent', () => {
    const base = {
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      actualRaisedTokenAddress: raised,
      capabilityRevision: 'revision',
    };
    const sellIntent = buildBscInternalAggregatorIntent({
      ...base,
      match: { kind: 'fourmeme', mainTokenAddress: main, raisedTokenAddress: raised, isSell: true },
      inputToken: token(main, 'MAIN'),
      outputToken: token(raised, 'RAISED'),
      quoteSide: 'exactIn',
    });
    expect(sellIntent).toMatchObject({ direction: 'sell', quoteSide: 'exactIn' });
    expect(buildBscInternalAggregatorIntent({
      ...base,
      match: { kind: 'fourmeme', mainTokenAddress: main, raisedTokenAddress: raised, isSell: false },
      inputToken: token(raised, 'RAISED'),
      outputToken: token(main, 'MAIN'),
      quoteSide: 'exactOut',
    })).toBeUndefined();
    expect(buildBscInternalAggregatorIntent({
      ...base,
      match: { kind: 'fourmeme', mainTokenAddress: main, raisedTokenAddress: raised, isSell: false },
      inputToken: token(raised, 'RAISED'),
      outputToken: token(main, 'MAIN'),
      quoteSide: 'exactOut',
      allowExactOutput: true,
    })).toMatchObject({ direction: 'buy', quoteSide: 'exactOut' });
  });
});
