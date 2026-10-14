import type { Address } from 'viem';
import { BSC_WBNB_ADDRESS, ZERO_ADDRESS } from '../../../config/chain-addresses';
import { BSC_TOKEN_PROFILE } from '../../../config/profiles/bsc/tokens';
import type { AggregatorChainProfile } from './profiles';
import { BSC_INFINITY_CL_TEMPLATES } from './bsc-infinity';

const uni2 = '0x8909dc15e40173ff4699343b6eb8132c65e18ec6';
const uni3 = '0xdb1d10011ad0ff90774d0c6bb92e5c5c8b4461f7';
const pancake2 = '0xca143ce32fe78f1f7019d7d551a6402fc5350c73';
const pancake3 = '0x0bfbcf9fa4f9c56b0f40a671ad40e0805a091865';
const fst = '0x9a272d734c5a0d7d84e0a892e891a553e8066dce';
const common = BSC_TOKEN_PROFILE.commonTokens.map((t) => t.address);
const templates = [[100, 1], [500, 10], [3000, 60], [10000, 200]].map(([fee, tickSpacing]) => ({ fee, tickSpacing, hooks: ZERO_ADDRESS as Address }));

/** Chain-owned protocol parameters; deployment addresses are maintained separately. */
export const BSC_AGGREGATOR_PROFILE: AggregatorChainProfile = {
  chainId: 56, wrappedNative: BSC_WBNB_ADDRESS, intermediates: common, maxHops: 4, dynamicTaxRevision: 3,
  sources: { v2Sources: [{ factory: uni2 }, { factory: pancake2 }, { factory: fst }], v3Sources: [{ factory: uni3, feeTiers: [100, 500, 3000, 10000] },
    { factory: pancake3, poolDeployer: '0x41ff9aa7e16b8b1a8a8dc4f0efacd93d02d071c9', feeTiers: [100, 500, 2500, 10000] }],
    v4Sources: [{ manager: '0x28e2ea090877bf75740558f6bfb36a5ffee9e9df', stateView: '0xd13dd3d6e93f276fafc9db9e6bb47c1180aee0c4', templates }],
    infinitySources: [{ protocol: 4, manager: '0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b', templates: BSC_INFINITY_CL_TEMPLATES },
      { protocol: 5, manager: '0xc697d2898e0d09264376196696c51d7abbbaa4a9' }] },
  initCodeHashes: {
    [uni2]: '0x96e8ac4277198ff8b6f785478aa9a39f403cb768dd02cbee326c3e7da348845f',
    [uni3]: '0xe34f199b19b2b4f47f68442619d555527d244f78a3297ea89325f843f87b8b54',
    [pancake2]: '0x00fb7f630766e6a796048ea87d01acd3068e8ff67d078148a3fa3f4a84f69bd5',
    [pancake3]: '0x6ce8eb472fa82df5469c6ab6d485f17c3ad13c8cd7af59b3d4a8026c5ce0f7e2',
    [fst]: '0xa09f7ad489ebacc50d67f97c0fe03a38d38ddbbbb56d1cf44cd44317f5d59fdb',
  },
  v2FeePips: { [uni2]: 3000, [pancake2]: 2500, [fst]: 3000 }, hookData: {},
  v4TemplatesForPair: (source, a, b) => common.some((t) => t.toLowerCase() === a.toLowerCase() || t.toLowerCase() === b.toLowerCase()) ? source.templates : [],
  infinityTemplatesForPair: (source, a, b) => common.some((t) => t.toLowerCase() === a.toLowerCase() || t.toLowerCase() === b.toLowerCase()) ? source.templates ?? [] : [],
  boundaries: () => ({}),
};
