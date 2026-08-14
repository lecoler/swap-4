import { useEffect, useRef } from 'preact/hooks';
import type {
  SwapAllowanceContext,
  SwapAllowanceSnapshot,
} from '../../../domains/wallet/swap-allowance-snapshot';

interface UseSwapAllowanceLifecycleInput {
  context?: SwapAllowanceContext;
  enabled: boolean;
  gasSavingEnabled: boolean;
  onSnapshot: (snapshot: SwapAllowanceSnapshot) => void;
  onExplicitInvalidation: () => void;
}

const RESUME_DEDUPE_MS = 500;
let runtimePromise: Promise<typeof import('../../../domains/wallet/swap-allowance-snapshot')> | undefined;

function loadRuntime() {
  runtimePromise ??= import('../../../domains/wallet/swap-allowance-snapshot').catch((error) => {
    runtimePromise = undefined;
    throw error;
  });
  return runtimePromise;
}

export function useSwapAllowanceLifecycle(input: UseSwapAllowanceLifecycleInput): void {
  const latest = useRef(input);
  const previousGasSavingEnabled = useRef(input.gasSavingEnabled);
  const contextIdentity = input.context
    ? [
        input.context.chainId,
        input.context.account.toLowerCase(),
        input.context.token.toLowerCase(),
        input.context.spender.toLowerCase(),
        input.context.contextRevision ?? '1',
      ].join(':')
    : '';
  latest.current = input;

  useEffect(() => {
    const context = input.context;
    if (!context) return undefined;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void loadRuntime().then((runtime) => {
      if (!active) return;
      const key = runtime.buildSwapAllowanceContextKey(context);
      latest.current.onSnapshot(runtime.getSwapAllowanceSnapshot(context));
      unsubscribe = runtime.subscribeSwapAllowanceSnapshots((changedKey, snapshot) => {
        if (changedKey === key) latest.current.onSnapshot(snapshot);
      });
    }).catch(() => undefined);
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [contextIdentity]);

  useEffect(() => {
    if (previousGasSavingEnabled.current === input.gasSavingEnabled) return;
    previousGasSavingEnabled.current = input.gasSavingEnabled;
    const current = latest.current;
    current.onExplicitInvalidation();
    if (!current.context) return;
    void loadRuntime()
      .then(async (runtime) => {
        const refreshedContext = latest.current.context;
        if (!refreshedContext) return;
        runtime.markSwapAllowanceSnapshotStale(refreshedContext);
        await runtime.refreshSwapAllowanceSnapshot(refreshedContext);
      })
      .catch(() => undefined);
  }, [input.gasSavingEnabled]);

  useEffect(() => {
    if (!input.enabled || !input.context) return undefined;
    let lastResumeAt = 0;
    let backgrounded = document.visibilityState === 'hidden';
    const refreshAfterResume = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastResumeAt < RESUME_DEDUPE_MS) return;
      lastResumeAt = now;
      const current = latest.current;
      if (!current.enabled || !current.context) return;
      current.onExplicitInvalidation();
      void loadRuntime()
        .then(async (runtime) => {
          const refreshedContext = latest.current.context;
          if (!latest.current.enabled || !refreshedContext) return;
          runtime.markSwapAllowanceSnapshotStale(refreshedContext);
          await runtime.refreshSwapAllowanceSnapshot(refreshedContext);
        })
        .catch(() => undefined);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        backgrounded = true;
      } else if (backgrounded) {
        backgrounded = false;
        refreshAfterResume();
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) refreshAfterResume();
    };
    const onBlur = () => {
      // 钱包扩展弹窗会让当前窗口失焦，但页面本身仍处于 visible。此时授权事实
      // 没有因为拒签而变化，不能把 allowance 标成 stale 并打断紧接着的提交。
      if (document.visibilityState === 'hidden') backgrounded = true;
    };
    const onFocus = () => {
      if (!backgrounded || document.visibilityState === 'hidden') return;
      backgrounded = false;
      refreshAfterResume();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [contextIdentity, input.enabled]);
}
