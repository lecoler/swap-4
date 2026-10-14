import type { Address, Hex } from 'viem';
import type { Boundary, DiscoveryRequest } from '../types';
import type { InfinityTemplatesForPair, V4TemplatesForPair } from '../candidate-discovery';
import { ROBINHOOD_AGGREGATOR_PROFILE } from './robinhood/profile';
import { ROBINHOOD_AGGREGATOR_SOURCES, ROBINHOOD_POOL_INIT_CODE_HASHES, ROBINHOOD_V2_FEE_PIPS } from './robinhood/sources';
import { ROBINHOOD_HOOK_DATA } from './robinhood/hooks';
import { robinhoodRequiredBoundaries } from './robinhood/required-pools';
import { robinhoodV4TemplatesForPair } from './robinhood/v4-template-policy';
import { ETHEREUM_AGGREGATOR_PROFILE, ETHEREUM_AGGREGATOR_SOURCES, ETHEREUM_POOL_INIT_CODE_HASHES, ETHEREUM_V2_FEE_PIPS, ethereumV4TemplatesForPair } from './ethereum';
import { BASE_AGGREGATOR_PROFILE, BASE_AGGREGATOR_SOURCES, BASE_POOL_INIT_CODE_HASHES, BASE_V2_FEE_PIPS, baseV4TemplatesForPair } from './base';
import { ARBITRUM_AGGREGATOR_PROFILE, ARBITRUM_AGGREGATOR_SOURCES, ARBITRUM_POOL_INIT_CODE_HASHES, ARBITRUM_V2_FEE_PIPS, arbitrumV4TemplatesForPair } from './arbitrum';
import { XLAYER_AGGREGATOR_PROFILE, XLAYER_AGGREGATOR_SOURCES, XLAYER_POOL_INIT_CODE_HASHES, XLAYER_V2_FEE_PIPS, xlayerV4TemplatesForPair } from './xlayer';
import { BSC_AGGREGATOR_PROFILE } from './bsc';
import { PGP_AGGREGATOR_PROFILE } from './pgp';
import { ROBINHOOD_V4_TEMPLATE_REVISION } from './robinhood/v4-template-policy';

export interface AggregatorChainProfile {
  chainId: number;
  wrappedNative: Address;
  intermediates: readonly Address[];
  maxHops: number;
  dynamicTaxRevision: number;
  catalogRevision?: string;
  v2Discovery?: 'factory';
  sources: Pick<DiscoveryRequest, 'v2Sources' | 'v3Sources' | 'v4Sources' | 'infinitySources'>;
  initCodeHashes: Readonly<Record<string, Hex>>;
  v2FeePips: Readonly<Record<string, number>>;
  hookData: Readonly<Record<string, Hex>>;
  v4TemplatesForPair: V4TemplatesForPair;
  infinityTemplatesForPair?: InfinityTemplatesForPair;
  boundaries: (input: Address, output: Address) => { first?: Boundary; last?: Boundary };
}
const profiles: Readonly<Record<number, AggregatorChainProfile>> = {
  860621: PGP_AGGREGATOR_PROFILE,
  42161: { ...ARBITRUM_AGGREGATOR_PROFILE, sources: ARBITRUM_AGGREGATOR_SOURCES,
    initCodeHashes: ARBITRUM_POOL_INIT_CODE_HASHES, v2FeePips: ARBITRUM_V2_FEE_PIPS, hookData: {},
    v4TemplatesForPair: arbitrumV4TemplatesForPair, boundaries: () => ({}) },
  196: { ...XLAYER_AGGREGATOR_PROFILE, sources: XLAYER_AGGREGATOR_SOURCES, initCodeHashes: XLAYER_POOL_INIT_CODE_HASHES,
    v2FeePips: XLAYER_V2_FEE_PIPS, hookData: {}, v4TemplatesForPair: xlayerV4TemplatesForPair, boundaries: () => ({}) },
  56: BSC_AGGREGATOR_PROFILE,
  8453: { ...BASE_AGGREGATOR_PROFILE, sources: BASE_AGGREGATOR_SOURCES,
    initCodeHashes: BASE_POOL_INIT_CODE_HASHES, v2FeePips: BASE_V2_FEE_PIPS, hookData: {},
    v4TemplatesForPair: baseV4TemplatesForPair, boundaries: () => ({}) },
  4663: { ...ROBINHOOD_AGGREGATOR_PROFILE, sources: ROBINHOOD_AGGREGATOR_SOURCES,
    catalogRevision: ROBINHOOD_V4_TEMPLATE_REVISION,
    initCodeHashes: ROBINHOOD_POOL_INIT_CODE_HASHES, v2FeePips: ROBINHOOD_V2_FEE_PIPS, hookData: ROBINHOOD_HOOK_DATA,
    v4TemplatesForPair: robinhoodV4TemplatesForPair, boundaries: robinhoodRequiredBoundaries },
  1: { ...ETHEREUM_AGGREGATOR_PROFILE, sources: ETHEREUM_AGGREGATOR_SOURCES,
    initCodeHashes: ETHEREUM_POOL_INIT_CODE_HASHES, v2FeePips: ETHEREUM_V2_FEE_PIPS, hookData: {},
    v4TemplatesForPair: ethereumV4TemplatesForPair, boundaries: () => ({}) },
};
export function getAggregatorProfile(chainId: number): AggregatorChainProfile {
  const profile = profiles[chainId];
  if (!profile) throw new Error('AGGREGATOR_CHAIN_UNSUPPORTED');
  return profile;
}
