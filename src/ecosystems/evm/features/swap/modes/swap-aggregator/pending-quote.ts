import { checkAborted } from '../../../../../../shared/async/abort';
import { getQuoteCacheTtlMs } from '../../../../config/quote-lifetime';
import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult } from '../../../../domains/quotes/quote-source';
import { aggregatorSwapRequest, type AggregatorQuoteOptions } from '../../../../domains/swap-aggregator/quote-source';
import { isAggregatorQuote } from '../../../../domains/swap-aggregator/types';
import { COLD_QUOTE_BURST_WINDOW_MS } from '../../quote/quote-request-policy';

/** A limit-only change rebinds the result, never its priced amount or timestamp. */
function bindResult(result: QuoteResult, context: QuoteRequestContext, requestKey: string): QuoteResult {
  if (!isAggregatorQuote(result.raw)) throw Error('AGGREGATOR_QUOTE_REQUIRED');
  const raw = result.raw, request = aggregatorSwapRequest(context, raw.quote, raw.request.recipient);
  const eo = context.quoteSide === 'exactOut';
  return { ...result, requestKey,
    minReceiveAmount: eo ? undefined : request.limit.toString(), maxPayAmount: eo ? request.limit.toString() : undefined,
    raw: { ...raw, context, request },
    previewRequest: result.previewRequest && { ...result.previewRequest, slippageBps: context.slippageBps },
    preview: result.preview && { ...result.preview, previewQuoteId: `${requestKey}:${raw.routeHash}`,
      amountOutMin: eo ? undefined : request.limit.toString(), maxAmountIn: eo ? request.limit.toString() : undefined },
  };
}

/** One in-flight search per pricing identity. No settled-result cache or extra RPC. */
export function sharePendingAggregatorQuote(
  quote: (context: QuoteRequestContext, options: AggregatorQuoteOptions) => Promise<QuoteResult>,
  identity: (context: QuoteRequestContext) => string,
) {
  type Listener = { progress: (result: QuoteResult) => void; resolve: (result: QuoteResult) => void; reject: (error: unknown) => void };
  type Flight = { key: string; controller: AbortController; listeners: Set<Listener>; latest?: QuoteResult; release?: ReturnType<typeof setTimeout> };
  let current: Flight | undefined;
  return (context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult> => {
    checkAborted(options.signal);
    const key = identity(context);
    if (current?.key !== key || current.controller.signal.aborted) {
      current?.controller.abort();
      if (current?.release) clearTimeout(current.release);
      const flight: Flight = { key, controller: new AbortController(), listeners: new Set() };
      current = flight;
      const finish = () => {
        if (flight.release) clearTimeout(flight.release);
        if (current === flight) current = undefined;
      };
      void Promise.resolve().then(() => quote(context, { ...options, signal: flight.controller.signal,
        onPrepared: () => { flight.key = identity(context); },
        onProgress: result => { flight.latest = result;for (const listener of flight.listeners) listener.progress(result); },
      })).then(result => { finish();for (const listener of flight.listeners) listener.resolve(result); })
        .catch(error => { finish();for (const listener of flight.listeners) listener.reject(error); });
    }
    const flight = current;
    if (flight.release) { clearTimeout(flight.release);flight.release = undefined; }
    return new Promise((resolve, reject) => {
      const cleanup = () => { options.signal?.removeEventListener('abort', abort);flight.listeners.delete(listener); };
      const listener: Listener = {
        progress: result => options.onProgress?.(bindResult(result, context, options.requestKey)),
        resolve: result => { const bound = bindResult(result, context, options.requestKey);cleanup();resolve(bound); },
        reject: error => { cleanup();reject(error); },
      };
      const abort = () => {
        cleanup();reject(new DOMException('Quote cancelled', 'AbortError'));
        // The existing input debounce replaces a limit-only request shortly after cleanup.
        // Different pricing identities cancel immediately; clearing/leaving releases after this window.
        if (!flight.listeners.size) flight.release = setTimeout(() => flight.controller.abort(), COLD_QUOTE_BURST_WINDOW_MS);
      };
      flight.listeners.add(listener);options.signal?.addEventListener('abort', abort, { once: true });
      const latest = flight.latest;
      if (latest && isAggregatorQuote(latest.raw)) {
        const age = Date.now() - latest.raw.createdAt;
        if (age >= 0 && age < getQuoteCacheTtlMs(context.chainId)) listener.progress(latest);
      }
    });
  };
}
