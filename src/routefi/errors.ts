import { t } from '../i18n';

export class RouteFiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'RouteFiError';
  }
}

function readErrorField(error: unknown, key: string): unknown {
  return typeof error === 'object' && error !== null ? (error as Record<string, unknown>)[key] : undefined;
}

function collectErrorText(error: unknown, depth = 0): string {
  if (!error || depth > 3) return '';
  const parts = [
    readErrorField(error, 'name'),
    readErrorField(error, 'message'),
    readErrorField(error, 'shortMessage'),
    readErrorField(error, 'details'),
  ].filter((value): value is string => typeof value === 'string');
  const causeText = collectErrorText(readErrorField(error, 'cause'), depth + 1);
  return [...parts, causeText].join(' ');
}

function isUserRejectedError(error: unknown): boolean {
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

export function friendlyError(error: unknown): string {
  if (isUserRejectedError(error)) return t('swap.userRejected');
  if (error instanceof RouteFiError) {
    if (error.status === 429) return t('swap.rateLimited');
    if (error.code === 'NO_ROUTE') return t('swap.noRoute');
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return t('swap.unknownError');
}
