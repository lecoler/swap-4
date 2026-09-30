import type { Address } from 'viem';
import {
  ROBINHOOD_UNISWAP_V2_FACTORY_ADDRESS,
  ROBINHOOD_UNISWAP_V3_FACTORY_ADDRESS,
} from '../../../../config/profiles/robinhood/addresses';
import { ROBINHOOD_GENERIC_V4_TEMPLATES } from './v4-template-policy';

// Canonical CREATE2 hashes, verified against this chain's Factory getters.
// New factories must supply their own verified creation hash.
export const ROBINHOOD_POOL_INIT_CODE_HASHES = {
  [ROBINHOOD_UNISWAP_V2_FACTORY_ADDRESS.toLowerCase()]: '0x96e8ac4277198ff8b6f785478aa9a39f403cb768dd02cbee326c3e7da348845f',
  [ROBINHOOD_UNISWAP_V3_FACTORY_ADDRESS.toLowerCase()]: '0xe34f199b19b2b4f47f68442619d555527d244f78a3297ea89325f843f87b8b54',
} as const;

// Matches UniswapV2Adapter's 997/1000 formula; other factories require their own configured fee.
export const ROBINHOOD_V2_FEE_PIPS = { [ROBINHOOD_UNISWAP_V2_FACTORY_ADDRESS.toLowerCase()]: 3000 } as const;

export const ROBINHOOD_AGGREGATOR_SOURCES = {
  v2Sources: [{ factory: ROBINHOOD_UNISWAP_V2_FACTORY_ADDRESS }],
  v3Sources: [{ factory: ROBINHOOD_UNISWAP_V3_FACTORY_ADDRESS, feeTiers: [100, 500, 600, 3000, 10000] }],
  v4Sources: [{
    manager: '0x8366a39cc670b4001a1121b8f6a443a643e40951' as Address,
    stateView: '0xf3334192d15450cdd385c8b70e03f9a6bd9e673b' as Address,
    templates: ROBINHOOD_GENERIC_V4_TEMPLATES,
  }],
} as const;

export const ROBINHOOD_AGGREGATOR_DEPENDENCIES = {
  v3Quoter: '0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7',
  universalRouter: '0x8876789976decbfcbbbe364623c63652db8c0904',
  permit2: '0x000000000022d473030f116ddee9f6b43ac78ba3',
} as const;
