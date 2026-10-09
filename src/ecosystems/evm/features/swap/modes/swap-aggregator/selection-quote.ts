import { checkAborted } from '../../../../../../shared/async/abort';
import { SWAP_REFRESH_POLICY } from '../../../../config/quote-lifetime';
import { buildQuoteRate, type QuoteRate } from '../../../../domains/quotes/quote-estimate';
import type { QuoteRequestContext, QuoteResult, QuoteSource } from '../../../../domains/quotes/quote-source';
import type { AggregatorQuoteSource } from '../../../../domains/swap-aggregator/quote-source';

interface Warmup {
  key: string; controller: AbortController; claimed: boolean; waitingForSources: boolean; done: Promise<void>;
}

function waitForWarmup(pending: Promise<void>, signal?: AbortSignal): Promise<void> {
  checkAborted(signal);
  return new Promise((resolve, reject) => {
    const abort = () => { cleanup();reject(new DOMException('Quote cancelled', 'AbortError')); };
    const cleanup = () => signal?.removeEventListener('abort', abort);
    signal?.addEventListener('abort', abort, { once: true });
    void pending.then(() => { cleanup();resolve(); }, (error) => { cleanup();reject(error); });
  });
}

/** Shares the registered quote source, route cache and candidate flights. Never exposes a seed as executable. */
export function withSelectionQuote(source: AggregatorQuoteSource, scope: (context: QuoteRequestContext) => string): QuoteSource {
  const quote = source.quote.bind(source);
  const rates = new Map<string, QuoteRate>();
  let warmup: Warmup | undefined;
  const read = (context: QuoteRequestContext) => {
    const rate = rates.get(scope(context)), age = rate ? Date.now() - rate.updatedAt : -1;
    return rate && age >= 0 && age < SWAP_REFRESH_POLICY.routeRediscoveryMs ? rate : undefined;
  };
  const remember = (key: string, result: QuoteResult, kind: QuoteRate['source']) => {
    if (!result.previewRequest || !result.preview) return undefined;
    const rate = buildQuoteRate(result.previewRequest, result.preview, kind);
    if (rate) {
      rates.delete(key);rates.set(key, rate);
      while (rates.size > 48) rates.delete(rates.keys().next().value!);
    }
    return rate;
  };
  return Object.assign(source, {
    selection: {
      async readRate(context: QuoteRequestContext) { return read(context); },
      async warmup(context: QuoteRequestContext, options: { signal: AbortSignal; onRate: (rate: QuoteRate) => void }) {
        checkAborted(options.signal);
        const key = scope(context), cached = read(context);
        if (cached) { options.onRate(cached);return; }
        if (warmup?.key !== key || warmup.controller.signal.aborted) {
          warmup?.controller.abort();
          const entry: Warmup = { key, controller: new AbortController(), claimed: false, waitingForSources: false, done: Promise.resolve() };
          warmup = entry;
          const abort = () => entry.controller.abort();
          options.signal.addEventListener('abort', abort, { once: true });
          entry.done = quote(context, { requestKey: `selection:${key}`, signal: entry.controller.signal,
            firstOnly: true, sourceLease: options.signal,
            onSourceWait: (waiting) => {
              entry.waitingForSources = waiting;
              if (waiting && entry.claimed) entry.controller.abort();
            },
            beforeSearch: () => { if (entry.claimed) entry.controller.abort();checkAborted(entry.controller.signal); },
          }).then((result) => {
            if (!entry.controller.signal.aborted && scope(context) === key) remember(key, result, 'seed');
          }).catch(() => undefined).finally(() => {
            options.signal.removeEventListener('abort', abort);
            if (warmup === entry) warmup = undefined;
          });
        }
        const entry = warmup;
        await waitForWarmup(entry.done, options.signal);
        const rate = read(context);
        if (!entry.claimed && rate && !options.signal.aborted) options.onRate(rate);
      },
    },
    async quote(context, options) {
      checkAborted(options.signal);
      const key = scope(context), pending = warmup;
      if (pending && pending.key === key && !pending.controller.signal.aborted) {
        // If discovery is pending, skip its seed search. If the seed RPC is already
        // running, finish it once and reuse the route instead of duplicating work.
        pending.claimed = true;
        if (pending.waitingForSources) pending.controller.abort();
        await waitForWarmup(pending.done, options.signal);
      } else if (pending) pending.controller.abort();
      checkAborted(options.signal);
      return quote(context, { ...options, onProgress: (result) => {
        if (!options.signal?.aborted && scope(context) === key) remember(key, result, 'confirmed');
        options.onProgress?.(result);
      } }).then((result) => {
        if (!options.signal?.aborted && scope(context) === key) remember(key, result, 'confirmed');
        return result;
      });
    },
  } satisfies Partial<QuoteSource>);
}
