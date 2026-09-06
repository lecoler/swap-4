import type { EvmInternalMarketAggregatorProfile, InternalPoolKind } from '../../../../config/chain-registration';
import type { Address } from '../../../routefi/types';

export type Hex = `0x${string}`;

export const BSC_INTERNAL_AGGREGATOR_PROVIDER = 'bsc-internal-aggregator-v1' as const;

export interface BscInternalAggregatorRouteLeg {
  protocolType: number;
  venueKey: Hex;
  adapter: Address;
  tokenIn: Address;
  tokenOut: Address;
  pool: Address;
  fee: number;
  adapterData: Hex;
  poolHops: number;
}

export interface BscInternalAggregatorRoute {
  legs: readonly BscInternalAggregatorRouteLeg[];
  poolHopCount: number;
  routeHash: Hex;
}

export interface BscInternalAggregatorIntent {
  provider: typeof BSC_INTERNAL_AGGREGATOR_PROVIDER;
  chainId: 56;
  kind: InternalPoolKind;
  direction: 'buy' | 'sell';
  quoteSide: 'exactIn' | 'exactOut';
  selectedInputTokenAddress: Address;
  selectedOutputTokenAddress: Address;
  nativeIn: boolean;
  nativeOut: boolean;
  quoteParamTokenInAddress: Address;
  quoteParamTokenOutAddress: Address;
  routeInputTokenAddress: Address;
  routeOutputTokenAddress: Address;
  mainTokenAddress: Address;
  actualRaisedTokenAddress: Address;
  settlementRouteTokenAddress: Address;
  venueKey: Hex;
  adapterAddress: Address;
  adapterData: Hex;
  adapterDataHash: Hex;
  quoteEngineAddress: Address;
  swapExecutorAddress: Address;
  approvalSpenderAddress: Address;
  capabilityRevision: string;
  configVersion: string;
}

export type BscInternalAggregatorProfile = EvmInternalMarketAggregatorProfile<56>;
