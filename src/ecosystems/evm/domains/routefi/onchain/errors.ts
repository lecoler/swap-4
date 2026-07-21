import { decodeErrorResult, type Hex } from 'viem';
import { t } from '../../../../../shared/i18n';

const KNOWN_TOKEN_REVERT_ABI = [
  { type: 'error', name: 'BuyNotEnabled', inputs: [] },
  { type: 'error', name: 'SellNotEnabled', inputs: [] },
  { type: 'error', name: 'BlockCooldown', inputs: [] },
  { type: 'error', name: 'Blacklisted', inputs: [] },
  { type: 'error', name: 'BalanceError', inputs: [] },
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
  { type: 'error', name: 'ERC20InvalidSender', inputs: [{ name: 'sender', type: 'address' }] },
  { type: 'error', name: 'ERC20InvalidReceiver', inputs: [{ name: 'receiver', type: 'address' }] },
  { type: 'error', name: 'ERC20InvalidApprover', inputs: [{ name: 'approver', type: 'address' }] },
  { type: 'error', name: 'ERC20InvalidSpender', inputs: [{ name: 'spender', type: 'address' }] },
  { type: 'error', name: 'SafeERC20FailedOperation', inputs: [{ name: 'token', type: 'address' }] },
  { type: 'error', name: 'ZeroAddress', inputs: [] },
  { type: 'error', name: 'ZeroAmount', inputs: [] },
  { type: 'error', name: 'InvalidCandidateLimit', inputs: [] },
  { type: 'error', name: 'NativeTransferFailed', inputs: [] },
  { type: 'error', name: 'UnsupportedFeeMode', inputs: [] },
  { type: 'error', name: 'CustomRouterDisabled', inputs: [] },
  { type: 'error', name: 'VenueQuoteDisabled', inputs: [] },
  { type: 'error', name: 'VenueSwapDisabled', inputs: [] },
  { type: 'error', name: 'FastDiscoveryNotReady', inputs: [] },
  { type: 'error', name: 'InvalidBaseBridge', inputs: [] },
  { type: 'error', name: 'UnsupportedThreeHopExactOutput', inputs: [] },
] as const;

const STANDARD_REVERT_ABI = [
  { type: 'error', name: 'Error', inputs: [{ name: 'message', type: 'string' }] },
  { type: 'error', name: 'Panic', inputs: [{ name: 'code', type: 'uint256' }] },
] as const;

type KnownTokenRevertName = (typeof KNOWN_TOKEN_REVERT_ABI)[number]['name'];

function isKnownTokenRevertName(value: string): value is KnownTokenRevertName {
  return KNOWN_TOKEN_REVERT_ABI.some((item) => item.name === value);
}

function decodeKnownTokenRevert(data: string): KnownTokenRevertName | undefined {
  if (!/^0x[\da-f]+$/i.test(data)) return undefined;
  try {
    const decoded = decodeErrorResult({ abi: KNOWN_TOKEN_REVERT_ABI, data: data as Hex });
    return isKnownTokenRevertName(decoded.errorName) ? decoded.errorName : undefined;
  } catch {
    return undefined;
  }
}

function findKnownTokenRevert(error: unknown, depth = 0): KnownTokenRevertName | undefined {
  if (!error || depth > 8) return undefined;
  if (typeof error === 'string') {
    const decoded = decodeKnownTokenRevert(error);
    if (decoded) return decoded;
    return KNOWN_TOKEN_REVERT_ABI.find((item) => error.includes(item.name))?.name;
  }
  if (typeof error !== 'object') return undefined;

  const value = error as Record<string, unknown>;
  if (typeof value.errorName === 'string' && isKnownTokenRevertName(value.errorName)) return value.errorName;
  for (const key of ['data', 'raw', 'cause', 'error', 'message', 'shortMessage', 'details', 'reason']) {
    const found = findKnownTokenRevert(value[key], depth + 1);
    if (found) return found;
  }
  return undefined;
}

type StandardRevert =
  | { type: 'reason'; reason: string }
  | { type: 'panic'; code: bigint };

function decodeStandardRevert(data: string): StandardRevert | undefined {
  if (!/^0x[\da-f]+$/i.test(data)) return undefined;
  try {
    const decoded = decodeErrorResult({ abi: STANDARD_REVERT_ABI, data: data as Hex });
    const args = decoded.args as readonly unknown[] | undefined;
    if (decoded.errorName === 'Error' && typeof args?.[0] === 'string') {
      return { type: 'reason', reason: args[0] };
    }
    if (decoded.errorName === 'Panic' && typeof args?.[0] === 'bigint') {
      return { type: 'panic', code: args[0] };
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function findStandardRevert(error: unknown, depth = 0): StandardRevert | undefined {
  if (!error || depth > 8) return undefined;
  if (typeof error === 'string') {
    return decodeStandardRevert(error);
  }
  if (typeof error !== 'object') return undefined;
  const value = error as Record<string, unknown>;
  for (const key of ['data', 'raw', 'cause', 'error', 'message', 'shortMessage', 'details', 'reason']) {
    const decoded = findStandardRevert(value[key], depth + 1);
    if (decoded) return decoded;
  }
  return undefined;
}

function sanitizeRevertReason(reason: string): string | undefined {
  const normalized = reason
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^['"]|['"]$/gu, '');
  if (!normalized || /^0x[\da-f]+$/iu.test(normalized)) return undefined;
  return normalized.length > 180 ? `${normalized.slice(0, 177)}...` : normalized;
}

function extractRevertReasonFromText(text: string): string | undefined {
  const match = text.match(/execution reverted(?: with reason string)?\s*:?\s*(.*)/iu);
  if (!match?.[1]) return undefined;
  const reason = match[1].split(/\r?\n|Request Arguments:|Contract Call:|Version:/iu, 1)[0];
  if (!reason || /^(?:without (?:a )?reason|no reason)(?: string)?\.?$/iu.test(reason.trim())) return undefined;
  return sanitizeRevertReason(reason);
}

function findTextRevertReason(error: unknown, inheritedContext = false, depth = 0): string | undefined {
  if (!error || typeof error !== 'object' || depth > 8) return undefined;
  const value = error as Record<string, unknown>;
  const nodeText = ['name', 'message', 'shortMessage', 'details']
    .map((key) => value[key])
    .filter((item): item is string => typeof item === 'string')
    .join(' ')
    .toLowerCase();
  const revertContext = inheritedContext
    || value.code === 3
    || value.code === '3'
    || nodeText.includes('reverted')
    || nodeText.includes('reverterror');
  if (revertContext && typeof value.reason === 'string' && !value.reason.startsWith('0x')) {
    const reason = extractRevertReasonFromText(value.reason) ?? sanitizeRevertReason(value.reason);
    if (reason) return reason;
  }
  for (const key of ['details', 'shortMessage', 'message'] as const) {
    if (typeof value[key] !== 'string') continue;
    const reason = extractRevertReasonFromText(value[key]);
    if (reason) return reason;
  }
  return findTextRevertReason(value.cause, revertContext, depth + 1)
    ?? findTextRevertReason(value.error, revertContext, depth + 1);
}

function formatPanic(code: bigint): string {
  const panicCode = `0x${code.toString(16)}`;
  switch (code) {
    case 0x01n:
      return t('The contract failed an internal assertion (Panic {{code}}).', { code: panicCode });
    case 0x11n:
      return t('The contract encountered an arithmetic overflow or underflow (Panic {{code}}).', { code: panicCode });
    case 0x12n:
      return t('The contract attempted to divide by zero (Panic {{code}}).', { code: panicCode });
    case 0x21n:
      return t('The contract converted an invalid value to an enum (Panic {{code}}).', { code: panicCode });
    case 0x22n:
      return t('The contract encountered invalid encoded storage data (Panic {{code}}).', { code: panicCode });
    case 0x31n:
      return t('The contract attempted to remove an item from an empty array (Panic {{code}}).', { code: panicCode });
    case 0x32n:
      return t('The contract accessed an array outside its bounds (Panic {{code}}).', { code: panicCode });
    case 0x41n:
      return t('The contract could not allocate the requested memory (Panic {{code}}).', { code: panicCode });
    case 0x51n:
      return t('The contract called an uninitialized internal function (Panic {{code}}).', { code: panicCode });
    default:
      return t('The contract triggered a Solidity panic ({{code}}).', { code: panicCode });
  }
}

function normalizeRouteFiContractReason(reason: string): string {
  return reason
    .replace(/^ONCHAIN_(?:V2_PAIR|V2|V3|UNIV3|INF|UNIV4):/iu, '')
    .trim()
    .toUpperCase();
}

function formatRouteFiContractReason(reason: string): string | undefined {
  const code = normalizeRouteFiContractReason(reason);
  switch (code) {
    case 'ZERO_AMOUNT_IN':
    case 'ZERO_REQUESTED_OUT':
    case 'ZERO_MAX_AMOUNT_IN':
      return t('Enter an amount greater than zero.');
    case 'ZERO_MIN_OUT':
    case 'ZERO_REQUIRED_IN':
      return t('The final quote is invalid. Request a fresh quote.');
    case 'SAME_TOKEN':
      return t('Select two different tokens.');
    case 'ZERO_RECIPIENT':
      return t('The recipient address is invalid.');
    case 'BAD_SLIPPAGE':
      return t('The slippage setting is invalid. Review the trade settings.');
    case 'BAD_MSG_VALUE':
    case 'UNEXPECTED_MSG_VALUE':
      return t('The BNB value attached to the transaction does not match the swap.');
    case 'AMOUNT_TOO_LARGE':
      return t('The trade amount exceeds the contract limit. Reduce the amount.');
    case 'DEADLINE_TOO_LARGE':
      return t('The trade deadline is invalid. Request a fresh quote.');
    case 'EXPIRED':
      return t('The swap deadline expired. Request a fresh quote.');
    case 'REQUOTE_BELOW_MIN_OUT':
    case 'INSUFFICIENT_OUTPUT':
    case 'INSUFFICIENT_ADAPTER_OUTPUT':
    case 'INSUFFICIENT_QUOTED_OUTPUT':
      return t('Slippage is too low or the price changed. Try again.');
    case 'REQUESTED_AMOUNT_OUT_NOT_MET':
      return t('The route cannot provide the requested output amount. Reduce it or refresh the quote.');
    case 'MAX_AMOUNT_IN_EXCEEDED':
      return t('The required input now exceeds the quoted maximum. Request a fresh quote.');
    case 'NO_ROUTE':
      return t('No usable liquidity is available.');
    case 'ZERO_RESERVES':
      return t('The selected route no longer has enough liquidity. Request a fresh quote.');
    case 'QUOTE_FAILED':
      return t('The current route quote failed. Request a fresh quote.');
    case 'TOKEN_TO_TOKEN_NOT_ALLOWED':
      return t('RouteFi requires at least one side to be a common token.');
    case 'TOKEN_BLOCKED':
      return t('This token is currently blocked from trading.');
    case 'BASE_BASE_DISABLED':
      return t('Direct trading between these common tokens is currently unavailable.');
    case 'EXACT_OUTPUT_NOT_ALLOWED':
      return t('This token does not support exact-output swaps. Switch to entering the pay amount.');
    case 'TAX_TOO_HIGH':
      return t('The token transfer fee exceeds the safety limit. The trade was cancelled.');
    case 'NO_INPUT_RECEIVED':
      return t('The contract did not receive the input token. Check the balance, allowance, and token restrictions.');
    case 'SAFE_ERC20_TRANSFER_FROM':
      return t('The input token could not be collected. Check the balance and allowance.');
    case 'SAFE_ERC20_TRANSFER':
      return t('The token transfer failed. The token may restrict trading.');
    case 'SAFE_ERC20_APPROVE':
    case 'SAFE_ERC20_APPROVE_RESET':
      return t('Token approval failed. This token may be incompatible with the route.');
    case 'NATIVE_LANE_PAUSED':
      return t('The BNB trading lane is paused. Try again later.');
    case 'PAUSED':
      return t('Trading is temporarily paused for maintenance. Try again later.');
    case 'REENTRANCY':
      return t('A trade is already being processed. Do not submit it again.');
    case 'FEE_MODE_UNSUPPORTED':
      return t('The current fee mode is not supported. Refresh the quote.');
    case 'BASE_BRIDGE_NOT_CONFIGURED':
      return t('The intermediate-token route is not configured. Choose another route.');
    case 'NATIVE_TRANSFER_FAILED':
      return t('The BNB transfer failed. Check the recipient and try again.');
    case 'ONLY_EXECUTOR':
      return t('The trade called an invalid contract entry point. Try again later.');
    case 'BAD_FEE_BPS':
    case 'BAD_FEE':
      return t('The contract fee configuration is invalid. Try again later.');
  }
  if (/^(?:BAD_(?:INPUT|OUTPUT|BALANCE|LEG_BALANCE|RECIPIENT|ADAPTER|NATIVE)_DELTA|ZERO_LEG_OUTPUT)$/u.test(code)) {
    return t('The token transfer behavior is abnormal or restricted. The trade was cancelled.');
  }
  if (/^(?:EMPTY_ROUTE|TOO_MANY_LEGS|ROUTE_|POOL_|REGISTERED_|V2_|V3_|PATH_|ADAPTER_|PROTOCOL_|VENUE_|INFINITY_|UNIV4_|CURRENCY_ORDER|NO_PAIR|PAIR_MISMATCH|FEE_MISMATCH|TOKEN_MISMATCH|VENUE_MISMATCH|BASE_BASE_SINGLE_HOP_ONLY|BAD_(?:PROTOCOL|VENUE_PROTOCOL|POOL_HOPS|LEG_TOKEN|ADAPTER|POOL_ID|POOL_MANAGER|HOOK_DATA))/u.test(code)) {
    return t('The trading route is outdated or unavailable. Request a fresh quote.');
  }
  return undefined;
}

function formatRevertReason(rawReason: string): string | undefined {
  const reason = sanitizeRevertReason(rawReason);
  if (!reason) return undefined;
  const normalized = reason.toLowerCase();
  if (normalized === 'pancake: transfer_failed') {
    return t('The DEX reported that the token transfer failed (Pancake: TRANSFER_FAILED).');
  }
  if (/\b(?:transfer_from_failed|transferfrom failed|safe transferfrom failed)\b|^stf$/iu.test(normalized)) {
    return t('The DEX could not pull the input token. The token allowance may be insufficient or the token may restrict transfers.');
  }
  if (/\b(?:insufficient_output_amount|too little received)\b/iu.test(normalized)) {
    return t('Slippage is too low or the price changed. Try again.');
  }
  if (/\b(?:excessive_input_amount|too much requested)\b/iu.test(normalized)) {
    return t('The required input now exceeds the quoted maximum. Request a fresh quote.');
  }
  if (/\b(?:insufficient liquidity|insufficient_liquidity)\b/iu.test(normalized)) {
    return t('The selected route no longer has enough liquidity. Request a fresh quote.');
  }
  if (/\b(?:expired|transaction too old)\b/iu.test(normalized)) {
    return t('The swap deadline expired. Request a fresh quote.');
  }
  if (/\binvalid_path\b|invalid (?:swap )?path/iu.test(normalized)) {
    return t('The DEX rejected the swap path. Request a new route.');
  }
  if (/transfer amount exceeds balance|insufficient token balance/iu.test(normalized)) {
    return t('Insufficient token balance. Try again.');
  }
  if (/transfer amount exceeds allowance|insufficient allowance|allowance exceeded/iu.test(normalized)) {
    return t('Allowance changed. Approve the token again.');
  }
  if (/\binvalid opcode\b/iu.test(normalized)) {
    return t('The contract executed an invalid opcode and reverted.');
  }
  const routeFiMessage = formatRouteFiContractReason(reason);
  if (routeFiMessage) return routeFiMessage;
  if (decodeQuoteReason(reason)) return undefined;
  return t('Contract execution reverted: {{reason}}', { reason });
}

function formatKnownExecutionRevert(error: unknown): string | undefined {
  switch (findKnownTokenRevert(error)) {
    case 'BuyNotEnabled':
      return t('Buying is disabled by this token contract.');
    case 'SellNotEnabled':
      return t('Selling is disabled by this token contract.');
    case 'BlockCooldown':
      return t('This token enforces a trading cooldown. Wait a few blocks and try again.');
    case 'Blacklisted':
      return t('This address is blocked by the token contract.');
    case 'BalanceError':
      return t('The token contract rejected the transfer because of its balance rules.');
    case 'ERC20InsufficientBalance':
      return t('Insufficient token balance. Try again.');
    case 'ERC20InsufficientAllowance':
      return t('Allowance changed. Approve the token again.');
    case 'ERC20InvalidSender':
    case 'ERC20InvalidReceiver':
      return t('The token contract rejected the sender or receiver address.');
    case 'ERC20InvalidApprover':
    case 'ERC20InvalidSpender':
      return t('The token contract rejected the approval account or spender.');
    case 'SafeERC20FailedOperation':
      return t('The token contract rejected the transfer without returning a standard ERC-20 result.');
    case 'ZeroAddress':
      return t('A required contract address is invalid. Try again later.');
    case 'ZeroAmount':
      return t('Enter an amount greater than zero.');
    case 'InvalidCandidateLimit':
      return t('The quote configuration is invalid. Try again later.');
    case 'NativeTransferFailed':
      return t('The BNB transfer failed. Check the recipient and try again.');
    case 'UnsupportedFeeMode':
      return t('The current fee mode is not supported. Refresh the quote.');
    case 'CustomRouterDisabled':
      return t('The current trading route is not supported. Request a new route.');
    case 'VenueQuoteDisabled':
      return t('The selected market has paused quoting. Try again later.');
    case 'VenueSwapDisabled':
      return t('The selected market has paused trading. Try again later.');
    case 'FastDiscoveryNotReady':
      return t('The quote service is not ready. Try again shortly.');
    case 'InvalidBaseBridge':
      return t('The intermediate-token route is invalid. Request a fresh quote.');
    case 'UnsupportedThreeHopExactOutput':
      return t('Three-hop routes do not support exact-output swaps. Switch to entering the pay amount.');
  }
  const standardRevert = findStandardRevert(error);
  if (standardRevert?.type === 'panic') return formatPanic(standardRevert.code);
  if (standardRevert?.type === 'reason') {
    const message = formatRevertReason(standardRevert.reason);
    if (message) return message;
  }
  const textReason = findTextRevertReason(error);
  return textReason ? formatRevertReason(textReason) : undefined;
}

export type RouteFiOnchainErrorCode =
  | 'NO_ROUTE'
  | 'QUOTE_FAILED'
  | 'TOKEN_TO_TOKEN_NOT_ALLOWED'
  | 'UNSUPPORTED_EXACT_OUTPUT_PROTOCOL'
  | 'REQUOTE_BELOW_MIN_OUT'
  | 'INSUFFICIENT_OUTPUT'
  | 'ROUTEFI_INSUFFICIENT_TOKEN_BALANCE'
  | 'ROUTEFI_INSUFFICIENT_GAS_BALANCE'
  | 'ROUTEFI_ALLOWANCE_CHANGED'
  | 'ROUTEFI_ALLOWANCE_NOT_READY'
  | 'ROUTEFI_ESTIMATE_GAS_FAILED'
  | 'ROUTEFI_GAS_PRICE_UNAVAILABLE'
  | 'ROUTEFI_APPROVE_REVERTED'
  | 'ROUTEFI_APPROVE_STATUS_UNKNOWN'
  | 'ROUTEFI_ATOMIC_BATCH_FAILED'
  | 'ROUTEFI_ATOMIC_BATCH_UNAVAILABLE'
  | 'ROUTEFI_SUBMIT_SLIPPAGE_TOO_HIGH'
  | 'ROUTEFI_SUBMIT_SLIPPAGE_REQUIRED'
  | 'ROUTEFI_SUBMIT_CONTEXT_CHANGED'
  | 'ROUTEFI_SOURCE_CHANGED'
  | 'ROUTEFI_FINAL_QUOTE_INVALID';

const ERROR_CODES: RouteFiOnchainErrorCode[] = [
  'NO_ROUTE',
  'QUOTE_FAILED',
  'TOKEN_TO_TOKEN_NOT_ALLOWED',
  'UNSUPPORTED_EXACT_OUTPUT_PROTOCOL',
  'REQUOTE_BELOW_MIN_OUT',
  'INSUFFICIENT_OUTPUT',
  'ROUTEFI_INSUFFICIENT_TOKEN_BALANCE',
  'ROUTEFI_INSUFFICIENT_GAS_BALANCE',
  'ROUTEFI_ALLOWANCE_CHANGED',
  'ROUTEFI_ALLOWANCE_NOT_READY',
  'ROUTEFI_ESTIMATE_GAS_FAILED',
  'ROUTEFI_GAS_PRICE_UNAVAILABLE',
  'ROUTEFI_APPROVE_REVERTED',
  'ROUTEFI_APPROVE_STATUS_UNKNOWN',
  'ROUTEFI_ATOMIC_BATCH_FAILED',
  'ROUTEFI_ATOMIC_BATCH_UNAVAILABLE',
  'ROUTEFI_SUBMIT_SLIPPAGE_TOO_HIGH',
  'ROUTEFI_SUBMIT_SLIPPAGE_REQUIRED',
  'ROUTEFI_SUBMIT_CONTEXT_CHANGED',
  'ROUTEFI_SOURCE_CHANGED',
  'ROUTEFI_FINAL_QUOTE_INVALID',
];

function isRouteFiOnchainErrorCode(value: string): value is RouteFiOnchainErrorCode {
  return ERROR_CODES.includes(value as RouteFiOnchainErrorCode);
}

function decodeBytes32Text(reason: `0x${string}`): string | undefined {
  const hex = reason.slice(2);
  if (!hex || !/^[a-fA-F0-9]+$/.test(hex)) return undefined;
  const bytes = hex.match(/.{1,2}/g) ?? [];
  const chars: string[] = [];
  for (const byte of bytes) {
    if (byte === '00') break;
    const code = Number.parseInt(byte, 16);
    if (code < 32 || code > 126) return undefined;
    chars.push(String.fromCharCode(code));
  }
  const text = chars.join('').trim();
  return text || undefined;
}

export function decodeQuoteReason(reason?: string): RouteFiOnchainErrorCode | undefined {
  if (!reason) return undefined;
  if (isRouteFiOnchainErrorCode(reason)) return reason;
  if (!reason.startsWith('0x')) return undefined;
  if (reason === '0x' || /^0x0+$/i.test(reason)) return undefined;

  // QuoteEngine 失败原因按 bytes32 返回，优先解析右侧 0 填充的 ASCII code。
  const decoded = decodeBytes32Text(reason as `0x${string}`);
  return decoded && isRouteFiOnchainErrorCode(decoded) ? decoded : undefined;
}

function getRouteFiOnchainErrorCodeAtDepth(error: unknown, depth: number): RouteFiOnchainErrorCode | undefined {
  if (depth > 4) return undefined;
  if (typeof error === 'string') return decodeQuoteReason(error) ?? findCodeInText(error);
  if (!error || typeof error !== 'object') return undefined;

  const value = error as {
    cause?: unknown;
    code?: unknown;
    details?: unknown;
    message?: unknown;
    reason?: unknown;
    shortMessage?: unknown;
  };
  if (typeof value.code === 'string' && isRouteFiOnchainErrorCode(value.code)) return value.code;
  if (typeof value.reason === 'string') {
    const reasonCode = decodeQuoteReason(value.reason);
    if (reasonCode) return reasonCode;
  }
  const causeCode = getRouteFiOnchainErrorCodeAtDepth(value.cause, depth + 1);
  if (causeCode) return causeCode;
  for (const text of [value.message, value.shortMessage, value.details]) {
    if (typeof text !== 'string') continue;
    const code = findCodeInText(text);
    if (code) return code;
  }
  return undefined;
}

export function getRouteFiOnchainErrorCode(error: unknown): RouteFiOnchainErrorCode | undefined {
  return getRouteFiOnchainErrorCodeAtDepth(error, 0);
}

function collectErrorText(error: unknown, depth = 0): string {
  if (typeof error === 'string') return error;
  if (!error || typeof error !== 'object' || depth > 8) return '';
  const value = error as Record<string, unknown>;
  const direct = ['name', 'message', 'shortMessage', 'details', 'reason']
    .map((key) => value[key])
    .filter((item): item is string => typeof item === 'string');
  return [
    ...direct,
    collectErrorText(value.cause, depth + 1),
    collectErrorText(value.error, depth + 1),
  ].filter(Boolean).join(' ');
}

function findContextualRevertData(error: unknown, inheritedContext = false, depth = 0): string | undefined {
  if (!error || typeof error !== 'object' || depth > 8) return undefined;
  const value = error as Record<string, unknown>;
  const nodeText = ['name', 'message', 'shortMessage', 'details']
    .map((key) => value[key])
    .filter((item): item is string => typeof item === 'string')
    .join(' ')
    .toLowerCase();
  const revertContext = inheritedContext
    || value.code === 3
    || value.code === '3'
    || nodeText.includes('execution reverted')
    || nodeText.includes('executionrevertederror');
  if (revertContext) {
    for (const key of ['data', 'raw'] as const) {
      const candidate = value[key];
      if (typeof candidate === 'string' && /^0x[\da-f]{8,}$/iu.test(candidate)) return candidate;
      if (candidate && typeof candidate === 'object') {
        const nested = findContextualRevertData(candidate, true, depth + 1);
        if (nested) return nested;
      }
    }
  }
  return findContextualRevertData(value.cause, revertContext, depth + 1)
    ?? findContextualRevertData(value.error, revertContext, depth + 1);
}

function findSafeRpcDetail(error: unknown, depth = 0): string | undefined {
  if (!error || typeof error !== 'object' || depth > 8) return undefined;
  const value = error as Record<string, unknown>;
  const nested = findSafeRpcDetail(value.cause, depth + 1) ?? findSafeRpcDetail(value.error, depth + 1);
  if (nested) return nested;
  for (const key of ['details', 'shortMessage', 'message'] as const) {
    if (typeof value[key] !== 'string') continue;
    const firstLine = value[key].split(/\r?\n|Request Arguments:|Contract Call:|URL:|Body:|Version:/iu, 1)[0]?.trim();
    if (!firstLine || firstLine === 'ROUTEFI_ESTIMATE_GAS_FAILED') continue;
    if (/^gas estimation failed\.?$|^execution reverted\.?$|cannot estimate gas; transaction may fail/iu.test(firstLine)) continue;
    if (/https?:\/\/|wss?:\/\//iu.test(firstLine)) continue;
    if (/request arguments|signed transaction|raw transaction|(?:^|\s)(?:from|to|data|input|calldata)\s*:\s*0x|0x[\da-f]{64,}/iu.test(firstLine)) continue;
    const sanitized = sanitizeRevertReason(firstLine);
    if (sanitized) return sanitized;
  }
  return undefined;
}

function formatEstimateGasFailure(error: unknown): string {
  const text = collectErrorText(error).toLowerCase();
  if (/gas required exceeds allowance|gas cap|exceeds block gas limit/iu.test(text)) {
    return t('The transaction exceeds the RPC or block gas limit. Try another RPC or a simpler route.');
  }
  if (/\bout of gas\b|intrinsic gas too low/iu.test(text)) {
    return t('The contract ran out of gas during simulation or the RPC gas limit was too low.');
  }
  if (/fee cap less than block base fee|max fee per gas less than block base fee|gas price (?:is )?too low/iu.test(text)) {
    return t('The configured gas price is below the current network requirement.');
  }
  if (/\b429\b|rate limit|too many requests/iu.test(text)) {
    return t('The RPC node rate-limited the gas estimation request. Try again shortly.');
  }
  if (/timeout|timed out|aborted/iu.test(text)) {
    return t('The RPC node timed out while estimating gas. Try again or switch RPC.');
  }
  if (/missing trie node|header not found|state unavailable|unknown block|could not find block/iu.test(text)) {
    return t('The RPC node could not access the required chain state. Try another RPC.');
  }
  if (/network|fetch failed|socket|connection|disconnected|http 5\d\d/iu.test(text)) {
    return t('The gas estimation request failed because the wallet or RPC connection is unavailable.');
  }
  if (/method not found|method .*not supported|unsupported method|-32601/iu.test(text)) {
    return t('The wallet or RPC node does not support gas estimation.');
  }
  if (/invalid (?:argument|params|parameters|sender)|-32602/iu.test(text)) {
    return t('The RPC node rejected the gas estimation parameters as invalid.');
  }

  const revertData = findContextualRevertData(error);
  const textRevertData = text.match(/execution reverted[^\n]*?(0x[\da-f]{8,})/iu)?.[1];
  const rawRevertData = revertData ?? textRevertData;
  if (rawRevertData) {
    return t('The contract reverted with an unknown custom error (selector {{selector}}).', {
      selector: rawRevertData.slice(0, 10),
    });
  }
  if (/execution reverted|always failing transaction|reverted without (?:a )?reason/iu.test(text)) {
    return t('The contract reverted during gas estimation but did not return a reason.');
  }

  const detail = findSafeRpcDetail(error);
  if (detail) return t('Gas estimation failed: {{reason}}', { reason: detail });
  return t('Gas estimation failed because the wallet or RPC node did not return a detailed reason.');
}

export function formatRouteFiOnchainError(error: unknown): string | undefined {
  const executionRevertMessage = formatKnownExecutionRevert(error);
  if (executionRevertMessage) return executionRevertMessage;
  const code = getRouteFiOnchainErrorCode(error);
  if (!code) return undefined;
  if (code === 'ROUTEFI_ESTIMATE_GAS_FAILED') return formatEstimateGasFailure(error);
  switch (code) {
    case 'NO_ROUTE':
      return t('No usable liquidity is available.');
    case 'QUOTE_FAILED':
      return t('Quote failed. Try again later.');
    case 'TOKEN_TO_TOKEN_NOT_ALLOWED':
      return t('RouteFi requires at least one side to be a common token.');
    case 'UNSUPPORTED_EXACT_OUTPUT_PROTOCOL':
      return t('This route does not support exact-output swaps. Switch back to entering the pay amount.');
    case 'REQUOTE_BELOW_MIN_OUT':
      return t('Price changed. Request a fresh quote.');
    case 'INSUFFICIENT_OUTPUT':
      return t('Slippage is too low or the price changed. Try again.');
    case 'ROUTEFI_INSUFFICIENT_TOKEN_BALANCE':
      return t('Insufficient token balance. Try again.');
    case 'ROUTEFI_INSUFFICIENT_GAS_BALANCE':
      return t('Insufficient BNB balance for the value and gas. Try again.');
    case 'ROUTEFI_ALLOWANCE_CHANGED':
      return t('Allowance changed. Approve the token again.');
    case 'ROUTEFI_ALLOWANCE_NOT_READY':
      return t('Checking allowance');
    case 'ROUTEFI_GAS_PRICE_UNAVAILABLE':
      return t('Gas price is unavailable. Try again.');
    case 'ROUTEFI_APPROVE_REVERTED':
      return t('The approval transaction reverted.');
    case 'ROUTEFI_APPROVE_STATUS_UNKNOWN':
      return t('The approval was submitted and is still pending.');
    case 'ROUTEFI_ATOMIC_BATCH_FAILED':
    case 'ROUTEFI_ATOMIC_BATCH_UNAVAILABLE':
      return t('The wallet could not complete the atomic batch.');
    case 'ROUTEFI_SUBMIT_SLIPPAGE_TOO_HIGH':
    case 'ROUTEFI_SUBMIT_SLIPPAGE_REQUIRED':
      return t('Slippage is too high to submit this trade.');
    case 'ROUTEFI_SUBMIT_CONTEXT_CHANGED':
    case 'ROUTEFI_SOURCE_CHANGED':
      return t('The latest quote was updated. Try again.');
    case 'ROUTEFI_FINAL_QUOTE_INVALID':
      return t('The final quote is invalid. Request a fresh quote.');
  }
}

function findCodeInText(text: string): RouteFiOnchainErrorCode | undefined {
  const direct = ERROR_CODES.find((code) => text.includes(code));
  if (direct) return direct;
  const normalized = text.toLowerCase();
  if (normalized.includes('insufficient output')) return 'INSUFFICIENT_OUTPUT';
  // RPC 的 gas allowance/GasCap 与 ERC-20 allowance 无关，不能引导原生币用户重新授权。
  if (/gas required exceeds allowance|gas cap|exceeds block gas limit|out of gas/.test(normalized)) {
    return 'ROUTEFI_ESTIMATE_GAS_FAILED';
  }
  if (
    normalized.includes('transfer amount exceeds allowance')
    || normalized.includes('insufficient allowance')
    || normalized.includes('allowance exceeded')
  ) {
    return 'ROUTEFI_ALLOWANCE_CHANGED';
  }
  if (normalized.includes('transfer amount exceeds balance') || normalized.includes('insufficient token balance')) {
    return 'ROUTEFI_INSUFFICIENT_TOKEN_BALANCE';
  }
  if (
    /insufficient funds|insufficient balance|funds for gas|balance.*(?:gas|value)|value.*(?:exceeds|greater than).*balance/.test(normalized)
  ) return 'ROUTEFI_INSUFFICIENT_GAS_BALANCE';
  return undefined;
}
