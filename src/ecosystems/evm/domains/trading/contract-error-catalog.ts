// Shared ERC-20, Solidity and upstream DEX failures. Aggregator errors belong to its decoder.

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

export const QUOTE_FAILED_MESSAGE = 'The current route quote failed. Request a fresh quote.';

export const RESTRICTED_TRANSFER_MESSAGE = 'The token transfer behavior is abnormal or restricted. The trade was cancelled.';

export const COMMON_ERROR_MESSAGES: Record<string, string> = {
  NO_ROUTE: 'No usable liquidity is available.',
  ZERO_RESERVES: 'The selected route no longer has enough liquidity. Request a fresh quote.',
  QUOTE_FAILED: QUOTE_FAILED_MESSAGE,
  EXPIRED: 'The swap deadline expired. Request a fresh quote.',
  INSUFFICIENT_OUTPUT: 'The actual output is below the protected minimum. Increase slippage appropriately or request a fresh quote.',
  MAX_AMOUNT_IN_EXCEEDED: 'The required input now exceeds the quoted maximum. Request a fresh quote.',
  SAFE_ERC20_TRANSFER_FROM: 'The input token could not be collected. Check the balance and allowance.',
  SAFE_ERC20_TRANSFER: 'The token transfer failed. The token may restrict trading.',
  SAFE_ERC20_APPROVE: 'Token approval failed. This token may be incompatible with the route.',
  SAFE_ERC20_RESET: 'Token approval failed. This token may be incompatible with the route.',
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
