import type { Address } from 'viem';
import { BASE_WETH_ADDRESS, ZERO_ADDRESS } from '../../../config/chain-addresses';
import { BASE_TOKEN_PROFILE } from '../../../config/profiles/base/tokens';
import type { V4TemplatesForPair } from '../candidate-discovery';

const V2 = '0x8909dc15e40173ff4699343b6eb8132c65e18ec6';
const V3 = '0x33128a8fc17869897dce68ed026d694621f6fdfd';
const templates = [[100, 1], [500, 10], [3000, 60], [10000, 200]]
  .map(([fee, tickSpacing]) => ({ fee, tickSpacing, hooks: ZERO_ADDRESS as Address }));
const common = BASE_TOKEN_PROFILE.commonTokens.map((t) => t.address);
export const BASE_AGGREGATOR_PROFILE = {
  chainId: 8453, wrappedNative: BASE_WETH_ADDRESS, intermediates: common,
  maxHops: 4, modes: ['exactInput', 'exactOutput'], dynamicTaxRevision: 3,
} as const;
export const BASE_AGGREGATOR_SOURCES = {
  v2Sources: [{ factory: V2 }],
  v3Sources: [{ factory: V3, feeTiers: [100, 200, 300, 400, 500, 3000, 10000] }],
  v4Sources: [{ manager: '0x498581ff718922c3f8e6a244956af099b2652b2b',
    stateView: '0xa3c0c9b65bad0b08107aa264b0f3db444b867a71', templates }],
} as const;
export const BASE_POOL_INIT_CODE_HASHES = {
  [V2]: '0x96e8ac4277198ff8b6f785478aa9a39f403cb768dd02cbee326c3e7da348845f',
  [V3]: '0xe34f199b19b2b4f47f68442619d555527d244f78a3297ea89325f843f87b8b54',
} as const;
export const baseV4TemplatesForPair: V4TemplatesForPair = (source, a, b) =>
  common.some((t) => t.toLowerCase() === a.toLowerCase() || t.toLowerCase() === b.toLowerCase()) ? source.templates : [];
export const BASE_V2_FEE_PIPS = { [V2]: 3000 };
export const BASE_V4_POSITION_MANAGERS = {
  '0x498581ff718922c3f8e6a244956af099b2652b2b': '0x7c5f5a4bbd8fd63184577525326123b519429bdc',
} as const;
