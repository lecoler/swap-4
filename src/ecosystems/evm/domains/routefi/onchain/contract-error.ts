import { decodeErrorResult, type Hex } from 'viem';

import { t } from '../../../../../shared/i18n';

export type RouteFiContractErrorAction =
  | 'refresh_quote'
  | 'check_allowance'
  | 'change_pair'
  | 'use_exact_input'
  | 'retry_later'
  | 'do_not_retry'
  | 'report_config';

export interface RouteFiContractErrorResolution {
  code?: string
  message: string
  action: RouteFiContractErrorAction
  rawReason?: string
  selector?: `0x${string}`
}

interface ContractErrorSpec {
  messageKey: string
  action: RouteFiContractErrorAction
}

const STANDARD_ERROR_ABI = [
  {
    type: 'error',
    name: 'Error',
    inputs: [{ name: 'message', type: 'string' }],
  },
  {
    type: 'error',
    name: 'Panic',
    inputs: [{ name: 'code', type: 'uint256' }],
  },
] as const;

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

const TOKEN_CUSTOM_ERROR_ABI = [
  { type: 'error', name: 'BuyNotEnabled', inputs: [] },
  { type: 'error', name: 'SellNotEnabled', inputs: [] },
  { type: 'error', name: 'BlockCooldown', inputs: [] },
  { type: 'error', name: 'BalanceError', inputs: [] },
  { type: 'error', name: 'TradingNotEnabled', inputs: [] },
  { type: 'error', name: 'TradingDisabled', inputs: [] },
  { type: 'error', name: 'TransferFailed', inputs: [] },
  { type: 'error', name: 'TransferFromFailed', inputs: [] },
  { type: 'error', name: 'InsufficientAllowance', inputs: [] },
  { type: 'error', name: 'InsufficientBalance', inputs: [] },
  { type: 'error', name: 'MaxTxExceeded', inputs: [] },
  { type: 'error', name: 'MaxWalletExceeded', inputs: [] },
  { type: 'error', name: 'Blacklisted', inputs: [] },
  { type: 'error', name: 'BotAddress', inputs: [] },
  { type: 'error', name: 'SafeERC20FailedOperation', inputs: [{ name: 'token', type: 'address' }] },
] as const;

const UNIFIED_V7_CUSTOM_ERROR_ABI = [
  {
    type: 'error',
    name: 'PlanExecutionFailed',
    inputs: [
      { name: 'failureSelector', type: 'bytes4' },
      { name: 'failureHash', type: 'bytes32' },
    ],
  },
] as const;

const ERC6093_ERROR_ABI = [
  {
    type: 'error',
    name: 'ERC20InsufficientBalance',
    inputs: [
      { name: 'sender', type: 'address' },
      { name: 'balance', type: 'uint256' },
      { name: 'needed', type: 'uint256' },
    ],
  },
  {
    type: 'error',
    name: 'ERC20InsufficientAllowance',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'allowance', type: 'uint256' },
      { name: 'needed', type: 'uint256' },
    ],
  },
  {
    type: 'error',
    name: 'ERC20InvalidSender',
    inputs: [{ name: 'sender', type: 'address' }],
  },
  {
    type: 'error',
    name: 'ERC20InvalidReceiver',
    inputs: [{ name: 'receiver', type: 'address' }],
  },
  {
    type: 'error',
    name: 'ERC20InvalidSpender',
    inputs: [{ name: 'spender', type: 'address' }],
  },
  {
    type: 'error',
    name: 'ERC20InvalidApprover',
    inputs: [{ name: 'approver', type: 'address' }],
  },
] as const;

const CONTRACT_ERROR_ABI = [
  ...STANDARD_ERROR_ABI,
  ...ROUTEFI_CUSTOM_ERROR_ABI,
  ...TOKEN_CUSTOM_ERROR_ABI,
  ...UNIFIED_V7_CUSTOM_ERROR_ABI,
  ...ERC6093_ERROR_ABI,
] as const;

const HASHED_QUOTE_REASONS: Record<string, string> = {
  '0x43ce0ebf65a41b7263ea995e4c54fd0ab9532e52f845498ec528148081a08649':
    'NATIVE_LANE_PAUSED',
  '0xd4d2e16de5753f9b05c02c6f9716f15a9f5a476b36c166c9ccd8e560e5229872':
    'UNSUPPORTED_EXACT_OUTPUT_PROTOCOL',
  '0xa580154c86daabc824f6c4764423eb81cbf037e9cc411446c5a31d0af9844684':
    'PROVEN_BELOW_FLOOR',
};

const CONTRACT_ERROR_SPECS = {
  NO_ROUTE: {
    messageKey: 'No usable liquidity is available.',
    action: 'change_pair',
  },
  ZERO_RESERVES: {
    messageKey: 'The selected route no longer has enough liquidity. Request a fresh quote.',
    action: 'refresh_quote',
  },
  QUOTE_FAILED: {
    messageKey: 'The current route quote failed. Request a fresh quote.',
    action: 'refresh_quote',
  },
  CUSTOM_ROUTER_DISABLED: {
    messageKey: 'The current trading route is not supported. Request a new route.',
    action: 'change_pair',
  },
  NATIVE_LANE_PAUSED: {
    messageKey: 'The BNB trading lane is paused. Try again later.',
    action: 'retry_later',
  },
  UNSUPPORTED_EXACT_OUTPUT_PROTOCOL: {
    messageKey: 'This route does not support exact-output swaps. Switch back to entering the pay amount.',
    action: 'use_exact_input',
  },
  PROVEN_BELOW_FLOOR: {
    messageKey: 'The current route quote failed. Request a fresh quote.',
    action: 'refresh_quote',
  },
  ZERO_AMOUNT_IN: {
    messageKey: 'Enter an amount greater than zero.',
    action: 'do_not_retry',
  },
  ZERO_MIN_OUT: {
    messageKey: 'The final quote is invalid. Request a fresh quote.',
    action: 'refresh_quote',
  },
  ZERO_REQUESTED_OUT: {
    messageKey: 'Enter an amount greater than zero.',
    action: 'do_not_retry',
  },
  ZERO_MAX_AMOUNT_IN: {
    messageKey: 'The final quote is invalid. Request a fresh quote.',
    action: 'refresh_quote',
  },
  SAME_TOKEN: {
    messageKey: 'Select two different tokens.',
    action: 'change_pair',
  },
  ZERO_RECIPIENT: {
    messageKey: 'The recipient address is invalid.',
    action: 'do_not_retry',
  },
  BAD_SLIPPAGE: {
    messageKey: 'The slippage setting is invalid. Review the trade settings.',
    action: 'do_not_retry',
  },
  BAD_MSG_VALUE: {
    messageKey: 'The BNB value attached to the transaction does not match the swap.',
    action: 'do_not_retry',
  },
  UNEXPECTED_MSG_VALUE: {
    messageKey: 'The BNB value attached to the transaction does not match the swap.',
    action: 'do_not_retry',
  },
  AMOUNT_TOO_LARGE: {
    messageKey: 'The trade amount exceeds the contract limit. Reduce the amount.',
    action: 'do_not_retry',
  },
  DEADLINE_TOO_LARGE: {
    messageKey: 'The trade deadline is invalid. Request a fresh quote.',
    action: 'do_not_retry',
  },
  EXPIRED: {
    messageKey: 'The swap deadline expired. Request a fresh quote.',
    action: 'refresh_quote',
  },
  REQUOTE_BELOW_MIN_OUT: {
    messageKey: 'Price changed. Request a fresh quote.',
    action: 'refresh_quote',
  },
  INSUFFICIENT_OUTPUT: {
    messageKey:
      'The actual output is below the protected minimum. Increase slippage appropriately or request a fresh quote.',
    action: 'refresh_quote',
  },
  REQUESTED_AMOUNT_OUT_NOT_MET: {
    messageKey: 'The route cannot provide the requested output amount. Reduce it or refresh the quote.',
    action: 'refresh_quote',
  },
  MAX_AMOUNT_IN_EXCEEDED: {
    messageKey: 'The required input now exceeds the quoted maximum. Request a fresh quote.',
    action: 'refresh_quote',
  },
  ZERO_REQUIRED_IN: {
    messageKey: 'The final quote is invalid. Request a fresh quote.',
    action: 'refresh_quote',
  },
  TOKEN_TO_TOKEN_NOT_ALLOWED: {
    messageKey: 'At least one side of the trading pair must be a common token.',
    action: 'change_pair',
  },
  TOKEN_BLOCKED: {
    messageKey: 'This token is currently blocked from trading.',
    action: 'change_pair',
  },
  BASE_BASE_DISABLED: {
    messageKey: 'Direct trading between these common tokens is currently unavailable.',
    action: 'change_pair',
  },
  EXACT_OUTPUT_NOT_ALLOWED: {
    messageKey: 'This token does not support exact-output swaps. Switch to entering the pay amount.',
    action: 'use_exact_input',
  },
  UNSUPPORTED_THREE_HOP_EXACT_OUTPUT: {
    messageKey: 'Three-hop routes do not support exact-output swaps. Switch to entering the pay amount.',
    action: 'use_exact_input',
  },
  TAX_TOO_HIGH: {
    messageKey: 'The token transfer fee exceeds the safety limit. The trade was cancelled.',
    action: 'change_pair',
  },
  NO_INPUT_RECEIVED: {
    messageKey: 'The contract did not receive the input token. Check the balance, allowance, and token restrictions.',
    action: 'check_allowance',
  },
  SAFE_ERC20_TRANSFER_FROM: {
    messageKey: 'The input token could not be collected. Check the balance and allowance.',
    action: 'check_allowance',
  },
  SAFE_ERC20_TRANSFER: {
    messageKey: 'The token transfer failed. The token may restrict trading.',
    action: 'change_pair',
  },
  SAFE_ERC20_APPROVE: {
    messageKey: 'Token approval failed. This token may be incompatible with the route.',
    action: 'check_allowance',
  },
  SAFE_ERC20_RESET: {
    messageKey: 'Token approval failed. This token may be incompatible with the route.',
    action: 'check_allowance',
  },
  PAUSED: {
    messageKey: 'Trading is temporarily paused for maintenance. Try again later.',
    action: 'retry_later',
  },
  REENTRANCY: {
    messageKey: 'A trade is already being processed. Do not submit it again.',
    action: 'do_not_retry',
  },
  FAST_DISCOVERY_NOT_READY: {
    messageKey: 'The quote service is not ready. Try again shortly.',
    action: 'retry_later',
  },
  FEE_MODE_UNSUPPORTED: {
    messageKey: 'The current fee mode is not supported. Refresh the quote.',
    action: 'report_config',
  },
  INVALID_BASE_BRIDGE: {
    messageKey: 'The intermediate-token route is invalid. Request a fresh quote.',
    action: 'report_config',
  },
  BASE_BRIDGE_NOT_CONFIGURED: {
    messageKey: 'The intermediate-token route is not configured. Choose another route.',
    action: 'report_config',
  },
  NATIVE_TRANSFER_FAILED: {
    messageKey: 'The BNB transfer failed. Check the recipient and try again.',
    action: 'change_pair',
  },
  ONLY_EXECUTOR: {
    messageKey: 'The trade called an invalid contract entry point. Try again later.',
    action: 'report_config',
  },
  ZERO_ADDRESS: {
    messageKey: 'A required contract address is invalid. Try again later.',
    action: 'report_config',
  },
  EMPTY_SETTLEMENT_BASE_SET: {
    messageKey: 'The settlement-base configuration is empty. Try again later.',
    action: 'report_config',
  },
  TOO_MANY_ROUTING_TOKENS: {
    messageKey: 'The routing-token configuration exceeds the contract limit. Try again later.',
    action: 'report_config',
  },
  SETTLEMENT_BASE_CANNOT_BE_DISABLED: {
    messageKey: 'A required settlement token cannot be disabled. Try again later.',
    action: 'report_config',
  },
  TOKEN_HAS_NO_CODE: {
    messageKey: 'A configured routing token is not a contract. Try again later.',
    action: 'report_config',
  },
  SETTLEMENT_TOKEN_MANAGED_AUTOMATICALLY: {
    messageKey: 'This settlement token is managed automatically and cannot be changed manually.',
    action: 'report_config',
  },
  TOO_MANY_ADDITIONAL_ROUTING_TOKENS: {
    messageKey:
      'The additional routing-token configuration exceeds the contract limit. Try again later.',
    action: 'report_config',
  },
  NON_ROUTING_INTERMEDIATE: {
    messageKey: 'The route contains an unapproved intermediate token. Request a fresh quote.',
    action: 'refresh_quote',
  },
  NON_SETTLEMENT_BASE_BASE_INTERMEDIATE: {
    messageKey:
      'The settlement-token route contains an invalid intermediate token. Request a fresh quote.',
    action: 'refresh_quote',
  },
  SETTLEMENT_FEE_POINT_MISSING: {
    messageKey: 'The route has no valid settlement fee point. Request a fresh quote.',
    action: 'refresh_quote',
  },
  TOKEN_TO_TOKEN_EXACT_OUTPUT_UNSUPPORTED: {
    messageKey:
      'Token-to-token routes do not support exact-output swaps. Switch back to entering the pay amount.',
    action: 'use_exact_input',
  },
  REGISTRY_HAS_NO_CODE: {
    messageKey: 'The RouteFi registry contract is unavailable. Try again later.',
    action: 'report_config',
  },
  UNAPPROVED_SETTLEMENT_BASE: {
    messageKey: 'The route uses an unapproved settlement token. Request a fresh quote.',
    action: 'refresh_quote',
  },
  INVALID_CANDIDATE_LIMIT: {
    messageKey: 'The quote configuration is invalid. Try again later.',
    action: 'report_config',
  },
  BAD_FEE_BPS: {
    messageKey: 'The contract fee configuration is invalid. Try again later.',
    action: 'report_config',
  },
  BAD_FEE: {
    messageKey: 'The contract fee configuration is invalid. Try again later.',
    action: 'report_config',
  },
  UNSUPPORTED_SWAP_PATH: {
    messageKey: 'The DEX rejected the swap path. Request a new route.',
    action: 'change_pair',
  },
  UNSUPPORTED_TOKEN_BEHAVIOR: {
    messageKey: 'The token transfer behavior is abnormal or restricted. The trade was cancelled.',
    action: 'change_pair',
  },
  VENUE_SWAP_DISABLED: {
    messageKey: 'The selected market has paused trading. Try again later.',
    action: 'refresh_quote',
  },
  BUY_NOT_ENABLED: {
    messageKey: 'Buying is disabled by this token contract.',
    action: 'change_pair',
  },
  SELL_NOT_ENABLED: {
    messageKey: 'Selling is disabled by this token contract.',
    action: 'change_pair',
  },
  BLOCK_COOLDOWN: {
    messageKey: 'This token enforces a trading cooldown. Wait a few blocks and try again.',
    action: 'retry_later',
  },
  BALANCE_ERROR: {
    messageKey: 'The token contract rejected the transfer because of its balance rules.',
    action: 'change_pair',
  },
  VENUE_QUOTE_DISABLED: {
    messageKey: 'The selected market has paused quoting. Try again later.',
    action: 'retry_later',
  },
  TRADING_NOT_ENABLED: {
    messageKey: 'The token transfer behavior is abnormal or restricted. The trade was cancelled.',
    action: 'change_pair',
  },
  TRADING_DISABLED: {
    messageKey: 'The token transfer behavior is abnormal or restricted. The trade was cancelled.',
    action: 'change_pair',
  },
  TOKEN_TRANSFER_FAILED: {
    messageKey: 'The token transfer failed. The token may restrict trading.',
    action: 'change_pair',
  },
  TOKEN_TRANSFER_FROM_FAILED: {
    messageKey: 'The input token could not be collected. Check the balance and allowance.',
    action: 'check_allowance',
  },
  TOKEN_ALLOWANCE_INSUFFICIENT: {
    messageKey: 'Allowance changed. Approve the token again.',
    action: 'check_allowance',
  },
  TOKEN_BALANCE_INSUFFICIENT: {
    messageKey: 'Insufficient token balance. Try again.',
    action: 'do_not_retry',
  },
  TOKEN_MAX_TX_EXCEEDED: {
    messageKey: 'The trade amount exceeds the contract limit. Reduce the amount.',
    action: 'do_not_retry',
  },
  TOKEN_MAX_WALLET_EXCEEDED: {
    messageKey: 'The token contract rejected the transfer because of its balance rules.',
    action: 'do_not_retry',
  },
  TOKEN_ADDRESS_BLOCKED: {
    messageKey: 'This address is blocked by the token contract.',
    action: 'change_pair',
  },
  ERC20_INVALID_ADDRESS: {
    messageKey: 'The token contract rejected the sender or receiver address.',
    action: 'do_not_retry',
  },
  ERC20_INVALID_APPROVAL_ADDRESS: {
    messageKey: 'The token contract rejected the approval account or spender.',
    action: 'do_not_retry',
  },
  SAFE_ERC20_FAILED_OPERATION: {
    messageKey: 'The token contract rejected the transfer without returning a standard ERC-20 result.',
    action: 'change_pair',
  },
} as const satisfies Record<string, ContractErrorSpec>;

const CUSTOM_ERROR_CODES: Record<string, string> = {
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
  BuyNotEnabled: 'BUY_NOT_ENABLED',
  SellNotEnabled: 'SELL_NOT_ENABLED',
  BlockCooldown: 'BLOCK_COOLDOWN',
  BalanceError: 'BALANCE_ERROR',
  TradingNotEnabled: 'TRADING_NOT_ENABLED',
  TradingDisabled: 'TRADING_DISABLED',
  TransferFailed: 'TOKEN_TRANSFER_FAILED',
  TransferFromFailed: 'TOKEN_TRANSFER_FROM_FAILED',
  InsufficientAllowance: 'TOKEN_ALLOWANCE_INSUFFICIENT',
  InsufficientBalance: 'TOKEN_BALANCE_INSUFFICIENT',
  MaxTxExceeded: 'TOKEN_MAX_TX_EXCEEDED',
  MaxWalletExceeded: 'TOKEN_MAX_WALLET_EXCEEDED',
  Blacklisted: 'TOKEN_ADDRESS_BLOCKED',
  BotAddress: 'TOKEN_ADDRESS_BLOCKED',
  SafeERC20FailedOperation: 'SAFE_ERC20_FAILED_OPERATION',
  PlanExecutionFailed: 'UNIFIED_V7_PLAN_EXECUTION_FAILED',
  CustomRouterDisabled: 'CUSTOM_ROUTER_DISABLED',
  VenueQuoteDisabled: 'VENUE_QUOTE_DISABLED',
  ERC20InsufficientAllowance: 'TOKEN_ALLOWANCE_INSUFFICIENT',
  ERC20InsufficientBalance: 'TOKEN_BALANCE_INSUFFICIENT',
  ERC20InvalidSender: 'ERC20_INVALID_ADDRESS',
  ERC20InvalidReceiver: 'ERC20_INVALID_ADDRESS',
  ERC20InvalidSpender: 'ERC20_INVALID_APPROVAL_ADDRESS',
  ERC20InvalidApprover: 'ERC20_INVALID_APPROVAL_ADDRESS',
};

const ERROR_CODE_ALIASES: Record<string, string> = {
  ZERO_AMOUNT: 'ZERO_AMOUNT_IN',
  ZEROAMOUNT: 'ZERO_AMOUNT_IN',
  EMPTYSETTLEMENTBASESET: 'EMPTY_SETTLEMENT_BASE_SET',
  TOOMANYROUTINGTOKENS: 'TOO_MANY_ROUTING_TOKENS',
  SETTLEMENTBASECANNOTBEDISABLED: 'SETTLEMENT_BASE_CANNOT_BE_DISABLED',
  TOKENHASNOCODE: 'TOKEN_HAS_NO_CODE',
  SETTLEMENTTOKENMANAGEDAUTOMATICALLY: 'SETTLEMENT_TOKEN_MANAGED_AUTOMATICALLY',
  TOOMANYADDITIONALROUTINGTOKENS: 'TOO_MANY_ADDITIONAL_ROUTING_TOKENS',
  INVALIDBASEBRIDGE: 'INVALID_BASE_BRIDGE',
  UNSUPPORTEDTHREEHOPEXACTOUTPUT: 'UNSUPPORTED_THREE_HOP_EXACT_OUTPUT',
  UNSUPPORTEDFEEMODE: 'FEE_MODE_UNSUPPORTED',
  FASTDISCOVERYNOTREADY: 'FAST_DISCOVERY_NOT_READY',
  INVALIDCANDIDATELIMIT: 'INVALID_CANDIDATE_LIMIT',
  NATIVETRANSFERFAILED: 'NATIVE_TRANSFER_FAILED',
  ZEROADDRESS: 'ZERO_ADDRESS',
  NONROUTINGINTERMEDIATE: 'NON_ROUTING_INTERMEDIATE',
  NONSETTLEMENTBASEBASEINTERMEDIATE: 'NON_SETTLEMENT_BASE_BASE_INTERMEDIATE',
  SETTLEMENTFEEPOINTMISSING: 'SETTLEMENT_FEE_POINT_MISSING',
  TOKENTOTOKENEXACTOUTPUTUNSUPPORTED: 'TOKEN_TO_TOKEN_EXACT_OUTPUT_UNSUPPORTED',
  REGISTRYHASNOCODE: 'REGISTRY_HAS_NO_CODE',
  UNAPPROVEDSETTLEMENTBASE: 'UNAPPROVED_SETTLEMENT_BASE',
  VENUESWAPDISABLED: 'VENUE_SWAP_DISABLED',
  UNSUPPORTEDTOKENBEHAVIOR: 'UNSUPPORTED_TOKEN_BEHAVIOR',
  UNSUPPORTEDSWAPPATH: 'UNSUPPORTED_SWAP_PATH',
  SAFE_ERC20_APPROVE_RESET: 'SAFE_ERC20_RESET',
  INSUFFICIENT_ADAPTER_OUTPUT: 'INSUFFICIENT_OUTPUT',
  INSUFFICIENT_QUOTED_OUTPUT: 'INSUFFICIENT_OUTPUT',
};

const ROUTE_ERROR_PATTERN =
  /^(?:EMPTY_ROUTE|TOO_MANY_LEGS|ROUTE_START_MISMATCH|ROUTE_END_MISMATCH|ROUTE_GAP|ROUTE_HASH_MISMATCH|POOL_HOP_SUM|POOL_HOPS_TOO_HIGH|BAD_POOL_HOPS|BAD_LEG_TOKEN|BAD_ADAPTER|BASE_BASE_SINGLE_HOP_ONLY|INFINITY_SINGLE_POOL_ONLY|UNIV4_SINGLE_POOL_ONLY|PROTOCOL_MISMATCH|BAD_PROTOCOL|BAD_VENUE_PROTOCOL|VENUE_QUOTE_DISABLED|VENUE_SWAP_DISABLED|POOL_DISABLED|POOL_SWAP_DISABLED|REGISTERED_DISABLED|V2_FACTORY_MISSING|V2_PAIR_NOT_FOUND|V2_POOL_MISMATCH|V2_FEE_MISMATCH|NO_PAIR|PAIR_MISMATCH|V2_PATH_LENGTH|V2_PATH_TOKEN|V3_PATH_LENGTH|V3_PATH_TOKEN|V3_PATH_FEE|PATH_LENGTH|PATH_TOKEN|PATH_FEE|FEE_MISMATCH|POOL_NOT_FOUND|BAD_POOL_ID|POOL_VENUE_MISMATCH|VENUE_MISMATCH|BAD_POOL_MANAGER|BAD_HOOK_DATA|REGISTERED_HOOK_DATA|REGISTERED_MISMATCH|TOKEN_MISMATCH|CURRENCY_ORDER|UNIV4_POOL_ADDRESS_UNUSED|UNIV4_ADAPTER_DATA|UNSUPPORTED_HOPS|UNSUPPORTED_ROUTE_SHAPE|BASE_MISMATCH|UNSUPPORTED_BRIDGE|UNSUPPORTED_PATH|UNSUPPORTED_THREE_HOP|INVALID_THREE_HOP|INVALID_BRIDGE|INVALID_PATH|BAD_PATH|BAD_HOP1|BAD_HOP2|INVALID_POOL|POOL_NOT_ALLOWED|INVALID_POOL_TYPE|INVALID_FEE_TIER|POOL_FEE_MISMATCH|POOL_TOKEN_MISMATCH|POOL_TOKEN0_MISMATCH|POOL_TOKEN1_MISMATCH|POOL_TOKENS_MISMATCH|NOT_POOL|POOL_NOT_CONTRACT|POOL_FACTORY_MISMATCH|BASE_NOT_ALLOWED|TOKEN_NOT_ALLOWED|TOKEN_NOT_ALLOWED_GLOBAL|PAIR_NOT_ALLOWED|TOKEN_NOT_REGISTERED|PAIR_NOT_CONFIGURED|INVALID_TOKEN_PAIR|OUT_TOKEN_MISMATCH|OUT_WETH_MISMATCH|INVALID_ROUTER|ROUTER_NOT_ALLOWED|ROUTER_NOT_CONTRACT|ROUTER_NOT_SET|INVALID_FACTORY|FACTORY_MISMATCH|INVALID_QUOTER|QUOTER_NOT_ALLOWED|QUOTER_NOT_CONTRACT|INVALID_FEE|ZERO_FEE|INVALID_FLAGS|NOT_ALLOWED|VENUE_DISABLED|VENUE_NOT_FOUND|VENUE_NOT_ALLOWED|VENUE_UNAVAILABLE|ADAPTER_DISABLED|ADAPTER_NOT_FOUND|ADAPTER_NOT_ALLOWED|ADAPTER_NOT_CONTRACT|INVALID_ADAPTER|ADAPTER_ROUTER_MISMATCH|ADAPTER_FACTORY_MISMATCH|ADAPTER_QUOTER_MISMATCH|ADAPTER_FEE_MISMATCH|FEE_MODE_MISMATCH|CUSTOM_ROUTER_NOT_SET|NO_V2_ADAPTER|NO_V3_ADAPTER|NO_INF_ADAPTER|NO_UNIV4_ADAPTER|UNIV4_DISABLED|UNIV4_QUOTER_NOT_SET|UNIV4_ROUTER_NOT_SET|UNIV4_ADAPTER_NOT_SET|UNIV4_MANAGER_MISMATCH|INVALID_INFINITY_CONFIG|INVALID_INFINITY_POOL|INF_POOL_DECODE_FAILED|INF_POOL_KEY_MISMATCH|INF_MANAGER_MISMATCH|INF_HOOKS_NOT_ALLOWED|INF_BAD_TICK_SPACING|INF_NO_LIQUIDITY|INF_UNSUPPORTED_POOL_TYPE|INF_POOL_ID_MISMATCH|INF_POOL_KEY_DECODE_FAILED|INF_EXACT_OUTPUT_UNSUPPORTED|INF_QUOTE_FAILED|INF_SWAP_FAILED|POOL_INITIALIZATION_FAILED|SWAP_FAILED|POOL_NOT_INITIALIZED|INVALID_TICK_SPACING|NO_LIQUIDITY|UNSUPPORTED_POOL_TYPE|POOL_ID_MISMATCH|HOOKS_NOT_ALLOWED|HOOKS_MISMATCH|HOOK_POLICY_REJECTED|POOL_KEY_DECODE_FAILED)$/;

const DELTA_ERROR_PATTERN =
  /^(?:BAD_INPUT_DELTA|BAD_OUTPUT_DELTA|BAD_BALANCE_DELTA|BAD_LEG_BALANCE_DELTA|BAD_RECIPIENT_DELTA|BAD_ADAPTER_DELTA|BAD_NATIVE_DELTA|ZERO_LEG_OUTPUT|BALANCE_DECREASED|BALANCE_OF_FAILED|OUTPUT_BALANCE_DECREASED|OUTPUT_BALANCEOF_FAILED|OUTPUT_DELTA_EXCEEDS_BALANCE|DELTA_OVERFLOW|UNEXPECTED_INPUT_DELTA|EXACT_OUTPUT_UNDERPAY|EXACT_OUTPUT_OVERPAY)$/;

const ADAPTER_PREFIX_PATTERN =
  /^(?:ONCHAIN_(?:V2_PAIR|SR02_V3|ALGEBRA|UNIV4|UNIV3|INF|V2|V3)):/i;
const HEX_DATA_PATTERN = /^0x[0-9a-fA-F]+$/;
const MAX_REASON_LENGTH = 240;

function collectValues(value: unknown, depth = 0, seen = new Set<object>()): unknown[] {
  if (depth > 7 || value == null) return [];
  if (typeof value !== 'object') return [value];
  if (seen.has(value)) return [];
  seen.add(value);

  const record = value as Record<string, unknown>;
  const priorityKeys = [
    'cause',
    'error',
    'originalError',
    'rpcError',
    'innerError',
    'data',
    'raw',
    'details',
    'shortMessage',
    'message',
    'reason',
    'errorName',
    'body',
  ];
  const values: unknown[] = [];
  for (const key of priorityKeys) {
    if (key in record) values.push(...collectValues(record[key], depth + 1, seen));
  }
  return values;
}

function decodeAsciiBytes32(value: string): string | undefined {
  if (!/^0x(?:[0-9a-fA-F]{2}){1,}$/.test(value)) return undefined;
  let result = '';
  for (let index = 2; index < value.length; index += 2) {
    const byte = Number.parseInt(value.slice(index, index + 2), 16);
    if (byte === 0) break;
    if (byte < 32 || byte > 126) return undefined;
    result += String.fromCharCode(byte);
  }
  return result || undefined;
}

function sanitizeReason(value: string): string | undefined {
  const compact = value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/https?:\/\/\S+/gi, '[RPC]')
    .trim();
  if (!compact || compact.length > MAX_REASON_LENGTH || HEX_DATA_PATTERN.test(compact)) {
    return undefined;
  }
  if (/^(?:error|(?:execution|transaction) reverted|revert(?:ed)?|vm execution (?:error|reverted))[.!]?$/i.test(compact)) {
    return undefined;
  }
  if (/^(?:version\s*:\s*)?(?:viem|wagmi)@[\w.-]+[.!]?$/i.test(compact)) return undefined;
  if (
    /request arguments|signed transaction|raw transaction|(?:^|\s)(?:from|to|data|input|calldata)\s*:\s*0x|0x[0-9a-f]{64,}/i.test(
      compact,
    )
  ) {
    return undefined;
  }
  return compact;
}

function getSpec(code: string): ContractErrorSpec | undefined {
  if (code in CONTRACT_ERROR_SPECS) {
    return CONTRACT_ERROR_SPECS[code as keyof typeof CONTRACT_ERROR_SPECS];
  }
  if (ROUTE_ERROR_PATTERN.test(code)) {
    return {
      messageKey: 'The trading route is outdated or unavailable. Request a fresh quote.',
      action: 'refresh_quote',
    };
  }
  if (DELTA_ERROR_PATTERN.test(code)) {
    return {
      messageKey: 'The token transfer behavior is abnormal or restricted. The trade was cancelled.',
      action: 'do_not_retry',
    };
  }
  return undefined;
}

function makeResolution(
  code: string,
  spec: ContractErrorSpec,
  rawReason?: string,
  selector?: `0x${string}`,
): RouteFiContractErrorResolution {
  return {
    code,
    message: t(spec.messageKey),
    action: spec.action,
    ...(rawReason ? { rawReason } : {}),
    ...(selector ? { selector } : {}),
  };
}

export function normalizeRouteFiContractReason(reason: string): string {
  const withoutPrefix = reason.trim().replace(ADAPTER_PREFIX_PATTERN, '');
  const normalized = withoutPrefix.replace(/[\s-]+/g, '_').toUpperCase();
  return ERROR_CODE_ALIASES[normalized] ?? normalized;
}

export function decodeRouteFiContractReason(reason?: string): string | undefined {
  if (!reason) return undefined;
  const trimmed = reason.trim();
  const hashed = HASHED_QUOTE_REASONS[trimmed.toLowerCase()];
  if (hashed) return hashed;

  const decodedAscii = decodeAsciiBytes32(trimmed);
  const candidate = decodedAscii ?? trimmed;
  if (HEX_DATA_PATTERN.test(candidate)) return undefined;
  const code = normalizeRouteFiContractReason(candidate);
  return getSpec(code) ? code : undefined;
}

function resolveKnownReason(reason: string): RouteFiContractErrorResolution | undefined {
  const sanitized = sanitizeReason(reason);
  if (!sanitized) return undefined;

  const pancakeReason = sanitized.toUpperCase();
  if (/INVALID OPCODE/i.test(sanitized)) {
    return {
      code: 'INVALID_OPCODE',
      message: t('The contract executed an invalid opcode and reverted.'),
      action: 'do_not_retry',
      rawReason: sanitized,
    };
  }
  if (/Pancake:\s*TRANSFER_FROM_FAILED/i.test(sanitized)) {
    return makeResolution(
      'SAFE_ERC20_TRANSFER_FROM',
      {
        messageKey:
          'The DEX could not pull the input token. The token allowance may be insufficient or the token may restrict transfers.',
        action: 'check_allowance',
      },
      sanitized,
    );
  }
  if (/Pancake:\s*TRANSFER_FAILED/i.test(sanitized)) {
    return makeResolution(
      'SAFE_ERC20_TRANSFER',
      {
        messageKey:
          'The transaction could not execute correctly. One of the tokens in the swap may have a problem. Try adjusting the slippage limit or swap amount.',
        action: 'change_pair',
      },
      sanitized,
    );
  }
  if (/^(?:with reason:\s*)?PGA:\s*NOTSTARTED$/i.test(sanitized)) {
    return makeResolution(
      'PGP_PAIR_NOT_STARTED',
      {
        messageKey: 'The selected pair has not started trading yet.',
        action: 'change_pair',
      },
      sanitized,
    );
  }
  if (/^(?:with reason:\s*)?PGA:\s*K$/i.test(sanitized)) {
    return makeResolution(
      'PGP_POOL_INVARIANT',
      CONTRACT_ERROR_SPECS.ZERO_RESERVES,
      sanitized,
    );
  }
  if (/INSUFFICIENT_OUTPUT_AMOUNT|TOO_LITTLE_RECEIVED/i.test(pancakeReason)) {
    return makeResolution('INSUFFICIENT_OUTPUT', CONTRACT_ERROR_SPECS.INSUFFICIENT_OUTPUT, sanitized);
  }
  if (/EXCESSIVE_INPUT_AMOUNT|TOO_MUCH_REQUESTED/i.test(pancakeReason)) {
    return makeResolution('MAX_AMOUNT_IN_EXCEEDED', CONTRACT_ERROR_SPECS.MAX_AMOUNT_IN_EXCEEDED, sanitized);
  }
  if (/INSUFFICIENT ALLOWANCE|ALLOWANCE EXCEEDED/i.test(pancakeReason)) {
    return makeResolution(
      'TOKEN_ALLOWANCE_INSUFFICIENT',
      CONTRACT_ERROR_SPECS.TOKEN_ALLOWANCE_INSUFFICIENT,
      sanitized,
    );
  }

  const withoutDexPrefix = sanitized.replace(/^(?:Pancake|UniswapV2Router):\s*/i, '');
  const decoded = decodeRouteFiContractReason(withoutDexPrefix);
  if (!decoded) return undefined;
  const spec = getSpec(decoded);
  return spec ? makeResolution(decoded, spec, sanitized) : undefined;
}

function decodeRevertData(value: string):
  | { errorName: string; args?: readonly unknown[]; data: Hex }
  | undefined {
  if (!HEX_DATA_PATTERN.test(value) || value.length < 10 || value.length % 2 !== 0) {
    return undefined;
  }
  try {
    const decoded = decodeErrorResult({ abi: CONTRACT_ERROR_ABI, data: value as Hex });
    return {
      errorName: decoded.errorName,
      args: decoded.args as readonly unknown[] | undefined,
      data: value as Hex,
    };
  } catch {
    return undefined;
  }
}

function findContextualRevertData(error: unknown): Hex | undefined {
  const walk = (value: unknown, context: boolean, depth: number, seen: Set<object>): Hex | undefined => {
    if (depth > 7 || value == null) return undefined;
    if (typeof value === 'string') {
      return context && HEX_DATA_PATTERN.test(value) && value.length >= 10
        ? (value as Hex)
        : undefined;
    }
    if (typeof value !== 'object' || seen.has(value)) return undefined;
    seen.add(value);

    const record = value as Record<string, unknown>;
    const isRevertContext =
      context ||
      [record.message, record.shortMessage, record.details].some(
        (text) => typeof text === 'string' && /revert|execution error|call exception/i.test(text),
      );
    for (const key of [
      'cause',
      'error',
      'originalError',
      'rpcError',
      'innerError',
      'data',
      'raw',
      'details',
      'body',
    ]) {
      if (!(key in record)) continue;
      const result = walk(record[key], isRevertContext || key === 'data', depth + 1, seen);
      if (result) return result;
    }
    return undefined;
  };

  return walk(error, false, 0, new Set<object>());
}

function formatPanicMessage(code: bigint | undefined): string {
  const panicCode = code == null ? 'unknown' : `0x${code.toString(16).padStart(2, '0')}`;
  switch (code) {
    case 0x01n:
      return t('The contract failed an internal assertion (Panic {{code}}).', { code: panicCode });
    case 0x11n:
      return t('The contract encountered an arithmetic overflow or underflow (Panic {{code}}).', {
        code: panicCode,
      });
    case 0x12n:
      return t('The contract attempted to divide by zero (Panic {{code}}).', { code: panicCode });
    case 0x21n:
      return t('The contract converted an invalid value to an enum (Panic {{code}}).', {
        code: panicCode,
      });
    case 0x22n:
      return t('The contract encountered invalid encoded storage data (Panic {{code}}).', {
        code: panicCode,
      });
    case 0x31n:
      return t('The contract attempted to remove an item from an empty array (Panic {{code}}).', {
        code: panicCode,
      });
    case 0x32n:
      return t('The contract accessed an array outside its bounds (Panic {{code}}).', {
        code: panicCode,
      });
    case 0x41n:
      return t('The contract could not allocate the requested memory (Panic {{code}}).', {
        code: panicCode,
      });
    case 0x51n:
      return t('The contract called an uninitialized internal function (Panic {{code}}).', {
        code: panicCode,
      });
    default:
      return t('The contract triggered a Solidity panic ({{code}}).', { code: panicCode });
  }
}

function resolveDecodedError(
  errorName: string,
  args: readonly unknown[] | undefined,
  data?: Hex,
): RouteFiContractErrorResolution | undefined {
  if (errorName === 'Error') {
    const reason = typeof args?.[0] === 'string' ? args[0] : undefined;
    const known = reason ? resolveKnownReason(reason) : undefined;
    if (known) return data ? { ...known, selector: data.slice(0, 10) as `0x${string}` } : known;
    const safeReason = reason ? sanitizeReason(reason) : undefined;
    if (!safeReason) return undefined;
    return {
      code: 'CONTRACT_REVERT',
      message: t('Contract execution reverted: {{reason}}', { reason: safeReason }),
      action: 'do_not_retry',
      rawReason: safeReason,
      ...(data ? { selector: data.slice(0, 10) as `0x${string}` } : {}),
    };
  }

  if (errorName === 'Panic') {
    const panicValue = typeof args?.[0] === 'bigint' ? args[0] : undefined;
    const panicCode = panicValue == null ? 'unknown' : `0x${panicValue.toString(16).padStart(2, '0')}`;
    return {
      code: `PANIC_${panicCode}`,
      message: formatPanicMessage(panicValue),
      action: 'do_not_retry',
      ...(data ? { selector: data.slice(0, 10) as `0x${string}` } : {}),
    };
  }

  if (errorName === 'PlanExecutionFailed') {
    const failureSelector = typeof args?.[0] === 'string' ? args[0] : 'unknown';
    const failureHash = typeof args?.[1] === 'string' ? args[1] : 'unknown';
    return {
      code: 'UNIFIED_V7_PLAN_EXECUTION_FAILED',
      message: t(
        'Unified V7 returned PlanExecutionFailed (inner selector {{selector}}, failure hash {{hash}}).',
        { selector: failureSelector, hash: failureHash },
      ),
      action: 'do_not_retry',
      ...(data ? { selector: data.slice(0, 10) as `0x${string}` } : {}),
    };
  }

  const code = CUSTOM_ERROR_CODES[errorName];
  if (!code) return undefined;
  const spec = getSpec(code);
  return spec
    ? makeResolution(code, spec, errorName, data?.slice(0, 10) as `0x${string}` | undefined)
    : undefined;
}

export function resolveRouteFiContractError(
  errorOrReason: unknown,
): RouteFiContractErrorResolution | undefined {
  if (typeof errorOrReason === 'string') {
    const decodedData = decodeRevertData(errorOrReason);
    if (decodedData) {
      return resolveDecodedError(decodedData.errorName, decodedData.args, decodedData.data);
    }
    const known = resolveKnownReason(errorOrReason);
    if (known) return known;
    const reasonMatch = errorOrReason.match(
      /(?:execution reverted|reverted with reason string|reason)[:\s]+["']?([^"'|;]+)/i,
    );
    if (!reasonMatch?.[1] || /^without (?:a )?reason(?: string)?\.?$/i.test(reasonMatch[1].trim())) {
      return undefined;
    }
    const nestedKnown = resolveKnownReason(reasonMatch[1]);
    if (nestedKnown) return nestedKnown;
    const safeReason = sanitizeReason(reasonMatch[1]);
    return safeReason
      ? {
          code: 'CONTRACT_REVERT',
          message: t('Contract execution reverted: {{reason}}', { reason: safeReason }),
          action: 'do_not_retry',
          rawReason: safeReason,
        }
      : undefined;
  }

  const values = collectValues(errorOrReason);

  for (const value of values) {
    if (typeof value !== 'string') continue;
    const decodedData = decodeRevertData(value);
    if (!decodedData) continue;
    const resolution = resolveDecodedError(decodedData.errorName, decodedData.args, decodedData.data);
    if (resolution) return resolution;
  }

  for (const value of values) {
    if (typeof value !== 'string') continue;
    if (value in CUSTOM_ERROR_CODES) {
      const resolution = resolveDecodedError(value, undefined);
      if (resolution) return resolution;
    }
  }

  const combinedText = values.filter((value): value is string => typeof value === 'string').join(' | ');
  const reasonMatch = combinedText.match(
    /(?:execution reverted|reverted with reason string|reason)[:\s]+["']?([^"'|;]+)/i,
  );
  if (reasonMatch?.[1]) {
    if (/^without (?:a )?reason(?: string)?\.?$/i.test(reasonMatch[1].trim())) {
      return undefined;
    }
    const known = resolveKnownReason(reasonMatch[1]);
    if (known) return known;
    const safeReason = sanitizeReason(reasonMatch[1]);
    if (safeReason) {
      return {
        code: 'CONTRACT_REVERT',
        message: t('Contract execution reverted: {{reason}}', { reason: safeReason }),
        action: 'do_not_retry',
        rawReason: safeReason,
      };
    }
  }

  for (const value of values) {
    if (typeof value !== 'string') continue;
    const known = resolveKnownReason(value);
    if (known) return known;
  }

  const revertData = findContextualRevertData(errorOrReason);
  if (revertData && revertData.length >= 10) {
    const selector = revertData.slice(0, 10) as `0x${string}`;
    return {
      code: 'UNKNOWN_CUSTOM_ERROR',
      message: t('The contract reverted with an unknown custom error (selector {{selector}}).', {
        selector,
      }),
      action: 'do_not_retry',
      selector,
    };
  }

  return undefined;
}

export function formatRouteFiContractError(errorOrReason: unknown): string | undefined {
  return resolveRouteFiContractError(errorOrReason)?.message;
}
