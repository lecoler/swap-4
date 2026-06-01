export interface QuoteTimingMark {
  label: string;
  startedAt: number;
  enabled: boolean;
  now: () => number;
}

export interface QuoteTimingOptions {
  enabled?: boolean;
  now?: () => number;
}

export interface QuoteTimingExtra {
  [key: string]: string | number | boolean | undefined;
}

function defaultNow(): number {
  return performance.now();
}

function quoteTimingEnabled(): boolean {
  return import.meta.env.DEV || import.meta.env.VITE_DEBUG_QUOTE_TIMING === 'true';
}

export function startQuoteTiming(label: string, options: QuoteTimingOptions = {}): QuoteTimingMark {
  const now = options.now ?? defaultNow;
  return {
    label,
    startedAt: now(),
    enabled: options.enabled ?? quoteTimingEnabled(),
    now,
  };
}

export function finishQuoteTiming(mark: QuoteTimingMark, extra: QuoteTimingExtra = {}): number {
  const elapsedMs = Math.round(mark.now() - mark.startedAt);
  if (mark.enabled) {
    // 仅用于开发期定位报价慢点，不参与报价、签名或交易提交逻辑。
    console.debug('[quote-timing]', mark.label, { elapsedMs, ...extra });
  }
  return elapsedMs;
}
