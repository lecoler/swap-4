import { t } from '../i18n';

function readErrorField(error: unknown, key: string): unknown {
  return typeof error === 'object' && error !== null ? (error as Record<string, unknown>)[key] : undefined;
}

function collectErrorText(error: unknown, depth = 0): string {
  if (!error || depth > 4) return '';
  const parts = [
    readErrorField(error, 'name'),
    readErrorField(error, 'message'),
    readErrorField(error, 'shortMessage'),
    readErrorField(error, 'details'),
  ].filter((value): value is string => typeof value === 'string');
  const causeText = collectErrorText(readErrorField(error, 'cause'), depth + 1);
  return [...parts, causeText].join(' ');
}

export function isUserRejectedError(error: unknown): boolean {
  const code = readErrorField(error, 'code');
  if (code === 4001 || code === '4001' || code === 'ACTION_REJECTED') return true;
  const text = collectErrorText(error).toLowerCase();
  return (
    text.includes('user rejected') ||
    text.includes('user denied') ||
    text.includes('rejected the request') ||
    text.includes('userrejectedrequesterror')
  );
}

export function formatOnChainError(error: unknown, fallback = t('swap.unknownError')): string {
  if (isUserRejectedError(error)) return t('swap.userRejected');
  if (error instanceof Error && error.message.trim()) return error.message;

  const message = readErrorField(error, 'message');
  if (typeof message === 'string' && message.trim()) return message;

  const shortMessage = readErrorField(error, 'shortMessage');
  if (typeof shortMessage === 'string' && shortMessage.trim()) return shortMessage;

  return fallback;
}
