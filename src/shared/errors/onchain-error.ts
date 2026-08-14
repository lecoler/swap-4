import { t } from '../i18n';

function readErrorField(error: unknown, key: string): unknown {
  return typeof error === 'object' && error !== null ? (error as Record<string, unknown>)[key] : undefined;
}

const NESTED_ERROR_KEYS = ['cause', 'error', 'data', 'originalError'] as const;

function collectErrorText(error: unknown, depth = 0): string {
  if (!error || depth > 4) return '';
  const parts = [
    readErrorField(error, 'name'),
    readErrorField(error, 'message'),
    readErrorField(error, 'shortMessage'),
    readErrorField(error, 'details'),
  ].filter((value): value is string => typeof value === 'string');
  const nestedText = NESTED_ERROR_KEYS.map((key) => (
    collectErrorText(readErrorField(error, key), depth + 1)
  ));
  return [...parts, ...nestedText].join(' ');
}

function hasUserRejectedCode(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 4) return false;
  const code = readErrorField(error, 'code');
  if (code === 4001 || code === '4001' || code === 'ACTION_REJECTED') return true;
  return NESTED_ERROR_KEYS.some((key) => (
    hasUserRejectedCode(readErrorField(error, key), depth + 1)
  ));
}

export function isUserRejectedError(error: unknown): boolean {
  if (hasUserRejectedCode(error)) return true;
  const text = collectErrorText(error).toLowerCase();
  return (
    text.includes('user rejected') ||
    text.includes('user denied') ||
    text.includes('rejected the request') ||
    text.includes('userrejectedrequesterror') ||
    text.includes('user cancelled') ||
    text.includes('user canceled') ||
    text.includes('cancelled by user') ||
    text.includes('canceled by user')
  );
}

export function isGasPriceBelowNetworkRequirementError(error: unknown): boolean {
  const text = collectErrorText(error);
  return /fee cap less than block base fee|max fee per gas less than block base fee|gas price (?:is )?too low/iu.test(
    text,
  );
}

function sanitizeOnChainErrorMessage(message: string): string {
  const firstLine = message.split(/\r?\n/, 1)[0]?.trim() ?? '';
  const sensitiveSectionIndex = firstLine.search(
    /\b(?:url|request body|raw call arguments|call arguments|request arguments|contract call|body|details|version)\s*:/i,
  );
  const safePrefix = (sensitiveSectionIndex >= 0 ? firstLine.slice(0, sensitiveSectionIndex) : firstLine)
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/0x[a-f\d]{64,}/gi, '')
    .trim();
  return safePrefix;
}

export function formatOnChainError(error: unknown, fallback = t('Unknown error')): string {
  if (isUserRejectedError(error)) return t('User cancelled');
  const errorText = collectErrorText(error);
  if (/computationalbudgetexceeded|programfailedtocomplete|compute units? exceeded/i.test(errorText)) {
    return t('The Solana transaction needs more compute units. Refresh the quote and try again.');
  }
  if (/solana transaction expired|blockhash not found|block height exceeded/i.test(errorText)) {
    return t('The Solana transaction expired. Refresh the quote and try again.');
  }
  if (isGasPriceBelowNetworkRequirementError(error)) {
    return t('The configured gas price is below the current network requirement.');
  }
  if (error instanceof Error && error.message.trim()) {
    return sanitizeOnChainErrorMessage(error.message) || fallback;
  }

  const message = readErrorField(error, 'message');
  if (typeof message === 'string' && message.trim()) {
    return sanitizeOnChainErrorMessage(message) || fallback;
  }

  const shortMessage = readErrorField(error, 'shortMessage');
  if (typeof shortMessage === 'string' && shortMessage.trim()) {
    return sanitizeOnChainErrorMessage(shortMessage) || fallback;
  }

  return fallback;
}
