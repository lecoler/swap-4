import { describe, expect, it } from 'vitest';
import { getAddress, keccak256 } from 'viem';
import { BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/internal-market-aggregator';
import { BSC_WBNB_ADDRESS } from '../../src/ecosystems/evm/config/chain-addresses';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { getFourMemeContracts } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-contracts';
import {
  buildBscInternalAggregatorIntent,
  buildBscInternalAggregatorIntentKey,
} from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-intent';

const main = '0x1111111111111111111111111111111111111111' as const;
const raised = '0x2222222222222222222222222222222222222222' as const;

function token(address: `0x${string}`, symbol: string): Token {
  return { chainId: 56, address, symbol, name: symbol, decimals: 18 };
}

describe('BSC 内盘聚合 intent 与 Route', () => {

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
