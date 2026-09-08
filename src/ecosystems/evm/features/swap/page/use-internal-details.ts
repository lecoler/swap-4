import { useEffect, useRef } from 'preact/hooks';
import { globalRefreshScheduler } from '../../../../../shared/scheduler/global-refresh-scheduler';
import { getSwapRefreshIntervalMs } from '../../../config/quote-lifetime';
import { loadBscInternalAggregatorDetails } from '../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-details';
import type { InternalQuoteDetails } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/trading/types';
import type { InternalModeInitState } from './swap-page-types';

export interface InternalDetailsState {
  key: string;
  details: InternalQuoteDetails;
}

interface InternalDetailsInput {
  chainId: number;
  state?: InternalModeInitState;
  tokenIn?: Token;
  tokenOut?: Token;
  onDetails: (value: InternalDetailsState) => void;
}

/** 选币初始化完成即预取；不依赖金额、报价或账户模拟，刷新失败保留同上下文旧值。 */
export function useInternalDetails(input: InternalDetailsInput): void {
  const latest = useRef(input);
  latest.current = input;
  const cache = useRef(new Map<string, { details: InternalQuoteDetails; updatedAt: number }>());
  const key = input.state?.aggregatorIntent ? input.state.key : '';
  const revision = input.state?.aggregatorIntentKey;

  useEffect(() => {
    const { chainId, state, tokenIn, tokenOut } = latest.current;
    if (!key || !state?.aggregatorIntent || !tokenIn || !tokenOut) return;
    let active = true;
    const cacheKey = `${key}:${revision ?? ''}`;
    const intervalMs = getSwapRefreshIntervalMs(chainId, 'internalDetails');
    const publish = (details: InternalQuoteDetails) => {
      if (active) latest.current.onDetails({ key, details });
    };
    const cached = cache.current.get(cacheKey);
    if (cached) publish(cached.details);
    const task = globalRefreshScheduler.register({
      id: 'evm-swap-internal-details', intervalMs, visibleOnly: true,
      runImmediately: !cached || Date.now() - cached.updatedAt >= intervalMs,
      run: async () => {
        try {
          const details = await loadBscInternalAggregatorDetails({
            context: { chainId, inputToken: tokenIn, outputToken: tokenOut },
            match: state.match, intent: state.aggregatorIntent!,
          });
          if (!active) return;
          cache.current.delete(cacheKey);
          cache.current.set(cacheKey, { details, updatedAt: Date.now() });
          if (cache.current.size > 16) cache.current.delete(cache.current.keys().next().value!);
          publish(details);
        } catch {
          // 展示失败不清空已有详情，不改动交易状态；下个刷新周期重试。
        }
      },
    });
    return () => { active = false; task.unregister(); };
  }, [key, revision, input.chainId]);
}
