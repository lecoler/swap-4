import { encodeAbiParameters, getAddress, keccak256 } from 'viem';
import { BSC_WBNB_ADDRESS } from '../../../../config/chain-addresses';
import { ZERO_ADDRESS } from '../../../../config/chains';
import { isCommonToken } from '../../../tokens/common-tokens';
import type { Token } from '../../../routefi/types';
import type { InternalPoolMatch } from '../internal-pool-types';
import {
  BSC_INTERNAL_AGGREGATOR_PROVIDER,
  type BscInternalAggregatorIntent,
  type BscInternalAggregatorProfile,
  type Hex,
} from './bsc-internal-aggregator-types';

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

function isNative(address: string): boolean {
  return sameAddress(address, ZERO_ADDRESS);
}

function isNativeRaised(address: string): boolean {
  return isNative(address) || sameAddress(address, BSC_WBNB_ADDRESS);
}

export function buildBscInternalAggregatorAdapterData(input: {
  mode: 'empty' | 'openfour-options-proof';
  openFourAntiSniperEnabled?: boolean;
}): Hex {
  if (input.mode === 'empty') return '0x';
  if (input.openFourAntiSniperEnabled !== false) {
    throw new Error('BSC_INTERNAL_AGGREGATOR_OPENFOUR_PROOF_REQUIRED');
  }
  return encodeAbiParameters(
    [{ type: 'uint256' }, { type: 'bytes' }],
    [0n, '0x'],
  );
}

export function buildBscInternalAggregatorIntent(input: {
  profile: BscInternalAggregatorProfile;
  match: InternalPoolMatch;
  selectedInputToken: Token;
  actualRaisedTokenAddress: `0x${string}`;
  capabilityRevision: string;
  quoteSide: 'exactIn' | 'exactOut';
  openFourAntiSniperEnabled?: boolean;
}): BscInternalAggregatorIntent | undefined {
  if (
    !input.profile.enabled
    || input.profile.chainId !== 56
    || input.selectedInputToken.chainId !== 56
    || input.match.isSell
    || input.quoteSide !== 'exactIn'
  ) return undefined;

  const selectedInput = getAddress(input.selectedInputToken.address);
  const actualRaised = getAddress(input.actualRaisedTokenAddress);
  const selectedRaised = sameAddress(selectedInput, actualRaised)
    || (isNativeRaised(actualRaised)
      && (isNative(selectedInput) || sameAddress(selectedInput, BSC_WBNB_ADDRESS)));
  if (!selectedRaised && !isCommonToken(input.selectedInputToken)) return undefined;

  const venue = input.profile.venues[input.match.kind];
  const adapterData = buildBscInternalAggregatorAdapterData({
    mode: venue.adapterDataMode,
    openFourAntiSniperEnabled: input.openFourAntiSniperEnabled,
  });
  const nativeIn = isNative(selectedInput);
  return {
    provider: BSC_INTERNAL_AGGREGATOR_PROVIDER,
    chainId: 56,
    kind: input.match.kind,
    direction: 'buy',
    quoteSide: 'exactIn',
    selectedInputTokenAddress: selectedInput,
    nativeIn,
    quoteParamTokenInAddress: nativeIn ? ZERO_ADDRESS : selectedInput,
    routeInputTokenAddress: nativeIn ? BSC_WBNB_ADDRESS : selectedInput,
    mainTokenAddress: getAddress(input.match.mainTokenAddress),
    actualRaisedTokenAddress: actualRaised,
    settlementRouteTokenAddress: isNative(actualRaised) ? BSC_WBNB_ADDRESS : actualRaised,
    venueKey: venue.venueKey,
    adapterAddress: getAddress(input.profile.contracts.internalMarketAdapter),
    adapterData,
    adapterDataHash: keccak256(adapterData),
    quoteEngineAddress: getAddress(input.profile.contracts.quoteEngine),
    swapExecutorAddress: getAddress(input.profile.contracts.swapExecutor),
    capabilityRevision: input.capabilityRevision,
    configVersion: input.profile.configVersion,
  };
}

export function buildBscInternalAggregatorIntentKey(
  intent: BscInternalAggregatorIntent | undefined,
): string {
  if (!intent) return '';
  return [
    intent.provider,
    intent.chainId,
    intent.kind,
    intent.direction,
    intent.quoteSide,
    intent.selectedInputTokenAddress.toLowerCase(),
    intent.nativeIn ? 1 : 0,
    intent.quoteParamTokenInAddress.toLowerCase(),
    intent.routeInputTokenAddress.toLowerCase(),
    intent.mainTokenAddress.toLowerCase(),
    intent.actualRaisedTokenAddress.toLowerCase(),
    intent.settlementRouteTokenAddress.toLowerCase(),
    intent.venueKey.toLowerCase(),
    intent.adapterAddress.toLowerCase(),
    intent.adapterDataHash.toLowerCase(),
    intent.quoteEngineAddress.toLowerCase(),
    intent.swapExecutorAddress.toLowerCase(),
    intent.capabilityRevision,
    intent.configVersion,
  ].join(':');
}

export function isBscInternalAggregatorIntentForPair(input: {
  intent?: BscInternalAggregatorIntent;
  chainId: number;
  kind: InternalPoolMatch['kind'];
  mainTokenAddress: string;
  actualRaisedTokenAddress: string;
  selectedInputTokenAddress: string;
}): boolean {
  const intent = input.intent;
  return Boolean(
    intent
    && intent.provider === BSC_INTERNAL_AGGREGATOR_PROVIDER
    && input.chainId === 56
    && intent.chainId === 56
    && intent.kind === input.kind
    && intent.direction === 'buy'
    && intent.quoteSide === 'exactIn'
    && sameAddress(intent.mainTokenAddress, input.mainTokenAddress)
    && sameAddress(intent.actualRaisedTokenAddress, input.actualRaisedTokenAddress)
    && sameAddress(intent.selectedInputTokenAddress, input.selectedInputTokenAddress),
  );
}
