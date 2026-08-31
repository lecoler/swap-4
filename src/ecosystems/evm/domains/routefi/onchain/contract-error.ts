import { decodeErrorResult, type Hex } from 'viem';

import { t } from '../../../../../shared/i18n';

export interface RouteFiContractErrorResolution {
  code?: string
  message: string
  rawReason?: string
  selector?: `0x${string}`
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
  { type: 'error', name: 'DependencyHasNoCode', inputs: [] },
  { type: 'error', name: 'InputLimitExceeded', inputs: [] },
  { type: 'error', name: 'InvalidPlan', inputs: [] },
  { type: 'error', name: 'NativeRefundFailed', inputs: [] },
  { type: 'error', name: 'OnlySelf', inputs: [] },
  {
    type: 'error',
    name: 'PlanExecutionFailed',
    inputs: [
      { name: 'failureSelector', type: 'bytes4' },
      { name: 'failureHash', type: 'bytes32' },
    ],
  },
  { type: 'error', name: 'PlanRequoteFailed', inputs: [] },
  { type: 'error', name: 'UnsupportedSelector', inputs: [] },
  { type: 'error', name: 'ZeroDependency', inputs: [] },
] as const;

const UNIFIED_V7_FAILURE_SELECTORS = {
  '0x76dbb578': {
    name: 'PlanRequoteFailed',
    message: () => t('The submitted fixed route could not be requoted.'),
  },
  '0x6e3a6693': {
    name: 'InputLimitExceeded',
    message: () => t('The live required input for Exact Output exceeds userMaxAmountIn, or an internal parameter is invalid.'),
  },
  '0xf363b677': {
    name: 'InvalidBundle',
    message: () => t('An internal request, payer, route, recipient, or minOut parameter is invalid.'),
  },
  '0xbd28e889': {
    name: 'UnexpectedMsgValue',
    message: () => t('An ERC-20 input included BNB, or the native value does not match internal execution.'),
  },
  '0x2186f904': {
    name: 'FeeNotCharged',
    message: () => t('The plan requires a fee, but execution did not produce a valid settlement fee.'),
  },
  '0xf4b3b1bc': {
    name: 'NativeTransferFailed',
    message: () => t('The native BNB output could not be sent to the recipient.'),
  },
  '0xbb2875c3': {
    name: 'InsufficientOutput',
    message: () => t('The actual received amount is below userMinOut or the Exact Output target.'),
  },
  '0xe4815db6': {
    name: 'InsufficientSettledFee',
    message: () => t("The actual settled fee is below the plan's protected amount."),
  },
  '0xe5504214': {
    name: 'DirectCallForbidden',
    message: () => t('An execution module was called directly instead of through Executor.'),
  },
  '0x08c379a0': {
    name: 'Error(string)',
    message: () => t('A token, pool, adapter, router, Permit2, or internal-market protocol reverted with a string error.'),
  },
  '0x4e487b71': {
    name: 'Panic(uint256)',
    message: () => t('A Solidity panic occurred, such as an arithmetic, array, or assertion error.'),
  },
  '0x00000000': {
    name: 'EmptyRevertOrInternalOutOfGas',
    message: () => t('A downstream call reverted without data, returned fewer than four bytes, or ran out of internal attempt gas.'),
  },
};

const FOURMEME_SELL_ALLOWANCE_FAILURE_HASH =
  '0x00efb924db4de2e50a329173ebfb1d5a48772698a54b31ff1dda3de9b2092aab';

function resolveUnifiedV7PlanFailureMessage(failureSelector: string): string | undefined {
  const selector = failureSelector.toLowerCase();
  if (selector === '0x08c379a0') {
    return t('The trade could not be executed correctly. One of the swapped tokens may have an issue. Try adjusting the slippage limit or swap amount.');
  }
  if (selector === '0xbb2875c3') {
    return t('The actual received amount is below the minimum protected amount. Increase the slippage appropriately or request a fresh quote and try again.');
  }
  return undefined;
}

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

const UNIFIED_V7_QUOTE_REASON_MESSAGES = {
  BAD_REQUEST: 'The request parameters, explicit route, cached plan, or call mode are invalid.',
  TOKEN_BLOCKED: 'The input or output token is blocked by TokenSafetyRegistry.',
  NO_EXECUTABLE_ROUTE: 'The successful on-chain search did not produce an executable route.',
  SEARCH_BUDGET_EXHAUSTED: 'The candidate search reached the contract budget limit.',
  PLAN_STALE: 'The cached plan no longer matches the request, route, Registry identity, or structure.',
  FIXED_LEG_FAILED: 'At least one fixed pool in the cached plan cannot currently be quoted.',
  SMALL_POOL: 'The fixed route was rejected during live requoting because its pool is too small or lacks depth.',
  INPUT_REQUOTE_FAILED: 'After solving Exact Output, Exact Input validation of the same fixed route failed.',
  INSUFFICIENT_OUTPUT: 'The fixed route cannot satisfy the Exact Output target.',
  BAD_CHILD_HINT: 'The child-token hint has an invalid child, base, duplicate entry, or endpoint relationship.',
  CHILD_HINT_BUDGET: 'The number of child hints or base combinations exceeds the limit.',
  CHILD_ROUTER_UNAPPROVED: 'The child router, factory, or WBNB identity is not approved by the deployment.',
  CHILD_PAIR_MISSING: 'factory.getPair(child, base) returned the zero address, had no code, or failed.',
  CHILD_SPECIAL_OPERATOR_REQUIRED: 'This child token requires a special operator and cannot be executed safely through the generic child route.',
  NO_CHILD_ROUTE: 'The valid hints did not produce an executable child route.',
  NO_INTERNAL_EXACT_OUT: 'The current explicit internal route cannot satisfy Exact Output.',
  INTERNAL_QUOTE_FAILED: 'The internal market quote or helper call failed or returned zero.',
  INTERNAL_EXACT_OUT: 'Solving internal-market Exact Output failed, or the platform state does not support the target.',
} as const satisfies Record<string, string>;

const CONTRACT_ERROR_MESSAGES = {
  BAD_REQUEST: 'The final quote is invalid. Request a fresh quote.',
  NO_ROUTE: 'No usable liquidity is available.',
  NO_EXECUTABLE_ROUTE: 'No available trading route for this pair.',
  SEARCH_BUDGET_EXHAUSTED: 'Quote failed. Try again later.',
  PLAN_STALE: 'The quoted route is invalid or outdated. Request a fresh quote.',
  FIXED_LEG_FAILED: 'The trading route is outdated or unavailable. Request a fresh quote.',
  ZERO_RESERVES: 'The selected route no longer has enough liquidity. Request a fresh quote.',
  QUOTE_FAILED: 'The current route quote failed. Request a fresh quote.',
  SMALL_POOL: 'The selected pool is too small for this quote. Request a fresh route.',
  INPUT_REQUOTE_FAILED: 'Price changed. Request a fresh quote.',
  CUSTOM_ROUTER_DISABLED: 'The current trading route is not supported. Request a new route.',
  NATIVE_LANE_PAUSED: 'The BNB trading lane is paused. Try again later.',
  UNSUPPORTED_EXACT_OUTPUT_PROTOCOL: 'This route does not support exact-output swaps. Switch back to entering the pay amount.',
  PROVEN_BELOW_FLOOR: 'The current route quote failed. Request a fresh quote.',
  ZERO_AMOUNT_IN: 'Enter an amount greater than zero.',
  ZERO_MIN_OUT: 'The final quote is invalid. Request a fresh quote.',
  ZERO_REQUESTED_OUT: 'Enter an amount greater than zero.',
  ZERO_MAX_AMOUNT_IN: 'The final quote is invalid. Request a fresh quote.',
  SAME_TOKEN: 'Select two different tokens.',
  ZERO_RECIPIENT: 'The recipient address is invalid.',
  BAD_SLIPPAGE: 'The slippage setting is invalid. Review the trade settings.',
  BAD_MSG_VALUE: 'The BNB value attached to the transaction does not match the swap.',
  UNEXPECTED_MSG_VALUE: 'The BNB value attached to the transaction does not match the swap.',
  AMOUNT_TOO_LARGE: 'The trade amount exceeds the contract limit. Reduce the amount.',
  DEADLINE_TOO_LARGE: 'The trade deadline is invalid. Request a fresh quote.',
  EXPIRED: 'The swap deadline expired. Request a fresh quote.',
  REQUOTE_BELOW_MIN_OUT: 'Price changed. Request a fresh quote.',
  INSUFFICIENT_OUTPUT: 'The actual output is below the protected minimum. Increase slippage appropriately or request a fresh quote.',
  REQUESTED_AMOUNT_OUT_NOT_MET: 'The route cannot provide the requested output amount. Reduce it or refresh the quote.',
  MAX_AMOUNT_IN_EXCEEDED: 'The required input now exceeds the quoted maximum. Request a fresh quote.',
  ZERO_REQUIRED_IN: 'The final quote is invalid. Request a fresh quote.',
  TOKEN_TO_TOKEN_NOT_ALLOWED: 'At least one side of the trading pair must be a common token.',
  TOKEN_BLOCKED: 'This token is currently blocked from trading.',
  BAD_CHILD_HINT: 'The final quote is invalid. Request a fresh quote.',
  CHILD_HINT_BUDGET: 'The final quote is invalid. Request a fresh quote.',
  CHILD_ROUTER_UNAPPROVED: 'The current trading route is not supported. Request a new route.',
  CHILD_PAIR_MISSING: 'No available trading route for this pair.',
  CHILD_SPECIAL_OPERATOR_REQUIRED: 'The current trading route is not supported. Request a new route.',
  NO_CHILD_ROUTE: 'No available trading route for this pair.',
  NO_INTERNAL_EXACT_OUT: 'The route cannot provide the requested output amount. Reduce it or refresh the quote.',
  INTERNAL_QUOTE_FAILED: 'The current route quote failed. Request a fresh quote.',
  INTERNAL_EXACT_OUT: 'The route cannot provide the requested output amount. Reduce it or refresh the quote.',
  BASE_BASE_DISABLED: 'Direct trading between these common tokens is currently unavailable.',
  EXACT_OUTPUT_NOT_ALLOWED: 'This token does not support exact-output swaps. Switch to entering the pay amount.',
  UNSUPPORTED_THREE_HOP_EXACT_OUTPUT: 'Three-hop routes do not support exact-output swaps. Switch to entering the pay amount.',
  TAX_TOO_HIGH: 'The token transfer fee exceeds the safety limit. The trade was cancelled.',
  NO_INPUT_RECEIVED: 'The contract did not receive the input token. Check the balance, allowance, and token restrictions.',
  SAFE_ERC20_TRANSFER_FROM: 'The input token could not be collected. Check the balance and allowance.',
  SAFE_ERC20_TRANSFER: 'The token transfer failed. The token may restrict trading.',
  SAFE_ERC20_APPROVE: 'Token approval failed. This token may be incompatible with the route.',
  SAFE_ERC20_RESET: 'Token approval failed. This token may be incompatible with the route.',
  PAUSED: 'Trading is temporarily paused for maintenance. Try again later.',
  REENTRANCY: 'A trade is already being processed. Do not submit it again.',
  FAST_DISCOVERY_NOT_READY: 'The quote service is not ready. Try again shortly.',
  FEE_MODE_UNSUPPORTED: 'The current fee mode is not supported. Refresh the quote.',
  INVALID_BASE_BRIDGE: 'The intermediate-token route is invalid. Request a fresh quote.',
  BASE_BRIDGE_NOT_CONFIGURED: 'The intermediate-token route is not configured. Choose another route.',
  NATIVE_TRANSFER_FAILED: 'The BNB transfer failed. Check the recipient and try again.',
  ONLY_EXECUTOR: 'The trade called an invalid contract entry point. Try again later.',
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
  BAD_FEE_BPS: 'The contract fee configuration is invalid. Try again later.',
  BAD_FEE: 'The contract fee configuration is invalid. Try again later.',
  UNSUPPORTED_SWAP_PATH: 'The DEX rejected the swap path. Request a new route.',
  UNSUPPORTED_TOKEN_BEHAVIOR: 'The token transfer behavior is abnormal or restricted. The trade was cancelled.',
  VENUE_SWAP_DISABLED: 'The selected market has paused trading. Try again later.',
  BUY_NOT_ENABLED: 'Buying is disabled by this token contract.',
  SELL_NOT_ENABLED: 'Selling is disabled by this token contract.',
  BLOCK_COOLDOWN: 'This token enforces a trading cooldown. Wait a few blocks and try again.',
  BALANCE_ERROR: 'The token contract rejected the transfer because of its balance rules.',
  VENUE_QUOTE_DISABLED: 'The selected market has paused quoting. Try again later.',
  TRADING_NOT_ENABLED: 'The token transfer behavior is abnormal or restricted. The trade was cancelled.',
  TRADING_DISABLED: 'The token transfer behavior is abnormal or restricted. The trade was cancelled.',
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
  UNIFIED_V7_DEPENDENCY_HAS_NO_CODE: 'An Executor constructor dependency has no runtime code.',
  UNIFIED_V7_INPUT_LIMIT_EXCEEDED: 'The recipient, msg.value, attemptGasLimit, or userMaxAmountIn is invalid, or the live required input exceeds the user limit.',
  UNIFIED_V7_INVALID_PLAN: 'The request does not match the plan, or the route/plan hash, endpoints, or hop count is invalid.',
  UNIFIED_V7_NATIVE_REFUND_FAILED: 'The remaining BNB from a native Exact Output swap could not be refunded to the sender.',
  UNIFIED_V7_ONLY_SELF: 'The frontend called an internal self-call entry point on Executor.',
  UNIFIED_V7_PLAN_REQUOTE_FAILED: 'Live requoting of the fixed route failed; in public swaps this usually appears as a PlanExecutionFailed child selector.',
  UNIFIED_V7_UNSUPPORTED_SELECTOR: 'QuoteFacade was called with an unsupported method, usually because the ABI, method name, or address is incorrect.',
  UNIFIED_V7_ZERO_DEPENDENCY: 'A QuoteFacade constructor dependency is the zero address.',
} as const satisfies Record<string, string>;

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
  DependencyHasNoCode: 'UNIFIED_V7_DEPENDENCY_HAS_NO_CODE',
  InputLimitExceeded: 'UNIFIED_V7_INPUT_LIMIT_EXCEEDED',
  InvalidPlan: 'UNIFIED_V7_INVALID_PLAN',
  NativeRefundFailed: 'UNIFIED_V7_NATIVE_REFUND_FAILED',
  OnlySelf: 'UNIFIED_V7_ONLY_SELF',
  PlanExecutionFailed: 'UNIFIED_V7_PLAN_EXECUTION_FAILED',
  PlanRequoteFailed: 'UNIFIED_V7_PLAN_REQUOTE_FAILED',
  UnsupportedSelector: 'UNIFIED_V7_UNSUPPORTED_SELECTOR',
  ZeroDependency: 'UNIFIED_V7_ZERO_DEPENDENCY',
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
  /^(?:(?:ONCHAIN_(?:V2_PAIR|SR02_V3|ALGEBRA|UNIV4|UNIV3|INF|V2|V3))|INTERNAL):/i;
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

function getMessageKey(code: string): string | undefined {
  if (code in CONTRACT_ERROR_MESSAGES) {
    return CONTRACT_ERROR_MESSAGES[code as keyof typeof CONTRACT_ERROR_MESSAGES];
  }
  if (ROUTE_ERROR_PATTERN.test(code)) {
    return 'The trading route is outdated or unavailable. Request a fresh quote.';
  }
  if (DELTA_ERROR_PATTERN.test(code)) {
    return 'The token transfer behavior is abnormal or restricted. The trade was cancelled.';
  }
  return undefined;
}

function getUnifiedV7QuoteMessageKey(code: string): string | undefined {
  return code in UNIFIED_V7_QUOTE_REASON_MESSAGES
    ? UNIFIED_V7_QUOTE_REASON_MESSAGES[code as keyof typeof UNIFIED_V7_QUOTE_REASON_MESSAGES]
    : undefined;
}

function makeResolution(
  code: string,
  messageKey: string,
  rawReason?: string,
  selector?: `0x${string}`,
): RouteFiContractErrorResolution {
  return {
    code,
    message: t(messageKey),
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
  return getUnifiedV7QuoteMessageKey(code) || getMessageKey(code) ? code : undefined;
}

function resolveKnownReason(
  reason: string,
  preferUnifiedV7QuoteMessage = false,
): RouteFiContractErrorResolution | undefined {
  const sanitized = sanitizeReason(reason);
  if (!sanitized) return undefined;

  const pancakeReason = sanitized.toUpperCase();
  if (/INVALID OPCODE/i.test(sanitized)) {
    return {
      code: 'INVALID_OPCODE',
      message: t('The contract executed an invalid opcode and reverted.'),
      rawReason: sanitized,
    };
  }
  if (/Pancake:\s*TRANSFER_FROM_FAILED/i.test(sanitized)) {
    return makeResolution(
      'SAFE_ERC20_TRANSFER_FROM',
      'The DEX could not pull the input token. The token allowance may be insufficient or the token may restrict transfers.',
      sanitized,
    );
  }
  if (/Pancake:\s*TRANSFER_FAILED/i.test(sanitized)) {
    return makeResolution(
      'SAFE_ERC20_TRANSFER',
      'The transaction could not execute correctly. One of the tokens in the swap may have a problem. Try adjusting the slippage limit or swap amount.',
      sanitized,
    );
  }
  if (/^(?:with reason:\s*)?PGA:\s*NOTSTARTED$/i.test(sanitized)) {
    return makeResolution(
      'PGP_PAIR_NOT_STARTED',
      'The selected pair has not started trading yet.',
      sanitized,
    );
  }
  if (/^(?:with reason:\s*)?PGA:\s*K$/i.test(sanitized)) {
    return makeResolution(
      'PGP_POOL_INVARIANT',
      CONTRACT_ERROR_MESSAGES.ZERO_RESERVES,
      sanitized,
    );
  }
  if (/INSUFFICIENT_OUTPUT_AMOUNT|TOO_LITTLE_RECEIVED/i.test(pancakeReason)) {
    return makeResolution('INSUFFICIENT_OUTPUT', CONTRACT_ERROR_MESSAGES.INSUFFICIENT_OUTPUT, sanitized);
  }
  if (/EXCESSIVE_INPUT_AMOUNT|TOO_MUCH_REQUESTED/i.test(pancakeReason)) {
    return makeResolution('MAX_AMOUNT_IN_EXCEEDED', CONTRACT_ERROR_MESSAGES.MAX_AMOUNT_IN_EXCEEDED, sanitized);
  }
  if (/INSUFFICIENT ALLOWANCE|ALLOWANCE EXCEEDED/i.test(pancakeReason)) {
    return makeResolution(
      'TOKEN_ALLOWANCE_INSUFFICIENT',
      CONTRACT_ERROR_MESSAGES.TOKEN_ALLOWANCE_INSUFFICIENT,
      sanitized,
    );
  }

  const withoutDexPrefix = sanitized.replace(/^(?:Pancake|UniswapV2Router):\s*/i, '');
  const decoded = decodeRouteFiContractReason(withoutDexPrefix);
  if (!decoded) return undefined;
  const messageKey = !preferUnifiedV7QuoteMessage || ADAPTER_PREFIX_PATTERN.test(withoutDexPrefix)
    ? getMessageKey(decoded)
    : getUnifiedV7QuoteMessageKey(decoded) ?? getMessageKey(decoded);
  return messageKey ? makeResolution(decoded, messageKey, sanitized) : undefined;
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
      ...(data ? { selector: data.slice(0, 10) as `0x${string}` } : {}),
    };
  }

  if (errorName === 'PlanExecutionFailed') {
    const failureSelector = typeof args?.[0] === 'string' ? args[0] : 'unknown';
    const failureHash = typeof args?.[1] === 'string' ? args[1] : 'unknown';
    if (
      failureSelector.toLowerCase() === '0x08c379a0'
      && failureHash.toLowerCase() === FOURMEME_SELL_ALLOWANCE_FAILURE_HASH
    ) {
      return makeResolution(
        'TOKEN_ALLOWANCE_INSUFFICIENT',
        CONTRACT_ERROR_MESSAGES.TOKEN_ALLOWANCE_INSUFFICIENT,
        undefined,
        data?.slice(0, 10) as `0x${string}` | undefined,
      );
    }
    const fixedMessage = resolveUnifiedV7PlanFailureMessage(failureSelector);
    if (fixedMessage) {
      return {
        code: 'UNIFIED_V7_PLAN_EXECUTION_FAILED',
        message: fixedMessage,
        ...(data ? { selector: data.slice(0, 10) as `0x${string}` } : {}),
      };
    }
    const failure = UNIFIED_V7_FAILURE_SELECTORS[
      failureSelector.toLowerCase() as keyof typeof UNIFIED_V7_FAILURE_SELECTORS
    ];
    return {
      code: 'UNIFIED_V7_PLAN_EXECUTION_FAILED',
      message: t(
        'PlanExecutionFailed: the fixed plan failed during live requoting or downstream execution: {{detail}} (inner error {{error}}, selector {{selector}}, failure hash {{hash}}).',
        {
          detail: failure ? failure.message() : t('An unknown downstream error occurred.'),
          error: failure?.name ?? 'Unknown',
          selector: failureSelector,
          hash: failureHash,
        },
      ),
      ...(data ? { selector: data.slice(0, 10) as `0x${string}` } : {}),
    };
  }

  const code = CUSTOM_ERROR_CODES[errorName];
  if (!code) return undefined;
  const messageKey = getMessageKey(code);
  return messageKey
    ? makeResolution(code, messageKey, errorName, data?.slice(0, 10) as `0x${string}` | undefined)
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
    const known = resolveKnownReason(errorOrReason, true);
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
        rawReason: safeReason,
      };
    }
  }

  for (const value of values) {
    if (typeof value !== 'string') continue;
    const known = resolveKnownReason(value, true);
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
      selector,
    };
  }

  return undefined;
}

export function formatRouteFiContractError(errorOrReason: unknown): string | undefined {
  return resolveRouteFiContractError(errorOrReason)?.message;
}
