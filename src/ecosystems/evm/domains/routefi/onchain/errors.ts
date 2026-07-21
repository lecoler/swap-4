import { decodeErrorResult, type Hex } from 'viem';
import { t } from '../../../../../shared/i18n';

const KNOWN_TOKEN_REVERT_ABI = [
  { type: 'error', name: 'BuyNotEnabled', inputs: [] },
  { type: 'error', name: 'SellNotEnabled', inputs: [] },
  { type: 'error', name: 'BlockCooldown', inputs: [] },
  { type: 'error', name: 'Blacklisted', inputs: [] },
  { type: 'error', name: 'BalanceError', inputs: [] },
] as const;

const STANDARD_ERROR_ABI = [
  { type: 'error', name: 'Error', inputs: [{ name: 'message', type: 'string' }] },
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

function isPancakeTransferFailedData(data: string): boolean {
  if (!/^0x[\da-f]+$/i.test(data)) return false;
  try {
    const decoded = decodeErrorResult({ abi: STANDARD_ERROR_ABI, data: data as Hex });
    return decoded.errorName === 'Error' && decoded.args?.[0] === 'Pancake: TRANSFER_FAILED';
  } catch {
    return false;
  }
}

function containsPancakeTransferFailure(error: unknown, depth = 0): boolean {
  if (!error || depth > 8) return false;
  if (typeof error === 'string') {
    return error.toLowerCase().includes('pancake: transfer_failed') || isPancakeTransferFailedData(error);
  }
  if (typeof error !== 'object') return false;
  const value = error as Record<string, unknown>;
  return ['data', 'raw', 'cause', 'error', 'message', 'shortMessage', 'details', 'reason']
    .some((key) => containsPancakeTransferFailure(value[key], depth + 1));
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
  }
  if (containsPancakeTransferFailure(error)) {
    return t('The DEX reported that the token transfer failed (Pancake: TRANSFER_FAILED).');
  }
  return undefined;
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

export function formatRouteFiOnchainError(error: unknown): string | undefined {
  const executionRevertMessage = formatKnownExecutionRevert(error);
  if (executionRevertMessage) return executionRevertMessage;
  const code = getRouteFiOnchainErrorCode(error);
  if (!code) return undefined;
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
    case 'ROUTEFI_ESTIMATE_GAS_FAILED':
      return t('Gas estimation failed. Try again.');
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
