// Only fixed, non-sensitive codes may leave the Graph transport.
export class GraphError extends Error {
  constructor(message, status = 502, retryAfter, keyFailure) {
    super(message);this.status = status;this.retryAfter = retryAfter;this.keyFailure = keyFailure;
  }
}

export function retrySeconds(value, now = Date.now()) {
  if (typeof value !== 'string') return;
  const seconds = /^\d{1,8}$/.test(value) ? Number(value)
    : /^[A-Za-z]{3}, /.test(value) ? Math.ceil((Date.parse(value) - now) / 1000) : NaN;
  return Number.isFinite(seconds) ? Math.max(0, seconds) : undefined;
}

// Exact Gateway auth messages, not substring matching on query/indexer errors.
// https://github.com/graphprotocol/gateway-x/blob/main/src/auth.rs
// https://github.com/graphprotocol/gateway-x/blob/main/src/errors.rs
export function keyFailureOf(status, result) {
  if (![200, 400, 401, 402, 403].includes(status) || result?.data != null
    || !Array.isArray(result?.errors) || result.errors.length !== 1) return;
  const message = result.errors[0]?.message;
  if (typeof message !== 'string') return;
  const reason = message.replace(/^auth error: /, '');
  if (reason === 'spend limit exceeded for this API key'
    || reason === 'payment required for subsequent requests for this API key') return 'quota';
  if (reason === 'API key not found' || reason === 'malformed API key') return 'invalid';
}
