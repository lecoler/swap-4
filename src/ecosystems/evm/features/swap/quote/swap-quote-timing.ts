import { logDevEvent } from '../../../../../shared/debug/dev-event-log';

export type SwapQuoteTimingAction =
  | 'token-selector:intent'
  | 'quote-runtime:ready'
  | 'token:selected'
  | 'selection:start'
  | 'selection:resolved'
  | 'amount:intent'
  | 'best-refresh:queued'
  | 'best-refresh:started'
  | 'best-refresh:completed'
  | 'best-refresh:superseded'
  | 'quote:displayed';

interface SwapQuoteTimingCorrelation {
  startedAt: number;
  selectionStartedAt?: number;
  amountIntentAt?: number;
  lastAt: number;
}

interface SwapQuoteTimingInput {
  contextKey: string;
  priority?: 'seed' | 'user';
  amountKey?: string;
  queueDurationMs?: number;
  rpcDurationMs?: number;
  durationMs?: number;
  terminal?: boolean;
}

const MAX_CORRELATIONS = 16;
const correlations = new Map<string, SwapQuoteTimingCorrelation>();
let latestTokenIntentAt: number | undefined;

export function getSwapQuoteTimingNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function buildSwapQuoteTimingContextKey(input: {
  chainId: number;
  tokenIn?: string;
  tokenOut?: string;
  quoteSide?: string;
}): string {
  return [
    input.chainId,
    input.tokenIn?.toLowerCase() ?? 'none',
    input.tokenOut?.toLowerCase() ?? 'none',
    input.quoteSide ?? 'unknown',
  ].join('|');
}

function pruneCorrelations(): void {
  while (correlations.size > MAX_CORRELATIONS) {
    const oldest = correlations.keys().next().value as string | undefined;
    if (!oldest) return;
    correlations.delete(oldest);
  }
}

export function recordSwapQuoteTiming(action: SwapQuoteTimingAction, input: SwapQuoteTimingInput): void {
  if (!__DEV_EVENT_LOG__) return;
  const now = getSwapQuoteTimingNow();
  if (action === 'token-selector:intent') latestTokenIntentAt = now;
  let correlation = correlations.get(input.contextKey);
  if (!correlation) {
    correlation = {
      startedAt: action === 'token:selected' ? latestTokenIntentAt ?? now : now,
      lastAt: now,
    };
    correlations.set(input.contextKey, correlation);
    pruneCorrelations();
  } else {
    correlation.lastAt = now;
  }
  if (action === 'selection:start') correlation.selectionStartedAt = now;
  if (action === 'amount:intent') correlation.amountIntentAt = now;
  const selectionDurationMs = action === 'selection:resolved' && correlation.selectionStartedAt !== undefined
    ? now - correlation.selectionStartedAt
    : undefined;
  const amountToDisplayDurationMs = action === 'quote:displayed' && correlation.amountIntentAt !== undefined
    ? now - correlation.amountIntentAt
    : undefined;
  logDevEvent('swap-quote-timing', action, {
    contextKey: input.contextKey,
    priority: input.priority,
    amountKey: input.amountKey,
    queueDurationMs: input.queueDurationMs,
    rpcDurationMs: input.rpcDurationMs,
    durationMs: input.durationMs,
    selectionDurationMs,
    amountToDisplayDurationMs,
    endToEndDurationMs: now - correlation.startedAt,
  });
  if (input.terminal || action === 'quote:displayed') correlations.delete(input.contextKey);
}

export function clearSwapQuoteTimingForTests(): void {
  correlations.clear();
  latestTokenIntentAt = undefined;
}

export function getSwapQuoteTimingCorrelationCountForTests(): number {
  return correlations.size;
}
