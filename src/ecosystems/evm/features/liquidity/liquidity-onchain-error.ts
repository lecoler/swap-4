import {
  formatOnChainError,
  isGasPriceBelowNetworkRequirementError,
  isUserRejectedError,
} from '../../../../shared/errors/onchain-error';
import { t } from '../../../../shared/i18n';

function readErrorField(error: unknown, key: string): unknown {
  return typeof error === 'object' && error !== null
    ? (error as Record<string, unknown>)[key]
    : undefined;
}

function collectErrorText(error: unknown, depth = 0): string {
  if (!error || depth > 6) return '';
  if (typeof error === 'string') return error;
  if (typeof error !== 'object') return '';
  return [
    readErrorField(error, 'message'),
    readErrorField(error, 'shortMessage'),
    readErrorField(error, 'details'),
    collectErrorText(readErrorField(error, 'cause'), depth + 1),
    collectErrorText(readErrorField(error, 'error'), depth + 1),
  ].filter((value): value is string => typeof value === 'string').join(' ');
}

function collectErrorDetails(error: unknown, depth = 0): string[] {
  if (!error || depth > 6) return [];
  if (typeof error === 'string') {
    const match = error.match(/\bDetails\s*:\s*([\s\S]*?)(?=\s*Version\s*:|$)/i);
    return match?.[1] ? [match[1]] : [];
  }
  if (typeof error !== 'object') return [];
  const details = readErrorField(error, 'details');
  const message = readErrorField(error, 'message');
  return [
    ...(typeof details === 'string' ? [details] : []),
    ...(typeof message === 'string' ? collectErrorDetails(message, depth + 1) : []),
    ...collectErrorDetails(readErrorField(error, 'cause'), depth + 1),
    ...collectErrorDetails(readErrorField(error, 'error'), depth + 1),
  ];
}

function sanitizeErrorDetails(details: string): string {
  const sensitiveSectionIndex = details.search(
    /\b(?:url|request body|raw call arguments|call arguments|request arguments|contract call|body)\s*:/i,
  );
  const safe = (sensitiveSectionIndex >= 0 ? details.slice(0, sensitiveSectionIndex) : details)
    .replace(/\bVersion\s*:\s*(?:viem|wagmi)@[\w.-]+/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/(?:from|to|data|input|calldata)\s*:\s*0x[a-f\d]+/gi, '')
    .replace(/0x[a-f\d]{64,}/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return safe.length > 600 ? `${safe.slice(0, 597)}...` : safe;
}

export function formatLiquidityOnChainError(
  error: unknown,
  fallback = t('Unknown error'),
): string {
  if (isUserRejectedError(error)) return t('User cancelled');
  if (isGasPriceBelowNetworkRequirementError(error)) {
    return t('The configured gas price is below the current network requirement.');
  }
  const collectedText = collectErrorText(error);
  if (
    /transaction creation failed/i.test(collectedText)
    && /there is a pending request|request after it (?:is )?resolved/i.test(collectedText)
  ) {
    return t('Transaction creation failed. There is a pending request. Please try again after it is resolved.');
  }
  if (
    /TransferHelper\s*:?\s*TRANSFER_FROM_FAILED/i.test(collectedText)
    || /TransferHelper::transferFrom:\s*transferFrom failed/i.test(collectedText)
  ) {
    return t('The token transfer failed. Check the latest balance and allowance; the token contract may also restrict this amount or address.');
  }
  if (/PancakeRouter:\s*INSUFFICIENT_[AB]_AMOUNT/i.test(collectedText)) {
    return t('The pool ratio changed beyond your slippage limit. Refresh the pair or increase the slippage limit.');
  }

  const summary = formatOnChainError(error, fallback);
  const detail = collectErrorDetails(error)
    .map(sanitizeErrorDetails)
    .find((value) => Boolean(value) && value !== summary);
  return detail ? `${summary}\n${t('Details')}: ${detail}` : summary;
}
