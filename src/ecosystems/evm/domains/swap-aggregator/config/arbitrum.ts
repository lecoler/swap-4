import type { Address } from 'viem';
import { ARBITRUM_WETH_ADDRESS, ZERO_ADDRESS } from '../../../config/chain-addresses';
import { ARBITRUM_TOKEN_PROFILE } from '../../../config/profiles/arbitrum/tokens';
import type { V4TemplatesForPair } from '../candidate-discovery';

const V2 = '0xf1d7cc64fb4452f05c498126312ebe29f30fbcf9';
const V3 = '0x1f98431c8ad98523631ae4a59f267346ea31f984';
const templates = [[100, 1], [500, 10], [3000, 60], [10000, 200]]
  .map(([fee, tickSpacing]) => ({ fee, tickSpacing, hooks: ZERO_ADDRESS as Address }));
const common = ARBITRUM_TOKEN_PROFILE.commonTokens.map((t) => t.address);
export const ARBITRUM_AGGREGATOR_PROFILE = {
  chainId: 42161, wrappedNative: ARBITRUM_WETH_ADDRESS, intermediates: common,
  maxHops: 4, modes: ['exactInput', 'exactOutput'], dynamicTaxRevision: 3,
} as const;
export const ARBITRUM_AGGREGATOR_SOURCES = {
  v2Sources: [{ factory: V2 }],
  v3Sources: [{ factory: V3, feeTiers: [100, 500, 3000, 10000] }],
  v4Sources: [{ manager: '0x360e68faccca8ca495c1b759fd9eee466db9fb32',
    stateView: '0x76fd297e2d437cd7f76d50f01afe6160f86e9990', templates }],
} as const;
export const ARBITRUM_POOL_INIT_CODE_HASHES = {
  [V2]: '0x96e8ac4277198ff8b6f785478aa9a39f403cb768dd02cbee326c3e7da348845f',
  [V3]: '0xe34f199b19b2b4f47f68442619d555527d244f78a3297ea89325f843f87b8b54',
} as const;
export const arbitrumV4TemplatesForPair: V4TemplatesForPair = (source, a, b) =>
  common.some((t) => t.toLowerCase() === a.toLowerCase() || t.toLowerCase() === b.toLowerCase()) ? source.templates : [];
export const ARBITRUM_V2_FEE_PIPS = { [V2]: 3000 };
export const ARBITRUM_V4_POSITION_MANAGERS = {
  '0x360e68faccca8ca495c1b759fd9eee466db9fb32': '0xd88f38f930b7952f2db2432cb002e7abbf3dd869',
} as const;
