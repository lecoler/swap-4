import { useEffect, useRef } from 'preact/hooks';
import { globalRefreshScheduler } from '../../../../../shared/scheduler/global-refresh-scheduler';
import { getSwapRefreshIntervalMs } from '../../../config/quote-lifetime';
import type { HandlerTaxResult } from '../../../domains/handler/handler-tax-rules';
import type { PathTaxProbe } from '../../../domains/trading/trade-adapter';
import { validTaxBps } from '../../../domains/trading/tax-evidence';
import type { UseHandlerTaxEffectInput } from './use-handler-tax-effect';

/** Schedules a mode capability; no protocol decoding, balance or allowance requirement. */
export function useModePathTax(input: UseHandlerTaxEffectInput): boolean {
  const scope = [input.activeSwapMode, input.chainId, input.wallet?.account?.toLowerCase() ?? '', input.quoteSide,
    input.tokenIn?.address.toLowerCase() ?? '', input.tokenOut?.address.toLowerCase() ?? ''].join(':');
  const retained = useRef<{ scope: string; probe?: PathTaxProbe }>({ scope });
  if (retained.current.scope !== scope) retained.current = { scope };
  // A transient quote gap must not clear the public sample or enable a legacy fallback.
  if (input.quoteResult) retained.current.probe = input.quoteResult.presentation?.pathTaxProbe;
  const probe = retained.current.probe;
  const managed = Boolean(probe);
  const latest = useRef({ input, scope, probe });
  latest.current = { input, scope, probe };
  const last = useRef<{ scope: string; result: HandlerTaxResult }>();

  useEffect(() => {
    if (!probe) return;
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && latest.current.scope === scope && latest.current.probe?.key === probe.key;
    const publish = (result: HandlerTaxResult | null) => { if (current()) latest.current.input.setHandlerTaxDetails(result); };
    const previous = last.current?.scope === scope ? last.current.result : undefined;
    publish(previous ? { ...previous, freshness: 'stale', readiness: 'display-only', trustedBuyTaxBps: undefined } : null);
    input.setHandlerTaxLoading(false);
    const task = globalRefreshScheduler.register({
      id: 'evm-swap-mode-path-tax', intervalMs: getSwapRefreshIntervalMs(input.chainId, 'dynamicTax'), visibleOnly: true,
      enabled: () => {
        const now = latest.current.input;
        return current() && now.hasActiveAmount && now.isPreviewFresh && Boolean(now.tokenIn && now.tokenOut)
          && now.quoteResult?.requestKey === now.currentQuoteKey && now.quoteResult?.presentation?.pathTaxProbe?.key === probe.key;
      },
      run: async () => {
        const now = latest.current;
        if (!current() || !now.probe) return;
        now.input.setHandlerTaxLoading(true);
        try {
          const result = await now.probe.measure(controller.signal);
          if (!current()) return;
          if (result?.source === 'path-simulation' && validTaxBps(result.bps)) {
            const value: HandlerTaxResult = { status: 'success', buyTaxBps: result.bps, sellTaxBps: null, transferTaxBps: null,
              statusBits: 1, failedStage: 0, freshness: 'fresh', readiness: 'trusted-exact', trustedBuyTaxBps: result.bps };
            last.current = { scope, result: value };publish(value);
          } else throw new Error('PATH_TAX_UNAVAILABLE');
        } catch {
          const known = last.current?.scope === scope ? last.current.result : undefined;
          publish(known ? { ...known, freshness: 'stale', readiness: 'display-only', trustedBuyTaxBps: undefined }
            : { status: 'unavailable', buyTaxBps: null, sellTaxBps: null, transferTaxBps: null, statusBits: 0, failedStage: 0 });
        } finally { if (current()) latest.current.input.setHandlerTaxLoading(false); }
      },
    });
    // Let the first quote paint and coalesce rapid route changes before starting RPC work.
    const timer = window.setTimeout(() => task.runNow(), 300);
    return () => { controller.abort(); window.clearTimeout(timer); task.unregister(); };
  }, [scope, probe?.key]);
  return managed;
}
