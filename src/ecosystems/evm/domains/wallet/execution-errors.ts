// Shared EVM wallet failures, independent of any trading protocol ABI.
import { t } from '../../../../shared/i18n';

const ERROR_CODES = [
  'NO_ROUTE',
  'QUOTE_FAILED',
  'TOKEN_TO_TOKEN_NOT_ALLOWED',
  'INSUFFICIENT_OUTPUT',
  'EVM_INSUFFICIENT_TOKEN_BALANCE',
  'EVM_INSUFFICIENT_GAS_BALANCE',
  'EVM_ALLOWANCE_CHANGED',
  'EVM_ALLOWANCE_NOT_READY',
  'EVM_ESTIMATE_GAS_FAILED',
  'EVM_GAS_PRICE_UNAVAILABLE',
  'EVM_APPROVE_REVERTED',
  'EVM_APPROVE_STATUS_UNKNOWN',
  'EVM_ATOMIC_BATCH_FAILED',
  'EVM_ATOMIC_BATCH_UNAVAILABLE',
  'EVM_SUBMIT_SLIPPAGE_TOO_HIGH',
  'EVM_SUBMIT_SLIPPAGE_REQUIRED',
  'EVM_SUBMIT_CONTEXT_CHANGED',
  'ONCHAIN_ACCOUNT_PROTECTION_STALE',
] as const;
export type EvmExecutionErrorCode = typeof ERROR_CODES[number];

function isEvmExecutionErrorCode(value: string): value is EvmExecutionErrorCode {
  return ERROR_CODES.includes(value as EvmExecutionErrorCode);
}

function getEvmExecutionErrorCodeAtDepth(
  error: unknown,
  depth: number,
): EvmExecutionErrorCode | undefined {
  if (depth > 6) return undefined;
  if (typeof error === 'string') {
    return findCodeInText(error);
  }
  if (!error || typeof error !== 'object') return undefined;

  const value = error as Record<string, unknown>;
  if (typeof value.code === 'string' && isEvmExecutionErrorCode(value.code)) return value.code;
  if (typeof value.reason === 'string') {
    const code = findCodeInText(value.reason);
    if (code) return code;
  }
  for (const key of ['cause', 'error'] as const) {
    const nested = getEvmExecutionErrorCodeAtDepth(value[key], depth + 1);
    if (nested) return nested;
  }
  for (const key of ['message', 'shortMessage', 'details'] as const) {
    if (typeof value[key] !== 'string') continue;
    const code = findCodeInText(value[key]);
    if (code) return code;
  }
  return undefined;
}

export function getEvmExecutionErrorCode(error: unknown): EvmExecutionErrorCode | undefined {
  return getEvmExecutionErrorCodeAtDepth(error, 0);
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
  ]
    .filter(Boolean)
    .join(' ');
}

function sanitizeRpcDetail(reason: string): string | undefined {
  const normalized = reason
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^['"]|['"]$/gu, '');
  if (!normalized || /^0x[\da-f]+$/iu.test(normalized)) return undefined;
  return normalized.length > 180 ? `${normalized.slice(0, 177)}...` : normalized;
}

function findSafeRpcDetail(error: unknown, depth = 0): string | undefined {
  if (!error || typeof error !== 'object' || depth > 8) return undefined;
  const value = error as Record<string, unknown>;
  const nested = findSafeRpcDetail(value.cause, depth + 1) ?? findSafeRpcDetail(value.error, depth + 1);
  if (nested) return nested;
  for (const key of ['details', 'shortMessage', 'message'] as const) {
    if (typeof value[key] !== 'string') continue;
    const firstLine = value[key]
      .split(/\r?\n|Request Arguments:|Contract Call:|URL:|Body:|Version:/iu, 1)[0]
      ?.trim();
    if (!firstLine || firstLine === 'EVM_ESTIMATE_GAS_FAILED') continue;
    if (
      /^gas estimation failed\.?$|^execution reverted\.?$|cannot estimate gas; transaction may fail/iu.test(
        firstLine,
      )
    ) {
      continue;
    }
    if (/https?:\/\/|wss?:\/\//iu.test(firstLine)) continue;
    if (
      /request arguments|signed transaction|raw transaction|(?:^|\s)(?:from|to|data|input|calldata)\s*:\s*0x|0x[\da-f]{64,}/iu.test(
        firstLine,
      )
    ) {
      continue;
    }
    const sanitized = sanitizeRpcDetail(firstLine);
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
  if (/execution reverted|always failing transaction|reverted without (?:a )?reason/iu.test(text)) {
    return t('The contract reverted during gas estimation but did not return a reason.');
  }

  const detail = findSafeRpcDetail(error);
  if (detail) return t('Gas estimation failed: {{reason}}', { reason: detail });
  return t('Gas estimation failed because the wallet or RPC node did not return a detailed reason.');
}

export function formatEvmExecutionError(error: unknown, code = getEvmExecutionErrorCode(error)): string | undefined {
  if (!code) return undefined;
  if (code === 'EVM_ESTIMATE_GAS_FAILED') return formatEstimateGasFailure(error);
  switch (code) {
    case 'NO_ROUTE':
      return t('No usable liquidity is available.');
    case 'QUOTE_FAILED':
      return t('Quote failed. Try again later.');
    case 'TOKEN_TO_TOKEN_NOT_ALLOWED':
      return t('At least one side of the trading pair must be a common token.');
    case 'INSUFFICIENT_OUTPUT':
      return t('The actual output is below the protected minimum. Increase slippage appropriately or request a fresh quote.');
    case 'EVM_INSUFFICIENT_TOKEN_BALANCE':
      return t('Insufficient token balance. Try again.');
    case 'EVM_INSUFFICIENT_GAS_BALANCE':
      return t('Insufficient native token balance for the value and gas. Try again.');
    case 'EVM_ALLOWANCE_CHANGED':
      return t('Allowance changed. Approve the token again.');
    case 'EVM_ALLOWANCE_NOT_READY':
      return t('Checking allowance');
    case 'EVM_GAS_PRICE_UNAVAILABLE':
      return t('Gas price is unavailable. Try again.');
    case 'EVM_APPROVE_REVERTED':
      return t('The approval transaction reverted.');
    case 'EVM_APPROVE_STATUS_UNKNOWN':
      return t('The approval was submitted and is still pending.');
    case 'EVM_ATOMIC_BATCH_FAILED':
    case 'EVM_ATOMIC_BATCH_UNAVAILABLE':
      return t('The wallet could not complete the atomic batch.');
    case 'EVM_SUBMIT_SLIPPAGE_TOO_HIGH':
    case 'EVM_SUBMIT_SLIPPAGE_REQUIRED':
      return t('Slippage is too high to submit this trade.');
    case 'EVM_SUBMIT_CONTEXT_CHANGED':
    case 'ONCHAIN_ACCOUNT_PROTECTION_STALE':
      return t('The latest quote was updated. Try again.');
  }
}

function findCodeInText(text: string): EvmExecutionErrorCode | undefined {
  const direct = ERROR_CODES.find((code) => text.includes(code));
  if (direct) return direct;
  const normalized = text.toLowerCase();
  if (normalized.includes('insufficient output')) return 'INSUFFICIENT_OUTPUT';
  if (/gas required exceeds allowance|gas cap|exceeds block gas limit|out of gas/.test(normalized)) {
    return 'EVM_ESTIMATE_GAS_FAILED';
  }
  if (
    normalized.includes('transfer amount exceeds allowance') ||
    normalized.includes('insufficient allowance') ||
    normalized.includes('allowance exceeded')
  ) {
    return 'EVM_ALLOWANCE_CHANGED';
  }
  if (
    normalized.includes('transfer amount exceeds balance') ||
    normalized.includes('insufficient token balance')
  ) {
    return 'EVM_INSUFFICIENT_TOKEN_BALANCE';
  }
  if (
    /insufficient funds|insufficient balance|funds for gas|balance.*(?:gas|value)|value.*(?:exceeds|greater than).*balance/.test(
      normalized,
    )
  ) {
    return 'EVM_INSUFFICIENT_GAS_BALANCE';
  }
  return undefined;
}
