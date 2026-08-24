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

export function resolveBscInternalAggregatorApprovalSpender(input: {
  profile: BscInternalAggregatorProfile;
  kind: InternalPoolMatch['kind'];
  direction: BscInternalAggregatorIntent['direction'];
}): `0x${string}` {
  const venueOverride = input.direction === 'sell'
    ? input.profile.venues[input.kind].sellApprovalSpender
    : undefined;
  return getAddress(venueOverride ?? input.profile.contracts.approvalSpender);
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
  inputToken: Token;
  outputToken: Token;
  actualRaisedTokenAddress: `0x${string}`;
  capabilityRevision: string;
  quoteSide: 'exactIn' | 'exactOut';
  allowExactOutput?: boolean;
  openFourAntiSniperEnabled?: boolean;
}): BscInternalAggregatorIntent | undefined {
  if (
    !input.profile.enabled
    || input.profile.chainId !== 56
    || input.inputToken.chainId !== 56
    || input.outputToken.chainId !== 56
    || (input.quoteSide !== 'exactIn' && !input.allowExactOutput)
  ) return undefined;

  const direction = input.match.isSell ? 'sell' : 'buy';
  const selectedInput = getAddress(input.inputToken.address);
  const selectedOutput = getAddress(input.outputToken.address);
  const mainToken = getAddress(input.match.mainTokenAddress);
  if (
    (direction === 'buy' && !sameAddress(selectedOutput, mainToken))
    || (direction === 'sell' && !sameAddress(selectedInput, mainToken))
  ) return undefined;

  const actualRaised = getAddress(input.actualRaisedTokenAddress);
  const selectedBoundaryToken = direction === 'buy' ? input.inputToken : input.outputToken;
  const selectedBoundaryAddress = direction === 'buy' ? selectedInput : selectedOutput;
  const selectedRaised = sameAddress(selectedBoundaryAddress, actualRaised)
    || (isNativeRaised(actualRaised)
      && (isNative(selectedBoundaryAddress) || sameAddress(selectedBoundaryAddress, BSC_WBNB_ADDRESS)));
  if (!selectedRaised && !isCommonToken(selectedBoundaryToken)) return undefined;

  const venue = input.profile.venues[input.match.kind];
  const adapterData = buildBscInternalAggregatorAdapterData({
    mode: venue.adapterDataMode,
    openFourAntiSniperEnabled: input.openFourAntiSniperEnabled,
  });
  const nativeIn = isNative(selectedInput);
  const nativeOut = isNative(selectedOutput);
  return {
    provider: BSC_INTERNAL_AGGREGATOR_PROVIDER,
    chainId: 56,
    kind: input.match.kind,
    direction,
    quoteSide: input.quoteSide,
    selectedInputTokenAddress: selectedInput,
    selectedOutputTokenAddress: selectedOutput,
    nativeIn,
    nativeOut,
    quoteParamTokenInAddress: nativeIn ? ZERO_ADDRESS : selectedInput,
    quoteParamTokenOutAddress: nativeOut ? ZERO_ADDRESS : selectedOutput,
    routeInputTokenAddress: nativeIn ? BSC_WBNB_ADDRESS : selectedInput,
    routeOutputTokenAddress: nativeOut ? BSC_WBNB_ADDRESS : selectedOutput,
    mainTokenAddress: mainToken,
    actualRaisedTokenAddress: actualRaised,
    settlementRouteTokenAddress: isNative(actualRaised) ? BSC_WBNB_ADDRESS : actualRaised,
    venueKey: venue.venueKey,
    adapterAddress: getAddress(input.profile.contracts.internalMarketAdapter),
    adapterData,
    adapterDataHash: keccak256(adapterData),
    quoteEngineAddress: getAddress(input.profile.contracts.quoteEngine),
    swapExecutorAddress: getAddress(input.profile.contracts.swapExecutor),
    approvalSpenderAddress: resolveBscInternalAggregatorApprovalSpender({
      profile: input.profile,
      kind: input.match.kind,
      direction,
    }),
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
    intent.selectedOutputTokenAddress.toLowerCase(),
    intent.nativeIn ? 1 : 0,
    intent.nativeOut ? 1 : 0,
    intent.quoteParamTokenInAddress.toLowerCase(),
    intent.quoteParamTokenOutAddress.toLowerCase(),
    intent.routeInputTokenAddress.toLowerCase(),
    intent.routeOutputTokenAddress.toLowerCase(),
    intent.mainTokenAddress.toLowerCase(),
    intent.actualRaisedTokenAddress.toLowerCase(),
    intent.settlementRouteTokenAddress.toLowerCase(),
    intent.venueKey.toLowerCase(),
    intent.adapterAddress.toLowerCase(),
    intent.adapterDataHash.toLowerCase(),
    intent.quoteEngineAddress.toLowerCase(),
    intent.swapExecutorAddress.toLowerCase(),
    intent.approvalSpenderAddress.toLowerCase(),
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
  direction: BscInternalAggregatorIntent['direction'];
  selectedQuoteTokenAddress: string;
}): boolean {
  const intent = input.intent;
  return Boolean(
    intent
    && intent.provider === BSC_INTERNAL_AGGREGATOR_PROVIDER
    && input.chainId === 56
    && intent.chainId === 56
    && intent.kind === input.kind
    && intent.direction === input.direction
    && intent.quoteSide === 'exactIn'
    && sameAddress(intent.mainTokenAddress, input.mainTokenAddress)
    && sameAddress(intent.actualRaisedTokenAddress, input.actualRaisedTokenAddress)
    && sameAddress(
      intent.direction === 'buy' ? intent.selectedInputTokenAddress : intent.selectedOutputTokenAddress,
      input.selectedQuoteTokenAddress,
    ),
  );
}
