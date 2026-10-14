import type { Address } from 'viem';
import { ETHEREUM_WETH_ADDRESS, ZERO_ADDRESS } from '../../../config/chain-addresses';
import { ETHEREUM_TOKEN_PROFILE } from '../../../config/profiles/ethereum/tokens';
import { ETHEREUM_UNISWAP_V2_FACTORY_ADDRESS as V2, ETHEREUM_UNISWAP_V3_FACTORY_ADDRESS as V3 } from '../../../config/profiles/ethereum/addresses';
import type { V4TemplatesForPair } from '../candidate-discovery';

const templates = [[100, 1], [500, 10], [3000, 60], [10000, 200]]
  .map(([fee, tickSpacing]) => ({ fee, tickSpacing, hooks: ZERO_ADDRESS as Address }));
const common = ETHEREUM_TOKEN_PROFILE.commonTokens.map((t) => t.address);
export const ETHEREUM_AGGREGATOR_PROFILE = {
  chainId: 1, wrappedNative: ETHEREUM_WETH_ADDRESS, intermediates: common,
  maxHops: 4, modes: ['exactInput', 'exactOutput'], dynamicTaxRevision: 3,
} as const;
export const ETHEREUM_AGGREGATOR_SOURCES = {
  v2Sources: [{ factory: V2 }],
  v3Sources: [{ factory: V3, feeTiers: [100, 500, 3000, 10000] }],
  v4Sources: [{ manager: '0x000000000004444c5dc75cb358380d2e3de08a90',
    stateView: '0x7ffe42c4a5deea5b0fec41c94c136cf115597227', templates }],
} as const;
export const ETHEREUM_POOL_INIT_CODE_HASHES = {
  [V2.toLowerCase()]: '0x96e8ac4277198ff8b6f785478aa9a39f403cb768dd02cbee326c3e7da348845f',
  [V3.toLowerCase()]: '0xe34f199b19b2b4f47f68442619d555527d244f78a3297ea89325f843f87b8b54',
} as const;
export const ethereumV4TemplatesForPair: V4TemplatesForPair = (source, a, b) =>
  common.some((t) => t.toLowerCase() === a.toLowerCase() || t.toLowerCase() === b.toLowerCase()) ? source.templates : [];
export const ETHEREUM_V2_FEE_PIPS = { [V2.toLowerCase()]: 3000 };
export const ETHEREUM_V4_POSITION_MANAGERS = {
  '0x000000000004444c5dc75cb358380d2e3de08a90': '0xbd216513d74c8cf14cf4747e6aaa6420ff64ee9e',
} as const;
