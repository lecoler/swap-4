import { useEffect, useRef } from 'preact/hooks';
import type { QuoteRequestContext, QuoteResult } from '../quotes/quote-source';
import type { QuoteSourceRegistry } from '../quotes/quote-source-registry';
import { canPollQuote, QUOTE_POLL_INTERVAL_MS, requestQuoteFromRegistry } from '../quotes/quote-polling';
import { usePageVisibility } from './usePageVisibility';

export interface UseQuotePollingOptions {
  enabled: boolean;
  hasActiveAmount: boolean;
  inputIdle: boolean;
  submitting: boolean;
  estimatedQuoteActive: boolean;
  requestKey: string;
  context?: QuoteRequestContext;
  registry: QuoteSourceRegistry;
  intervalMs?: number;
  loadingDelayMs?: number;
  onPollingChange?: (active: boolean) => void;
  onSuccess: (result: QuoteResult) => void;
}

export function useQuotePolling(options: UseQuotePollingOptions): void {
  const pageVisible = usePageVisibility();
  const successRef = useRef(options.onSuccess);
  const pollingRef = useRef(options.onPollingChange);
  successRef.current = options.onSuccess;
  pollingRef.current = options.onPollingChange;

  useEffect(() => {
    if (!options.context || !options.requestKey) return undefined;
    if (
      !canPollQuote({
        enabled: options.enabled,
        pageVisible,
        hasActiveAmount: options.hasActiveAmount,
        inputIdle: options.inputIdle,
        submitting: options.submitting,
        estimatedQuoteActive: options.estimatedQuoteActive,
      })
    ) {
      return undefined;
    }

    let stopped = false;
    let controller: AbortController | undefined;
    let loadingTimer: number | undefined;
    const intervalMs = options.intervalMs ?? QUOTE_POLL_INTERVAL_MS;
    const loadingDelayMs = options.loadingDelayMs ?? 0;

    const setPollingActive = (active: boolean) => {
      pollingRef.current?.(active);
    };

    const tick = async () => {
      if (stopped || controller) return;
      controller = new AbortController();
      const requestKey = options.requestKey;
      // 用户要求询价轮询状态即时反馈，不做延迟展示。
      if (loadingDelayMs > 0) loadingTimer = window.setTimeout(() => setPollingActive(true), loadingDelayMs);
      else setPollingActive(true);
      try {
        const result = await requestQuoteFromRegistry(options.registry, options.context as QuoteRequestContext, {
          requestKey,
          signal: controller.signal,
        });
        if (!stopped && result.requestKey === requestKey) successRef.current(result);
      } catch {
        // 轮询失败保持静默，避免扰动用户当前看到的报价。
      } finally {
        if (loadingTimer !== undefined) {
          window.clearTimeout(loadingTimer);
          loadingTimer = undefined;
        }
        setPollingActive(false);
        controller = undefined;
      }
    };

    const id = window.setInterval(tick, intervalMs);
    return () => {
      stopped = true;
      window.clearInterval(id);
      if (loadingTimer !== undefined) window.clearTimeout(loadingTimer);
      setPollingActive(false);
      controller?.abort();
    };
  }, [
    options.context,
    options.enabled,
    options.estimatedQuoteActive,
    options.hasActiveAmount,
    options.inputIdle,
    options.intervalMs,
    options.loadingDelayMs,
    options.registry,
    options.requestKey,
    options.submitting,
    pageVisible,
  ]);
}
