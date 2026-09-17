import { createContractErrorDecoder, type ContractErrorResolution } from '../../trading/contract-error';
import { UNSUPPORTED_ROUTE_MESSAGE, RESTRICTED_TRANSFER_MESSAGE } from '../../trading/contract-error-catalog';

const ROUTEFI_CUSTOM_ERROR_ABI = [
  { type: 'error', name: 'ZeroAddress', inputs: [] },
  { type: 'error', name: 'EmptySettlementBaseSet', inputs: [] },
  { type: 'error', name: 'TooManyRoutingTokens', inputs: [] },
  { type: 'error', name: 'SettlementBaseCannotBeDisabled', inputs: [] },
  { type: 'error', name: 'TokenHasNoCode', inputs: [] },
  { type: 'error', name: 'SettlementTokenManagedAutomatically', inputs: [] },
  { type: 'error', name: 'TooManyAdditionalRoutingTokens', inputs: [] },
  { type: 'error', name: 'ZeroAmount', inputs: [] },
  { type: 'error', name: 'InvalidCandidateLimit', inputs: [] },
  { type: 'error', name: 'UnsupportedFeeMode', inputs: [] },
  { type: 'error', name: 'FastDiscoveryNotReady', inputs: [] },
  { type: 'error', name: 'NativeTransferFailed', inputs: [] },
  { type: 'error', name: 'CustomRouterDisabled', inputs: [] },
  { type: 'error', name: 'NonRoutingIntermediate', inputs: [] },
  { type: 'error', name: 'NonSettlementBaseBaseIntermediate', inputs: [] },
  { type: 'error', name: 'SettlementFeePointMissing', inputs: [] },
  { type: 'error', name: 'TokenToTokenExactOutputUnsupported', inputs: [] },
  { type: 'error', name: 'InvalidBaseBridge', inputs: [] },
  { type: 'error', name: 'UnsupportedThreeHopExactOutput', inputs: [] },
  { type: 'error', name: 'VenueQuoteDisabled', inputs: [] },
  { type: 'error', name: 'VenueSwapDisabled', inputs: [] },
  { type: 'error', name: 'RegistryHasNoCode', inputs: [] },
  {
    type: 'error',
    name: 'UnapprovedSettlementBase',
    inputs: [{ name: 'token', type: 'address' }],
  },
  {
    type: 'error',
    name: 'UnsupportedTokenBehavior',
    inputs: [{ name: 'token', type: 'address' }],
  },
  {
    type: 'error',
    name: 'UnsupportedSwapPath',
    inputs: [
      { name: 'tokenIn', type: 'address' },
      { name: 'tokenOut', type: 'address' },
    ],
  },
] as const;

const HASHED_QUOTE_REASONS: Record<string, string> = {
  '0x43ce0ebf65a41b7263ea995e4c54fd0ab9532e52f845498ec528148081a08649':
    'NATIVE_LANE_PAUSED',
  '0xd4d2e16de5753f9b05c02c6f9716f15a9f5a476b36c166c9ccd8e560e5229872':
    'UNSUPPORTED_EXACT_OUTPUT_PROTOCOL',
  '0xa580154c86daabc824f6c4764423eb81cbf037e9cc411446c5a31d0af9844684':
    'PROVEN_BELOW_FLOOR',
};

const messages: Record<string, string> = {
  CUSTOM_ROUTER_DISABLED: UNSUPPORTED_ROUTE_MESSAGE,
  ZERO_AMOUNT_IN: 'Enter an amount greater than zero.',
  UNSUPPORTED_THREE_HOP_EXACT_OUTPUT: 'Three-hop routes do not support exact-output swaps. Switch to entering the pay amount.',
  FAST_DISCOVERY_NOT_READY: 'The quote service is not ready. Try again shortly.',
  FEE_MODE_UNSUPPORTED: 'The current fee mode is not supported. Refresh the quote.',
  INVALID_BASE_BRIDGE: 'The intermediate-token route is invalid. Request a fresh quote.',
  NATIVE_TRANSFER_FAILED: 'The native token transfer failed. Check the recipient and try again.',
  ZERO_ADDRESS: 'A required contract address is invalid. Try again later.',
  EMPTY_SETTLEMENT_BASE_SET: 'The settlement-base configuration is empty. Try again later.',
  TOO_MANY_ROUTING_TOKENS: 'The routing-token configuration exceeds the contract limit. Try again later.',
  SETTLEMENT_BASE_CANNOT_BE_DISABLED: 'A required settlement token cannot be disabled. Try again later.',
  TOKEN_HAS_NO_CODE: 'A configured routing token is not a contract. Try again later.',
  SETTLEMENT_TOKEN_MANAGED_AUTOMATICALLY: 'This settlement token is managed automatically and cannot be changed manually.',
  TOO_MANY_ADDITIONAL_ROUTING_TOKENS: 'The additional routing-token configuration exceeds the contract limit. Try again later.',
  NON_ROUTING_INTERMEDIATE: 'The route contains an unapproved intermediate token. Request a fresh quote.',
  NON_SETTLEMENT_BASE_BASE_INTERMEDIATE: 'The settlement-token route contains an invalid intermediate token. Request a fresh quote.',
  SETTLEMENT_FEE_POINT_MISSING: 'The route has no valid settlement fee point. Request a fresh quote.',
  TOKEN_TO_TOKEN_EXACT_OUTPUT_UNSUPPORTED: 'Token-to-token routes do not support exact-output swaps. Switch back to entering the pay amount.',
  REGISTRY_HAS_NO_CODE: 'The RouteFi registry contract is unavailable. Try again later.',
  UNAPPROVED_SETTLEMENT_BASE: 'The route uses an unapproved settlement token. Request a fresh quote.',
  INVALID_CANDIDATE_LIMIT: 'The quote configuration is invalid. Try again later.',
  UNSUPPORTED_SWAP_PATH: 'The DEX rejected the swap path. Request a new route.',
  UNSUPPORTED_TOKEN_BEHAVIOR: RESTRICTED_TRANSFER_MESSAGE,
  VENUE_SWAP_DISABLED: 'The selected market has paused trading. Try again later.',
  VENUE_QUOTE_DISABLED: 'The selected market has paused quoting. Try again later.',
};

const codes: Record<string, string> = {
  EmptySettlementBaseSet: 'EMPTY_SETTLEMENT_BASE_SET',
  TooManyRoutingTokens: 'TOO_MANY_ROUTING_TOKENS',
  SettlementBaseCannotBeDisabled: 'SETTLEMENT_BASE_CANNOT_BE_DISABLED',
  TokenHasNoCode: 'TOKEN_HAS_NO_CODE',
  SettlementTokenManagedAutomatically: 'SETTLEMENT_TOKEN_MANAGED_AUTOMATICALLY',
  TooManyAdditionalRoutingTokens: 'TOO_MANY_ADDITIONAL_ROUTING_TOKENS',
  ZeroAmount: 'ZERO_AMOUNT_IN',
  InvalidBaseBridge: 'INVALID_BASE_BRIDGE',
  UnsupportedThreeHopExactOutput: 'UNSUPPORTED_THREE_HOP_EXACT_OUTPUT',
  UnsupportedFeeMode: 'FEE_MODE_UNSUPPORTED',
  FastDiscoveryNotReady: 'FAST_DISCOVERY_NOT_READY',
  InvalidCandidateLimit: 'INVALID_CANDIDATE_LIMIT',
  NativeTransferFailed: 'NATIVE_TRANSFER_FAILED',
  ZeroAddress: 'ZERO_ADDRESS',
  NonRoutingIntermediate: 'NON_ROUTING_INTERMEDIATE',
  NonSettlementBaseBaseIntermediate: 'NON_SETTLEMENT_BASE_BASE_INTERMEDIATE',
  SettlementFeePointMissing: 'SETTLEMENT_FEE_POINT_MISSING',
  TokenToTokenExactOutputUnsupported: 'TOKEN_TO_TOKEN_EXACT_OUTPUT_UNSUPPORTED',
  RegistryHasNoCode: 'REGISTRY_HAS_NO_CODE',
  UnapprovedSettlementBase: 'UNAPPROVED_SETTLEMENT_BASE',
  VenueSwapDisabled: 'VENUE_SWAP_DISABLED',
  UnsupportedTokenBehavior: 'UNSUPPORTED_TOKEN_BEHAVIOR',
  UnsupportedSwapPath: 'UNSUPPORTED_SWAP_PATH',
  CustomRouterDisabled: 'CUSTOM_ROUTER_DISABLED',
  VenueQuoteDisabled: 'VENUE_QUOTE_DISABLED',
};

const decoder = createContractErrorDecoder({ abi: ROUTEFI_CUSTOM_ERROR_ABI, messages, codes, hashedReasons: HASHED_QUOTE_REASONS });
export type RouteFiContractErrorResolution = ContractErrorResolution;
export const normalizeRouteFiContractReason = decoder.normalizeReason;
export const decodeRouteFiContractReason = decoder.decodeReason;
export const resolveRouteFiContractError = decoder.resolve;
export const formatRouteFiContractError = decoder.format;
