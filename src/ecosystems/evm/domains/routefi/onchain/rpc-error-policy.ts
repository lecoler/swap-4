export type RouteFiRpcFailureKind = 'business' | 'incompatible' | 'transient';

function readNestedValue(
  error: unknown,
  key: 'code' | 'data' | 'status',
  depth = 0,
): unknown {
  if (!error || typeof error !== 'object' || depth > 8) return undefined;
  const value = error as {
    cause?: unknown;
    code?: unknown;
    data?: unknown;
    status?: unknown;
  };
  if (value[key] !== undefined) {
    if (key === 'data' && value.data && typeof value.data === 'object') {
      const nested = readNestedValue(value.data, key, depth + 1);
      if (nested !== undefined) return nested;
    }
    return value[key];
  }
  return readNestedValue(value.cause, key, depth + 1);
}

function collectErrorText(error: unknown, depth = 0): string {
  if (typeof error === 'string') return error;
  if (!error || typeof error !== 'object' || depth > 8) return '';
  const value = error as {
    cause?: unknown;
    details?: unknown;
    message?: unknown;
    name?: unknown;
    shortMessage?: unknown;
  };
  return [value.name, value.message, value.shortMessage, value.details, collectErrorText(value.cause, depth + 1)]
    .filter((item): item is string => typeof item === 'string')
    .join(' ')
    .toLowerCase();
}

function hasNonEmptyRevertData(error: unknown): boolean {
  const data = readNestedValue(error, 'data');
  return typeof data === 'string' && data.startsWith('0x') && data !== '0x';
}

export function classifyRouteFiRpcFailure(error: unknown): RouteFiRpcFailureKind {
  const text = collectErrorText(error);
  const code = readNestedValue(error, 'code');
  const hasRevertData = hasNonEmptyRevertData(error);

  if (/execution reverted|gas required exceeds allowance|out of gas|gas cap|exceeds block gas limit/.test(text)) {
    return hasRevertData ? 'business' : 'incompatible';
  }
  if (
    /timeout|timed out|aborted|network|fetch failed|socket|connection|429|rate limit|too many requests|http 5\d\d|missing trie node|header not found|state unavailable|not supported|response too large/.test(text)
  ) {
    return 'transient';
  }
  if (code === 3 && !hasRevertData) return 'incompatible';
  if (code === 3) return 'business';
  if (typeof code === 'number' && code <= -32000) return 'transient';
  return 'transient';
}

export function isRetryableRouteFiRpcError(error: unknown): boolean {
  if (classifyRouteFiRpcFailure(error) === 'business') return false;

  const text = collectErrorText(error);
  const code = readNestedValue(error, 'code');
  const status = readNestedValue(error, 'status');

  if (typeof status === 'number' && (status === 429 || status >= 500)) return true;
  if (code === 3 || (typeof code === 'number' && code <= -32000)) return true;

  return (
    /rpcrequesterror|httprequesterror|rpc request failed|http request failed|routefi_rpc_empty_result/.test(text)
    || /timeout|timed out|aborted|network|fetch failed|socket|connection|temporarily unavailable|rate limit|too many requests|missing trie node|header not found|state unavailable|response too large/.test(text)
    || /execution reverted|gas required exceeds allowance|out of gas|gas cap|exceeds block gas limit/.test(text)
  );
}
