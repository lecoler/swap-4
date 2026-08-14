import { ZERO_ADDRESS } from '../../../config/chains';
import { getWrappedNative } from '../../tokens/wrapped-native';
import type {
  InternalExecutionRoute,
  InternalPoolKind,
  InternalQuoteIntent,
  InternalSettlementPreference,
  InternalTradeDirection,
} from './internal-pool-types';
import { buildInternalPoolSessionKey } from './internal-pool-types';

export function sameInternalAddress(left: string | undefined, right: string | undefined): boolean {
  return Boolean(left && right && left.toLowerCase() === right.toLowerCase());
}

export function isInternalNativeAsset(chainId: number, address: string | undefined): boolean {
  if (!address) return false;
  return sameInternalAddress(address, ZERO_ADDRESS)
    || sameInternalAddress(address, getWrappedNative(chainId)?.address);
}

export function resolveInternalExecutionRoute(input: {
  chainId: number;
  kind: 'fourmeme' | 'flap' | 'openfour';
  actualRaisedTokenAddress: string;
  settlementPreference: InternalSettlementPreference;
}): InternalExecutionRoute {
  if (isInternalNativeAsset(input.chainId, input.actualRaisedTokenAddress)) return 'native-direct';
  if (input.settlementPreference === 'raised') return 'raised-direct';
  if (input.kind === 'openfour') throw new Error('OPENFOUR_NATIVE_QUOTE_ASSET_REQUIRED');
  return input.kind === 'fourmeme' ? 'fourmeme-native-bridge' : 'flap-native-bridge';
}

export function buildInternalCapabilityRevision(input: {
  kind: 'fourmeme' | 'flap' | 'openfour';
  contract: string;
  helper?: string;
  mainTokenAddress: string;
  actualRaisedTokenAddress: string;
  status: number | bigint;
  templateOrVersion: number | bigint;
  nativeToQuoteSwapEnabled?: boolean;
  buyTaxRate?: number | bigint;
  sellTaxRate?: number | bigint;
}): string {
  return [
    input.kind,
    input.contract.toLowerCase(),
    input.helper?.toLowerCase() ?? '',
    input.mainTokenAddress.toLowerCase(),
    input.actualRaisedTokenAddress.toLowerCase(),
    String(input.status),
    String(input.templateOrVersion),
    input.nativeToQuoteSwapEnabled === undefined ? '' : input.nativeToQuoteSwapEnabled ? '1' : '0',
    input.buyTaxRate === undefined ? '' : String(input.buyTaxRate),
    input.sellTaxRate === undefined ? '' : String(input.sellTaxRate),
  ].join(':');
}

export function requireInternalQuoteIntent(input: {
  chainId: number;
  intent?: InternalQuoteIntent;
  kind: 'fourmeme' | 'flap' | 'openfour';
  mainTokenAddress: `0x${string}`;
  actualRaisedTokenAddress: `0x${string}`;
  direction: InternalTradeDirection;
  executionRoute: InternalExecutionRoute;
  capabilityRevision: string;
}): InternalQuoteIntent {
  const expectedSessionKey = buildInternalPoolSessionKey({
    chainId: input.chainId,
    kind: input.kind,
    mainTokenAddress: input.mainTokenAddress,
  });
  if (isNativeBridgeRoute(input.executionRoute) && !input.intent) {
    throw new Error('INTERNAL_EXECUTION_IDENTITY_CHANGED');
  }
  const expectedPreference: InternalSettlementPreference = input.executionRoute === 'raised-direct'
    ? 'raised'
    : input.executionRoute === 'native-direct'
      ? input.intent?.settlementPreference ?? 'raised'
      : 'native';
  const intent = input.intent ?? {
    kind: input.kind,
    mainTokenAddress: input.mainTokenAddress,
    actualRaisedTokenAddress: input.actualRaisedTokenAddress,
    settlementPreference: expectedPreference,
    direction: input.direction,
    executionRoute: input.executionRoute,
    sessionKey: expectedSessionKey,
    capabilityRevision: input.capabilityRevision,
  };
  if (
    intent.kind !== input.kind
    || !sameInternalAddress(intent.mainTokenAddress, input.mainTokenAddress)
    || !sameInternalAddress(intent.actualRaisedTokenAddress, input.actualRaisedTokenAddress)
    || intent.direction !== input.direction
    || intent.executionRoute !== input.executionRoute
    || intent.sessionKey !== expectedSessionKey
    || intent.capabilityRevision !== input.capabilityRevision
    || (input.executionRoute === 'raised-direct' && intent.settlementPreference !== 'raised')
    || (input.executionRoute === 'native-direct' && intent.settlementPreference !== 'raised')
    || (input.executionRoute.endsWith('native-bridge') && intent.settlementPreference !== 'native')
  ) {
    throw new Error('INTERNAL_EXECUTION_IDENTITY_CHANGED');
  }
  return intent;
}

export function internalDirection(isSell: boolean): InternalTradeDirection {
  return isSell ? 'sell' : 'buy';
}

export function isNativeBridgeRoute(route: InternalExecutionRoute): boolean {
  return route === 'fourmeme-native-bridge' || route === 'flap-native-bridge';
}

export function isNativeSettlementRoute(route: InternalExecutionRoute): boolean {
  return route === 'native-direct' || isNativeBridgeRoute(route);
}

export function isNativeIntentForDetectedPair(input: {
  chainId: number;
  kind: InternalPoolKind;
  mainTokenAddress: string;
  actualRaisedTokenAddress: string;
  selectedQuoteTokenAddress: string;
  isSell: boolean;
  intent?: InternalQuoteIntent;
}): boolean {
  const intent = input.intent;
  if (!intent || (input.kind !== 'fourmeme' && input.kind !== 'flap')) return false;
  const expectedRoute = input.kind === 'fourmeme' ? 'fourmeme-native-bridge' : 'flap-native-bridge';
  return sameInternalAddress(input.selectedQuoteTokenAddress, ZERO_ADDRESS)
    && intent.kind === input.kind
    && sameInternalAddress(intent.mainTokenAddress, input.mainTokenAddress)
    && sameInternalAddress(intent.actualRaisedTokenAddress, input.actualRaisedTokenAddress)
    && intent.settlementPreference === 'native'
    && intent.direction === internalDirection(input.isSell)
    && intent.executionRoute === expectedRoute
    && intent.sessionKey === buildInternalPoolSessionKey({
      chainId: input.chainId,
      kind: input.kind,
      mainTokenAddress: input.mainTokenAddress,
    });
}
