import { checkAborted } from '../../../../../../shared/async/abort';
import { decimalToUnits } from '../../../../../../shared/amount';
import { SWAP_REFRESH_POLICY } from '../../../../config/quote-lifetime';
import { buildQuoteRate, type QuoteRate } from '../../../../domains/quotes/quote-estimate';
import type { QuoteRequestContext, QuoteResult, QuoteSource } from '../../../../domains/quotes/quote-source';
import type { AggregatorQuoteSource } from '../../../../domains/swap-aggregator/quote-source';
import { sharePendingAggregatorQuote } from './pending-quote';
import { assertAdapterConfig, quoteConfigReady, waitForQuoteConfig } from '../../../../domains/swap-aggregator/adapter-config';

interface Warmup {
  key: string; amount: string; controller: AbortController; claimed: boolean; waitingForSources: boolean; done: Promise<void>;
}

function activeAmount(context: QuoteRequestContext): string {
  const eo = context.quoteSide === 'exactOut';
  return decimalToUnits(eo ? context.receiveAmount : context.payAmount,
    (eo ? context.outputToken : context.inputToken).decimals);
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
export function withSelectionQuote(source: AggregatorQuoteSource, scope: (context: QuoteRequestContext) => string,
  streamsQuotes: (context: QuoteRequestContext) => boolean = () => false): QuoteSource {
  const quote = source.quote.bind(source);
  const pendingQuote = sharePendingAggregatorQuote(quote, (context) => `${scope(context)}:${activeAmount(context)}`);
  const rates = new Map<string, { rate: QuoteRate; amount: string }>();
  let warmup: Warmup | undefined;
  const read = (key: string) => {
    const entry = rates.get(key), age = entry ? Date.now() - entry.rate.updatedAt : -1;
    return entry && age >= 0 && age < SWAP_REFRESH_POLICY.routeRediscoveryMs ? entry : undefined;
  };
  const remember = (key: string, result: QuoteResult, kind: QuoteRate['source'], context: QuoteRequestContext) => {
    if (!result.previewRequest || !result.preview) return;
    const rate = buildQuoteRate(result.previewRequest, result.preview, kind);
    if (rate) {
      rates.delete(key);rates.set(key, { rate: { ...rate, priceQuote: result }, amount: activeAmount(context) });
      if (rates.size > 48) rates.delete(rates.keys().next().value!);
    }
  };
  return Object.assign(source, {
    selection: {
      async readRate(context: QuoteRequestContext) {
        if (!quoteConfigReady()) await waitForQuoteConfig(context.chainId);
        assertAdapterConfig(context.chainId);return read(scope(context))?.rate;
      },
      async warmup(context: QuoteRequestContext, options: { signal: AbortSignal; onRate: (rate: QuoteRate) => void }) {
        if (!quoteConfigReady()) await waitForQuoteConfig(context.chainId);
        assertAdapterConfig(context.chainId);
        checkAborted(options.signal);
        const key = scope(context), cached = read(key);
        const amount = activeAmount(context);
        if (cached?.amount === amount) { options.onRate(cached.rate);return; }
        if (streamsQuotes(context)) {
          // The server owns fast/full comparison. A same-amount user request joins
          // this flight instead of cancelling the stream and repeating its POST.
          let published = false;
          const record = (result: QuoteResult) => {
            if (options.signal.aborted) return;
            const currentKey = scope(context);
            remember(currentKey, result, 'seed', context);
            const rate = read(currentKey)?.rate;
            if (rate) { published = true;options.onRate(rate); }
          };
          await pendingQuote(context, { requestKey: `selection:${key}`, signal: options.signal, onProgress: record })
            .then((result) => { if (!published) record(result); })
            // Optional warmup failure publishes no estimate. An explicitly cancelled
            // selection still rejects; actual-amount callers receive their own error.
            .catch(() => checkAborted(options.signal));
          return;
        }
        if (warmup?.key !== key || warmup.amount !== amount || warmup.controller.signal.aborted) {
          warmup?.controller.abort();
          const entry: Warmup = { key, amount, controller: new AbortController(), claimed: false, waitingForSources: false, done: Promise.resolve() };
          warmup = entry;
          const abort = () => entry.controller.abort();
          options.signal.addEventListener('abort', abort, { once: true });
          entry.done = quote(context, { requestKey: `selection:${key}`, signal: entry.controller.signal,
            firstOnly: true, sourceLease: options.signal,
            onSourceWait: (waiting) => {
              entry.waitingForSources = waiting;
              if (waiting && entry.claimed) entry.controller.abort();
            },
            beforeSearch: () => { if (entry.claimed) entry.controller.abort(); },
          }).then((result) => {
            if (!entry.controller.signal.aborted && scope(context) === key) remember(key, result, 'seed', context);
          }).catch(() => undefined).finally(() => {
            options.signal.removeEventListener('abort', abort);
            if (warmup === entry) warmup = undefined;
          });
        }
        const entry = warmup;
        await waitForWarmup(entry.done, options.signal);
        const cachedRate = read(scope(context));
        if (!entry.claimed && cachedRate?.amount === amount && !options.signal.aborted) options.onRate(cachedRate.rate);
      },
    },
    async quote(context, options) {
      if (!quoteConfigReady()) await waitForQuoteConfig(context.chainId);
      assertAdapterConfig(context.chainId);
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
      const record = (result: QuoteResult) => {
        assertAdapterConfig(context.chainId);
        if (!options.signal?.aborted && scope(context) === key) remember(key, result, 'confirmed', context);
        return result;
      };
      return pendingQuote(context, { ...options, onProgress: (result) => { record(result);options.onProgress?.(result); } }).then(record);
    },
  } satisfies Partial<QuoteSource>);
}
