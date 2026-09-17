export const STANDARD_ERROR_ABI = [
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

export const TOKEN_CUSTOM_ERROR_ABI = [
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

export const ERC6093_ERROR_ABI = [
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

export const INVALID_QUOTE_MESSAGE = 'The final quote is invalid. Request a fresh quote.';

export const NO_ROUTE_MESSAGE = 'No available trading route for this pair.';

export const QUOTE_FAILED_MESSAGE = 'The current route quote failed. Request a fresh quote.';

export const UNSUPPORTED_ROUTE_MESSAGE = 'The current trading route is not supported. Request a new route.';

export const INSUFFICIENT_EXACT_OUTPUT_MESSAGE = 'The route cannot provide the requested output amount. Reduce it or refresh the quote.';

export const RESTRICTED_TRANSFER_MESSAGE = 'The token transfer behavior is abnormal or restricted. The trade was cancelled.';

export const ERROR_CODE_ALIASES: Record<string, string> = {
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

export const ROUTE_ERROR_PATTERN =
  /^(?:EMPTY_ROUTE|TOO_MANY_LEGS|ROUTE_START_MISMATCH|ROUTE_END_MISMATCH|ROUTE_GAP|ROUTE_HASH_MISMATCH|POOL_HOP_SUM|POOL_HOPS_TOO_HIGH|BAD_POOL_HOPS|BAD_LEG_TOKEN|BAD_ADAPTER|BASE_BASE_SINGLE_HOP_ONLY|INFINITY_SINGLE_POOL_ONLY|UNIV4_SINGLE_POOL_ONLY|PROTOCOL_MISMATCH|BAD_PROTOCOL|BAD_VENUE_PROTOCOL|VENUE_QUOTE_DISABLED|VENUE_SWAP_DISABLED|POOL_DISABLED|POOL_SWAP_DISABLED|REGISTERED_DISABLED|V2_FACTORY_MISSING|V2_PAIR_NOT_FOUND|V2_POOL_MISMATCH|V2_FEE_MISMATCH|NO_PAIR|PAIR_MISMATCH|V2_PATH_LENGTH|V2_PATH_TOKEN|V3_PATH_LENGTH|V3_PATH_TOKEN|V3_PATH_FEE|PATH_LENGTH|PATH_TOKEN|PATH_FEE|FEE_MISMATCH|POOL_NOT_FOUND|BAD_POOL_ID|POOL_VENUE_MISMATCH|VENUE_MISMATCH|BAD_POOL_MANAGER|BAD_HOOK_DATA|REGISTERED_HOOK_DATA|REGISTERED_MISMATCH|TOKEN_MISMATCH|CURRENCY_ORDER|UNIV4_POOL_ADDRESS_UNUSED|UNIV4_ADAPTER_DATA|UNSUPPORTED_HOPS|UNSUPPORTED_ROUTE_SHAPE|BASE_MISMATCH|UNSUPPORTED_BRIDGE|UNSUPPORTED_PATH|UNSUPPORTED_THREE_HOP|INVALID_THREE_HOP|INVALID_BRIDGE|INVALID_PATH|BAD_PATH|BAD_HOP1|BAD_HOP2|INVALID_POOL|POOL_NOT_ALLOWED|INVALID_POOL_TYPE|INVALID_FEE_TIER|POOL_FEE_MISMATCH|POOL_TOKEN_MISMATCH|POOL_TOKEN0_MISMATCH|POOL_TOKEN1_MISMATCH|POOL_TOKENS_MISMATCH|NOT_POOL|POOL_NOT_CONTRACT|POOL_FACTORY_MISMATCH|BASE_NOT_ALLOWED|TOKEN_NOT_ALLOWED|TOKEN_NOT_ALLOWED_GLOBAL|PAIR_NOT_ALLOWED|TOKEN_NOT_REGISTERED|PAIR_NOT_CONFIGURED|INVALID_TOKEN_PAIR|OUT_TOKEN_MISMATCH|OUT_WETH_MISMATCH|INVALID_ROUTER|ROUTER_NOT_ALLOWED|ROUTER_NOT_CONTRACT|ROUTER_NOT_SET|INVALID_FACTORY|FACTORY_MISMATCH|INVALID_QUOTER|QUOTER_NOT_ALLOWED|QUOTER_NOT_CONTRACT|INVALID_FEE|ZERO_FEE|INVALID_FLAGS|NOT_ALLOWED|VENUE_DISABLED|VENUE_NOT_FOUND|VENUE_NOT_ALLOWED|VENUE_UNAVAILABLE|ADAPTER_DISABLED|ADAPTER_NOT_FOUND|ADAPTER_NOT_ALLOWED|ADAPTER_NOT_CONTRACT|INVALID_ADAPTER|ADAPTER_ROUTER_MISMATCH|ADAPTER_FACTORY_MISMATCH|ADAPTER_QUOTER_MISMATCH|ADAPTER_FEE_MISMATCH|FEE_MODE_MISMATCH|CUSTOM_ROUTER_NOT_SET|NO_V2_ADAPTER|NO_V3_ADAPTER|NO_INF_ADAPTER|NO_UNIV4_ADAPTER|UNIV4_DISABLED|UNIV4_QUOTER_NOT_SET|UNIV4_ROUTER_NOT_SET|UNIV4_ADAPTER_NOT_SET|UNIV4_MANAGER_MISMATCH|INVALID_INFINITY_CONFIG|INVALID_INFINITY_POOL|INF_POOL_DECODE_FAILED|INF_POOL_KEY_MISMATCH|INF_MANAGER_MISMATCH|INF_HOOKS_NOT_ALLOWED|INF_BAD_TICK_SPACING|INF_NO_LIQUIDITY|INF_UNSUPPORTED_POOL_TYPE|INF_POOL_ID_MISMATCH|INF_POOL_KEY_DECODE_FAILED|INF_EXACT_OUTPUT_UNSUPPORTED|INF_QUOTE_FAILED|INF_SWAP_FAILED|POOL_INITIALIZATION_FAILED|SWAP_FAILED|POOL_NOT_INITIALIZED|INVALID_TICK_SPACING|NO_LIQUIDITY|UNSUPPORTED_POOL_TYPE|POOL_ID_MISMATCH|HOOKS_NOT_ALLOWED|HOOKS_MISMATCH|HOOK_POLICY_REJECTED|POOL_KEY_DECODE_FAILED)$/;

export const DELTA_ERROR_PATTERN =
  /^(?:BAD_INPUT_DELTA|BAD_OUTPUT_DELTA|BAD_BALANCE_DELTA|BAD_LEG_BALANCE_DELTA|BAD_RECIPIENT_DELTA|BAD_ADAPTER_DELTA|BAD_NATIVE_DELTA|ZERO_LEG_OUTPUT|BALANCE_DECREASED|BALANCE_OF_FAILED|OUTPUT_BALANCE_DECREASED|OUTPUT_BALANCEOF_FAILED|OUTPUT_DELTA_EXCEEDS_BALANCE|DELTA_OVERFLOW|UNEXPECTED_INPUT_DELTA|EXACT_OUTPUT_UNDERPAY|EXACT_OUTPUT_OVERPAY)$/;

export const ADAPTER_PREFIX_PATTERN =
  /^(?:(?:ONCHAIN_(?:V2_PAIR|SR02_V3|ALGEBRA|UNIV4|UNIV3|INF|V2|V3))|INTERNAL):/i;

export const COMMON_ERROR_MESSAGES: Record<string, string> = {
  BAD_REQUEST: INVALID_QUOTE_MESSAGE,
  NO_ROUTE: 'No usable liquidity is available.',
  NO_EXECUTABLE_ROUTE: NO_ROUTE_MESSAGE,
  SEARCH_BUDGET_EXHAUSTED: 'Quote failed. Try again later.',
  PLAN_STALE: 'The quoted route is invalid or outdated. Request a fresh quote.',
  FIXED_LEG_FAILED: 'The trading route is outdated or unavailable. Request a fresh quote.',
  ZERO_RESERVES: 'The selected route no longer has enough liquidity. Request a fresh quote.',
  QUOTE_FAILED: QUOTE_FAILED_MESSAGE,
  SMALL_POOL: 'The selected pool is too small for this quote. Request a fresh route.',
  INPUT_REQUOTE_FAILED: 'Price changed. Request a fresh quote.',
  NATIVE_LANE_PAUSED: 'The native token trading lane is paused. Try again later.',
  UNSUPPORTED_EXACT_OUTPUT_PROTOCOL: 'This route does not support exact-output swaps. Switch back to entering the pay amount.',
  PROVEN_BELOW_FLOOR: QUOTE_FAILED_MESSAGE,
  ZERO_MIN_OUT: INVALID_QUOTE_MESSAGE,
  ZERO_REQUESTED_OUT: 'Enter an amount greater than zero.',
  ZERO_MAX_AMOUNT_IN: INVALID_QUOTE_MESSAGE,
  SAME_TOKEN: 'Select two different tokens.',
  ZERO_RECIPIENT: 'The recipient address is invalid.',
  BAD_SLIPPAGE: 'The slippage setting is invalid. Review the trade settings.',
  BAD_MSG_VALUE: 'The native token amount attached to the transaction does not match the swap.',
  UNEXPECTED_MSG_VALUE: 'The native token amount attached to the transaction does not match the swap.',
  AMOUNT_TOO_LARGE: 'The trade amount exceeds the contract limit. Reduce the amount.',
  DEADLINE_TOO_LARGE: 'The trade deadline is invalid. Request a fresh quote.',
  EXPIRED: 'The swap deadline expired. Request a fresh quote.',
  REQUOTE_BELOW_MIN_OUT: 'Price changed. Request a fresh quote.',
  INSUFFICIENT_OUTPUT: 'The actual output is below the protected minimum. Increase slippage appropriately or request a fresh quote.',
  REQUESTED_AMOUNT_OUT_NOT_MET: INSUFFICIENT_EXACT_OUTPUT_MESSAGE,
  MAX_AMOUNT_IN_EXCEEDED: 'The required input now exceeds the quoted maximum. Request a fresh quote.',
  ZERO_REQUIRED_IN: INVALID_QUOTE_MESSAGE,
  TOKEN_TO_TOKEN_NOT_ALLOWED: 'At least one side of the trading pair must be a common token.',
  TOKEN_BLOCKED: 'This token is currently blocked from trading.',
  BAD_CHILD_HINT: INVALID_QUOTE_MESSAGE,
  CHILD_HINT_BUDGET: INVALID_QUOTE_MESSAGE,
  CHILD_ROUTER_UNAPPROVED: UNSUPPORTED_ROUTE_MESSAGE,
  CHILD_PAIR_MISSING: NO_ROUTE_MESSAGE,
  CHILD_SPECIAL_OPERATOR_REQUIRED: UNSUPPORTED_ROUTE_MESSAGE,
  NO_CHILD_ROUTE: NO_ROUTE_MESSAGE,
  NO_INTERNAL_EXACT_OUT: INSUFFICIENT_EXACT_OUTPUT_MESSAGE,
  INTERNAL_QUOTE_FAILED: QUOTE_FAILED_MESSAGE,
  INTERNAL_EXACT_OUT: INSUFFICIENT_EXACT_OUTPUT_MESSAGE,
  BASE_BASE_DISABLED: 'Direct trading between these common tokens is currently unavailable.',
  EXACT_OUTPUT_NOT_ALLOWED: 'This token does not support exact-output swaps. Switch to entering the pay amount.',
  TAX_TOO_HIGH: 'The token transfer fee exceeds the safety limit. The trade was cancelled.',
  NO_INPUT_RECEIVED: 'The contract did not receive the input token. Check the balance, allowance, and token restrictions.',
  SAFE_ERC20_TRANSFER_FROM: 'The input token could not be collected. Check the balance and allowance.',
  SAFE_ERC20_TRANSFER: 'The token transfer failed. The token may restrict trading.',
  SAFE_ERC20_APPROVE: 'Token approval failed. This token may be incompatible with the route.',
  SAFE_ERC20_RESET: 'Token approval failed. This token may be incompatible with the route.',
  PAUSED: 'Trading is temporarily paused for maintenance. Try again later.',
  REENTRANCY: 'A trade is already being processed. Do not submit it again.',
  BASE_BRIDGE_NOT_CONFIGURED: 'The intermediate-token route is not configured. Choose another route.',
  ONLY_EXECUTOR: 'The trade called an invalid contract entry point. Try again later.',
  BAD_FEE_BPS: 'The contract fee configuration is invalid. Try again later.',
  BAD_FEE: 'The contract fee configuration is invalid. Try again later.',
  BUY_NOT_ENABLED: 'Buying is disabled by this token contract.',
  SELL_NOT_ENABLED: 'Selling is disabled by this token contract.',
  BLOCK_COOLDOWN: 'This token enforces a trading cooldown. Wait a few blocks and try again.',
  BALANCE_ERROR: 'The token contract rejected the transfer because of its balance rules.',
  TRADING_NOT_ENABLED: RESTRICTED_TRANSFER_MESSAGE,
  TRADING_DISABLED: RESTRICTED_TRANSFER_MESSAGE,
  TOKEN_TRANSFER_FAILED: 'The token transfer failed. The token may restrict trading.',
  TOKEN_TRANSFER_FROM_FAILED: 'The input token could not be collected. Check the balance and allowance.',
  TOKEN_ALLOWANCE_INSUFFICIENT: 'Allowance changed. Approve the token again.',
  TOKEN_BALANCE_INSUFFICIENT: 'Insufficient token balance. Try again.',
  TOKEN_MAX_TX_EXCEEDED: 'The trade amount exceeds the contract limit. Reduce the amount.',
  TOKEN_MAX_WALLET_EXCEEDED: 'The token contract rejected the transfer because of its balance rules.',
  TOKEN_ADDRESS_BLOCKED: 'This address is blocked by the token contract.',
  ERC20_INVALID_ADDRESS: 'The token contract rejected the sender or receiver address.',
  ERC20_INVALID_APPROVAL_ADDRESS: 'The token contract rejected the approval account or spender.',
  SAFE_ERC20_FAILED_OPERATION: 'The token contract rejected the transfer without returning a standard ERC-20 result.',
};

export const COMMON_CUSTOM_ERROR_CODES: Record<string, string> = {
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
  ERC20InsufficientAllowance: 'TOKEN_ALLOWANCE_INSUFFICIENT',
  ERC20InsufficientBalance: 'TOKEN_BALANCE_INSUFFICIENT',
  ERC20InvalidSender: 'ERC20_INVALID_ADDRESS',
  ERC20InvalidReceiver: 'ERC20_INVALID_ADDRESS',
  ERC20InvalidSpender: 'ERC20_INVALID_APPROVAL_ADDRESS',
  ERC20InvalidApprover: 'ERC20_INVALID_APPROVAL_ADDRESS',
};
