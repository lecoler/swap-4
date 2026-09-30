import { useEffect, useRef, useState } from 'preact/hooks';
import { globalRefreshScheduler } from '../../../../../shared/scheduler/global-refresh-scheduler';
import { getSwapRefreshIntervalMs } from '../../../config/quote-lifetime';
import type { MarketDetailsBinding, MarketDetailsContext, MarketDetailsSnapshot } from '../../../domains/trading/market-details';
import type { Token } from '../../../domains/trading/types';

function matches(binding: MarketDetailsBinding | undefined, context: MarketDetailsContext): binding is MarketDetailsBinding {
  const addresses = binding?.tokenAddresses.map((address) => address.toLowerCase());
  return binding?.chainId === context.chainId && context.tokenIn.chainId === context.chainId
    && context.tokenOut.chainId === context.chainId
    && Boolean(addresses?.includes(context.tokenIn.address.toLowerCase()) && addresses.includes(context.tokenOut.address.toLowerCase()));
}

function validSnapshot(value: MarketDetailsSnapshot, binding: MarketDetailsBinding): boolean {
  return value.chainId === binding.chainId && value.sourceId === binding.sourceId && value.revision === binding.revision
    && binding.tokenAddresses.every((address) => value.tokenAddresses.some((token) => token.toLowerCase() === address.toLowerCase()))
    && value.details.every((item) => binding.tokenAddresses.some((address) => address.toLowerCase() === item.tokenAddress.toLowerCase()));
}

/** 公开详情只随链、来源修订和币对刷新；金额、账户、方向不触发额外读取。 */
export function useMarketDetails(input: {
  chainId: number; tokenIn?: Token; tokenOut?: Token; binding?: MarketDetailsBinding; bindingPending?: boolean;
}): MarketDetailsSnapshot | undefined {
  const latest = useRef(input);
  latest.current = input;
  const pairKey = input.tokenIn && input.tokenOut
    ? [input.chainId, ...[input.tokenIn.address.toLowerCase(), input.tokenOut.address.toLowerCase()].sort()].join(':') : '';
  const context = input.tokenIn && input.tokenOut ? { chainId: input.chainId, tokenIn: input.tokenIn, tokenOut: input.tokenOut } : undefined;
  const explicit = context && matches(input.binding, context) ? input.binding : undefined;
  const retained = useRef<{ pairKey: string; binding: MarketDetailsBinding }>();
  if (explicit) retained.current = { pairKey, binding: explicit };
  const pendingBinding = input.bindingPending && retained.current?.pairKey === pairKey && context && matches(retained.current.binding, context)
    ? retained.current.binding : undefined;
  const [selected, setSelected] = useState<{ pairKey: string; binding?: MarketDetailsBinding }>();
  const selectedBinding = selected?.pairKey === pairKey && context && matches(selected.binding, context) ? selected.binding : undefined;
  const binding = explicit ?? pendingBinding ?? selectedBinding;
  const cache = useRef(new Map<string, MarketDetailsSnapshot>());
  const [, refreshView] = useState(0);

  useEffect(() => {
    if (!pairKey || explicit || input.bindingPending) return;
    let active = true;
    const { tokenIn, tokenOut, chainId } = latest.current;
    if (!tokenIn || !tokenOut) return;
    const ctx = { chainId, tokenIn, tokenOut };
    void import('../modes/quote-registry').then(({ getSwapQuoteRegistry }) => getSwapQuoteRegistry().list()).then((sources) => {
      if (!active) return;
      for (const source of sources) {
        const candidate = source.details?.bind(ctx);
        if (candidate && candidate.sourceId === source.id && matches(candidate, ctx)) {
          setSelected({ pairKey, binding: candidate });
          return;
        }
      }
      setSelected({ pairKey });
    }).catch(() => { if (active) setSelected({ pairKey }); });
    return () => { active = false; };
  }, [pairKey, explicit?.id, explicit?.revision, input.bindingPending]);

  const key = binding ? [pairKey, binding.sourceId, binding.revision, binding.id].join(':') : '';
  if (binding?.initial?.status === 'ready' && validSnapshot(binding.initial, binding)
    && binding.initial.updatedAt > (cache.current.get(key)?.updatedAt ?? 0)) cache.current.set(key, binding.initial);
  if (cache.current.size > 16) cache.current.delete(cache.current.keys().next().value!);
  const bindingRef = useRef(binding);
  bindingRef.current = binding;
  useEffect(() => {
    const current = bindingRef.current;
    if (!key || !current) return;
    const controller = new AbortController();
    let running = false;
    const cached = cache.current.get(key);
    const intervalMs = getSwapRefreshIntervalMs(current.chainId, 'internalDetails');
    const task = globalRefreshScheduler.register({
      id: 'evm-swap-market-details', intervalMs, visibleOnly: true,
      runImmediately: !cached || Date.now() - cached.updatedAt >= intervalMs,
      run: async () => {
        if (running || controller.signal.aborted) return;
        const { tokenIn, tokenOut, chainId } = latest.current;
        if (!tokenIn || !tokenOut || !matches(current, { chainId, tokenIn, tokenOut })) return;
        running = true;
        try {
          const snapshot = await current.load({ chainId, tokenIn, tokenOut }, controller.signal);
          if (controller.signal.aborted || !validSnapshot(snapshot, current)) return;
          cache.current.delete(key);
          cache.current.set(key, snapshot);
          if (cache.current.size > 16) cache.current.delete(cache.current.keys().next().value!);
          refreshView((revision) => revision + 1);
        } catch {
          // 同一身份读取失败保留有效旧值；成功返回空详情则替换，清除过期字段。
        } finally { running = false; }
      },
    });
    return () => { controller.abort(); task.unregister(); };
  }, [key]);

  return cache.current.get(key)
    ?? (binding?.initial && validSnapshot(binding.initial, binding) ? binding.initial : undefined);
}
