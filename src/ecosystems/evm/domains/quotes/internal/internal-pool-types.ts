import type { Token } from '../../trading/types';
import type { InternalPoolKind } from '../../../config/chain-registration';
import type { BscInternalAggregatorIntent } from './aggregator/bsc-internal-aggregator-types';

export type { InternalPoolKind } from '../../../config/chain-registration';

export interface InternalPoolMatch {
  kind: InternalPoolKind;
  mainTokenAddress: `0x${string}`;
  raisedTokenAddress: `0x${string}`;
  isSell: boolean;
}

export type InternalSettlementPreference = 'raised' | 'native';
export type InternalTradeDirection = 'buy' | 'sell';
export type InternalExecutionRoute =
  | 'raised-direct'
  | 'native-direct'
  | 'fourmeme-native-bridge'
  | 'flap-native-bridge';

export interface InternalNativeCapabilities {
  buy: boolean;
  sell: boolean;
  revision: string;
}

export interface InternalQuoteIntent {
  kind: 'fourmeme' | 'flap' | 'openfour';
  mainTokenAddress: `0x${string}`;
  actualRaisedTokenAddress: `0x${string}`;
  settlementPreference: InternalSettlementPreference;
  direction: InternalTradeDirection;
  executionRoute: InternalExecutionRoute;
  sessionKey: string;
  capabilityRevision: string;
}

export function buildInternalPoolSessionKey(input: {
  chainId: number;
  kind: InternalPoolKind;
  mainTokenAddress: string;
}): string {
  return [input.chainId, input.kind, input.mainTokenAddress.toLowerCase()].join(':');
}

export function buildInternalQuoteIntentKey(intent: InternalQuoteIntent | undefined): string {
  if (!intent) return '';
  return [
    intent.kind,
    intent.mainTokenAddress.toLowerCase(),
    intent.actualRaisedTokenAddress.toLowerCase(),
    intent.settlementPreference,
    intent.direction,
    intent.executionRoute,
    intent.sessionKey,
    intent.capabilityRevision,
  ].join(':');
}

export type InternalPoolToken = Token;

export interface InternalPoolContext {
  chainId: number;
  inputToken: InternalPoolToken;
  outputToken: InternalPoolToken;
  internalIntent?: InternalQuoteIntent;
  internalAggregatorIntent?: BscInternalAggregatorIntent;
}
