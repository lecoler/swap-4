import { isRetryableRouteFiRpcError } from '../../../domains/routefi/onchain/rpc-error-policy';

function readErrorValue(error: unknown, key: string): unknown {
  return typeof error === 'object' && error !== null ? (error as Record<string, unknown>)[key] : undefined;
}

function collectErrorText(error: unknown, depth = 0): string {
  if (!error || depth > 4) return '';
  const text = [
    readErrorValue(error, 'name'),
    readErrorValue(error, 'message'),
    readErrorValue(error, 'shortMessage'),
    readErrorValue(error, 'details'),
  ].filter((value): value is string => typeof value === 'string').join(' ');
  return `${text} ${collectErrorText(readErrorValue(error, 'cause'), depth + 1)}`.trim();
}

export function isTransientQuoteError(error: unknown): boolean {
  if (isRetryableRouteFiRpcError(error)) return true;
  const status = readErrorValue(error, 'status');
  if (status === 429 || status === 502 || status === 503 || status === 504) return true;
  const text = collectErrorText(error).toLowerCase();
  return /429|timeout|timed out|network|fetch failed|socket|connection|temporarily unavailable|rate limit/.test(text);
}
