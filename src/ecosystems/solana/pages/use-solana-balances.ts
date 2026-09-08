import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Connection } from '@solana/web3.js';
import type { SolanaToken } from '../domains/types';
import type { SolanaTokenBalanceInfo } from '../domains/token-selection';
import { getSolanaTokenIdentityKey } from '../domains/address';

import { loadSolanaSdkModule } from '../domains/sdk-runtime';
import { createLazyModuleLoader } from '../../../shared/async/lazy-module';

import { registerSolanaRefreshTask } from './solana-refresh-task';

const SOLANA_BALANCE_REFRESH_INTERVAL_MS = 15_000;
const SOLANA_BALANCE_RETRY_MS = 3_000;
const loadSolanaBalanceRuntime = /* @__PURE__ */ createLazyModuleLoader(() => loadSolanaSdkModule(() => import('../domains/balance-reader')));
const tokenKey = (token: SolanaToken) => getSolanaTokenIdentityKey(token.mint);

type SolanaBalanceMap = Record<string, SolanaTokenBalanceInfo>;

interface SolanaBalanceReadOptions {
  force?: boolean;
}

export function useSolanaBalances(input: {
  walletAddress?: string;
  enabled: boolean;
  tokens: SolanaToken[];
  getConnection: () => Promise<Connection>;
}) {
  const [balanceState, setBalanceState] = useState<{ walletAddress?: string; values: SolanaBalanceMap; }>({ values: {} });
  const balances = balanceState.walletAddress === input.walletAddress ? balanceState.values : {};
  const balanceRequestIdRef = useRef(0);
  const balanceMountedRef = useRef(true);
  const tokensBalanceKey = input.tokens.map((token) => [tokenKey(token), token.decimals, token.isToken2022].join(':')).join('|');
  const balanceTokens = useMemo(() => input.tokens, [tokensBalanceKey]);

  const refreshBalances = useCallback(async (options: SolanaBalanceReadOptions = {}) => {
    const requestId = balanceRequestIdRef.current + 1;
    balanceRequestIdRef.current = requestId;
    if (!input.walletAddress) {
      setBalanceState({ values: {} });
      return true;
    }
    if (!input.enabled) return;

    try {
      const [connection, balanceRuntime] = await Promise.all([
        input.getConnection(),
        loadSolanaBalanceRuntime(),
      ]);
      if (!balanceMountedRef.current || balanceRequestIdRef.current !== requestId) return;
      const pending = balanceRuntime.readSolanaBalancesDeduped(
        connection,
        input.walletAddress,
        balanceTokens,
        tokensBalanceKey,
        options,
      );
      const publishPartial = (values: SolanaBalanceMap) => {
        if (!balanceMountedRef.current || balanceRequestIdRef.current !== requestId) return;
        setBalanceState((current) => ({
          walletAddress: input.walletAddress,
          values: { ...(current.walletAddress === input.walletAddress ? current.values : {}), ...values },
        }));
      };
      // SOL 和 SPL 独立更新，慢的代币账户扫描不能挡住已返回的 SOL 余额。
      void pending.native.then(publishPartial, () => undefined);
      void pending.tokens.then(publishPartial, () => undefined);
      const nextBalances = await pending.promise;
      if (!balanceMountedRef.current || balanceRequestIdRef.current !== requestId) return;
      setBalanceState({ walletAddress: input.walletAddress, values: nextBalances });
      return balanceRuntime.solanaBalancesComplete(nextBalances, balanceTokens);
    } catch {
      if (!balanceMountedRef.current || balanceRequestIdRef.current !== requestId) return;
      if (!options.force) setBalanceState({ walletAddress: input.walletAddress, values: {} });
      return false;
    }
  }, [balanceTokens, input.enabled, input.getConnection, input.walletAddress, tokensBalanceKey]);

  useEffect(() => () => {
    balanceMountedRef.current = false;
    balanceRequestIdRef.current += 1;
  }, []);

  useEffect(() => {
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let inFlight: Promise<void> | undefined;
    let failures = 0;
    const run = (): Promise<void> => {
      if (inFlight) return inFlight;
      clearTimeout(retryTimer);
      inFlight = refreshBalances().then((complete) => {
        failures = complete === false ? failures + 1 : 0;
        if (active && complete === false) retryTimer = setTimeout(() => {
          // 后台不持续重试；回到页面由共享刷新调度器恢复。
          if (document.visibilityState !== 'hidden') void run();
        }, SOLANA_BALANCE_RETRY_MS * (2 ** Math.min(2, failures - 1)));
      }).finally(() => { inFlight = undefined; });
      return inFlight;
    };
    void run();
    const unregister = input.walletAddress && input.enabled
      ? registerSolanaRefreshTask({
        id: 'solana-swap-balance-refresh',
        intervalMs: SOLANA_BALANCE_REFRESH_INTERVAL_MS,
        run,
        visibleOnly: true,
        skipIfInFlight: true,
        runImmediately: false,
      })
      : undefined;
    return () => {
      active = false;
      clearTimeout(retryTimer);
      unregister?.();
      balanceRequestIdRef.current += 1;
    };
  }, [refreshBalances]);

  return { balances, refreshBalances };
}
