import { describe, expect, it } from 'vitest';
import { BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/internal-market-aggregator';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import {
  canFallbackBscInternalAggregatorToOfficial,
  friendlyBscInternalAggregatorError,
  isBscInternalAggregatorRequestSupersededError,
} from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-errors';
import { buildBscInternalAggregatorIntent } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-intent';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const main = '0x1111111111111111111111111111111111111111' as const;
const raised = '0x2222222222222222222222222222222222222222' as const;
const usdt = '0x55d398326f99059ff775485246999027b3197955' as const;

function token(address: `0x${string}`, symbol: string): Token {
  return { chainId: 56, address, symbol, name: symbol, decimals: 18 };
}

function context(selectedInputToken: Token, actualRaisedTokenAddress: `0x${string}`): QuoteRequestContext {
  const match = { kind: 'fourmeme' as const, mainTokenAddress: main, raisedTokenAddress: actualRaisedTokenAddress, isSell: false };
  return {
    chainId: 56,
    inputToken: selectedInputToken,
    outputToken: token(main, 'MAIN'),
    payAmount: '1',
    receiveAmount: '',
    quoteSide: 'exactIn',
    slippageBps: 100,
    feeMode: 'FROM_INPUT',
    internalAggregatorIntent: buildBscInternalAggregatorIntent({
      profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
      match,
      inputToken: selectedInputToken,
      outputToken: token(main, 'MAIN'),
      actualRaisedTokenAddress,
      capabilityRevision: 'revision',
      quoteSide: 'exactIn',
    }),
  };
}

describe('BSC 内盘聚合官方回退边界', () => {
  it('实际募集币直连遇到无路线时允许保持原币对回退', () => {
    expect(canFallbackBscInternalAggregatorToOfficial({
      error: new Error('BSC_INTERNAL_AGGREGATOR_NO_ROUTE'),
      context: context(token(raised, 'RAISED'), raised),
    })).toBe(true);
  });

  it('官方 Native 直连遇到临时 RPC 错误时允许回退', () => {
    expect(canFallbackBscInternalAggregatorToOfficial({
      error: new Error('RPC temporarily unavailable'),
      context: context(token(ZERO_ADDRESS, 'BNB'), ZERO_ADDRESS),
    })).toBe(true);
  });

  it('其他 common token 无路线时不回退，避免静默换币或进入 RouteFi', () => {
    expect(canFallbackBscInternalAggregatorToOfficial({
      error: new Error('BSC_INTERNAL_AGGREGATOR_NO_SETTLEMENT_ROUTE'),
      context: context(token(usdt, 'USDT'), raised),
    })).toBe(false);
  });

  it('卖出到 common token 无路线时不回退，卖出到实际募集币时允许官方直连回退', () => {
    const buildSellContext = (outputToken: Token): QuoteRequestContext => {
      const match = {
        kind: 'fourmeme' as const,
        mainTokenAddress: main,
        raisedTokenAddress: raised,
        isSell: true,
      };
      return {
        chainId: 56,
        inputToken: token(main, 'MAIN'),
        outputToken,
        payAmount: '1',
        receiveAmount: '',
        quoteSide: 'exactIn',
        slippageBps: 100,
        feeMode: 'FROM_INPUT',
        internalAggregatorIntent: buildBscInternalAggregatorIntent({
          profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE,
          match,
          inputToken: token(main, 'MAIN'),
          outputToken,
          actualRaisedTokenAddress: raised,
          capabilityRevision: 'revision',
          quoteSide: 'exactIn',
        }),
      };
    };
    const error = new Error('BSC_INTERNAL_AGGREGATOR_NO_SETTLEMENT_ROUTE');

    expect(canFallbackBscInternalAggregatorToOfficial({
      error,
      context: buildSellContext(token(usdt, 'USDT')),
    })).toBe(false);
    expect(canFallbackBscInternalAggregatorToOfficial({
      error,
      context: buildSellContext(token(raised, 'RAISED')),
    })).toBe(true);
  });

  it('身份/Route 构造错误和确定性 revert 均不得静默回退', () => {
    const directContext = context(token(raised, 'RAISED'), raised);
    expect(canFallbackBscInternalAggregatorToOfficial({
      error: new Error('BSC_INTERNAL_AGGREGATOR_ROUTE_BOUNDARY_INVALID'),
      context: directContext,
    })).toBe(false);
    expect(canFallbackBscInternalAggregatorToOfficial({
      error: new Error('execution reverted: INVALID_ADAPTER'),
      context: directContext,
    })).toBe(false);
  });

  it('通用询价失败提示用户切换其他币对重试', () => {
    expect(friendlyBscInternalAggregatorError(new Error('UNKNOWN_QUOTE_FAILURE')))
      .toBe('内盘聚合询价暂不可用，请切换其他币对进行重试。');
  });

  it('金额调度 supersede 只作为控制流，不得映射为询价失败', () => {
    expect(isBscInternalAggregatorRequestSupersededError(
      new Error('BSC_INTERNAL_AGGREGATOR_REQUEST_SUPERSEDED'),
    )).toBe(true);
    expect(isBscInternalAggregatorRequestSupersededError(
      new Error('BSC_INTERNAL_AGGREGATOR_NO_ROUTE'),
    )).toBe(false);
  });
});
