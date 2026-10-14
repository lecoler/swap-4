import type { Address } from 'viem';
import { X_LAYER_WOKB_ADDRESS, ZERO_ADDRESS } from '../../../config/chain-addresses';
import { X_LAYER_TOKEN_PROFILE } from '../../../config/profiles/xlayer/tokens';
import type { V4TemplatesForPair } from '../candidate-discovery';

const V2 = '0xdf38f24fe153761634be942f9d859f3dba857e95';
const V3 = '0x4b2ab38dbf28d31d467aa8993f6c2585981d6804';
const POTATO = '0x630db8e822805c82ca40a54dae02dd5ac31f7fcf';
const DYOR = '0x2ccadb1e437aa9cdc741574bda154686b1f04c09';
const ALGEBRA = '0xd2480162aa7f02ead7bf4c127465446150d58452';
const templates = [[100, 1], [500, 10], [3000, 60], [10000, 200]]
  .map(([fee, tickSpacing]) => ({ fee, tickSpacing, hooks: ZERO_ADDRESS as Address }));
const common = X_LAYER_TOKEN_PROFILE.commonTokens.map((t) => t.address);
export const XLAYER_AGGREGATOR_PROFILE = {
  chainId: 196, wrappedNative: X_LAYER_WOKB_ADDRESS, intermediates: common,
  maxHops: 4, modes: ['exactInput', 'exactOutput'], dynamicTaxRevision: 3,
} as const;
export const XLAYER_AGGREGATOR_SOURCES = {
  v2Sources: [{ factory: V2 }, { factory: POTATO }, { factory: DYOR }],
  v3Sources: [{ factory: V3, feeTiers: [100, 500, 3000, 10000] },
    { factory: ALGEBRA, feeTiers: [0], poolType: 'algebra-v1', poolDeployer: '0x56c2162254b0e4417288786ee402c2b41d4e181e' }],
  v4Sources: [{ manager: '0x360e68faccca8ca495c1b759fd9eee466db9fb32',
    stateView: '0x76fd297e2d437cd7f76d50f01afe6160f86e9990', templates }],
} as const;
export const XLAYER_POOL_INIT_CODE_HASHES = {
  [V2]: '0x96e8ac4277198ff8b6f785478aa9a39f403cb768dd02cbee326c3e7da348845f',
  [V3]: '0xe34f199b19b2b4f47f68442619d555527d244f78a3297ea89325f843f87b8b54',
  [POTATO]: '0xdd99ecd699c0a23dd1d40ed63bf3a4619e9b7489433fe4b25bc2e28f4cd7a45a',
  [DYOR]: '0xda2f1a903916d7de88d9357d27d763f123502a5d48e3b229d5fa049b3ffdeeb5',
  [ALGEBRA]: '0xbce37a54eab2fcd71913a0d40723e04238970e7fc1159bfd58ad5b79531697e7',
} as const;
export const xlayerV4TemplatesForPair: V4TemplatesForPair = (source, a, b) =>
  common.some((t) => t.toLowerCase() === a.toLowerCase() || t.toLowerCase() === b.toLowerCase()) ? source.templates : [];
export const XLAYER_V2_FEE_PIPS = { [V2]: 3000, [POTATO]: 2500, [DYOR]: 3000 };
export const XLAYER_V4_POSITION_MANAGERS = {
  '0x360e68faccca8ca495c1b759fd9eee466db9fb32': '0xcf1eafc6928dc385a342e7c6491d371d2871458b',
} as const;
