import { useEffect, useRef } from 'preact/hooks';
import type { HandlerTokenPriceClient } from '../../../domains/handler/handler-token-price-client';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/routefi/types';
import { isCommonToken } from '../../../domains/tokens/common-tokens';
import { notifyTxFailed, notifyTxSuccess } from '../../../domains/tx/tx-notifications';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { setCachedPrices } from '../../../domains/market/price-cache';
import { buildTokenPricePollingCacheKey } from '../../../hooks/useTokenPricePolling';
import { globalRefreshScheduler } from '../../../shared/scheduler/global-refresh-scheduler';
import { runPostTxAggregateRefresh } from '../orchestration/post-tx-refresh';
import { buildKnownHandlerPoolKinds, sameTokenAddress } from './swap-page-helpers';
import { POST_TX_REFRESH_INTERVAL_MS, USE_DIRECT_SWAP_AGGREGATE } from './swap-page-constants';
import type { PostTxRefreshSnapshot, SwapPairBalanceResult } from './swap-page-types';

export function usePostTxRefresh(input: {
  chainId: number;
  walletAccount?: string;
  tokenIn?: Token;
  tokenOut?: Token;
  quoteResult?: QuoteResult;
  displayQuoteResult?: QuoteResult;
  selectionPoolKinds: Record<string, HandlerPoolKind>;
  handlerPriceClient: HandlerTokenPriceClient;
  readSwapPairBalances: (input: { wallet: WalletState; tokenIn?: Token; tokenOut?: Token }) => Promise<SwapPairBalanceResult>;
  onBalances: (balances: SwapPairBalanceResult) => void;
  onPrices: (prices: Record<string, number>) => void;
  onFallbackBalanceRefresh: () => void;
}): {
  triggerPostTxRefresh: (activeWallet: WalletState, swapHash?: `0x${string}`, notificationId?: string) => void;
} {
  const inputRef = useRef(input);
  inputRef.current = input;
  const pendingRef = useRef(false);
  const handleRef = useRef<ReturnType<typeof globalRefreshScheduler.register> | null>(null);
  const debounceTimerRef = useRef<number | undefined>(undefined);
  const snapshotRef = useRef<PostTxRefreshSnapshot | null>(null);

  useEffect(() => {
    const runPostTxRefresh = async () => {
      if (!pendingRef.current) return;
      pendingRef.current = false;
      const snapshot = snapshotRef.current;
      if (!snapshot) return;
      const latest = inputRef.current;

      const sameSelection =
        sameTokenAddress(snapshot.tokenIn?.address, latest.tokenIn?.address) &&
        sameTokenAddress(snapshot.tokenOut?.address, latest.tokenOut?.address) &&
        snapshot.wallet.account.toLowerCase() === latest.walletAccount?.toLowerCase();

      if (!USE_DIRECT_SWAP_AGGREGATE) {
        const snapshotTokens = [snapshot.tokenIn, snapshot.tokenOut].filter((token): token is Token => Boolean(token));
        const snapshotPriceTokens = snapshotTokens.filter((token) => !isCommonToken(token));
        try {
          const nextBalances = await latest.readSwapPairBalances({
            wallet: snapshot.wallet,
            tokenIn: snapshot.tokenIn,
            tokenOut: snapshot.tokenOut,
          });
          if (sameSelection) latest.onBalances(nextBalances);
        } catch {
          // 测试模式保留旧 mock 路径；失败时保持旧余额。
        }
        if (snapshotPriceTokens.length) {
          void latest.handlerPriceClient
            .getTokenPrices(latest.chainId, snapshotPriceTokens, snapshot.poolKinds)
            .then((nextPrices) => {
              const snapshotPriceKey = buildTokenPricePollingCacheKey(latest.chainId, snapshotPriceTokens, snapshot.poolKinds);
              setCachedPrices(snapshotPriceKey, nextPrices);
              if (sameSelection) latest.onPrices(nextPrices);
            })
            .catch(() => undefined);
        }
        return;
      }

      try {
        const refreshed = await runPostTxAggregateRefresh({
          chainId: latest.chainId,
          owner: snapshot.wallet.account,
          tokenIn: snapshot.tokenIn,
          tokenOut: snapshot.tokenOut,
          poolKinds: snapshot.poolKinds,
        });
        if (sameSelection) {
          latest.onBalances({
            payBalance: refreshed.payBalance,
            receiveBalance: refreshed.receiveBalance,
          });
          const snapshotTokens = [snapshot.tokenIn, snapshot.tokenOut].filter((token): token is Token => Boolean(token));
          const snapshotPriceTokens = snapshotTokens.filter((token) => !isCommonToken(token));
          if (snapshotPriceTokens.length && Object.keys(refreshed.prices).length) {
            const snapshotPriceKey = buildTokenPricePollingCacheKey(latest.chainId, snapshotPriceTokens, snapshot.poolKinds);
            setCachedPrices(snapshotPriceKey, refreshed.prices);
            latest.onPrices(refreshed.prices);
          }
        }
      } catch {
        // 交易后刷新失败时保持旧余额和价格；后续用户操作会重新触发 dirty 刷新。
      }
    };

    const handle = globalRefreshScheduler.register({
      id: `post-tx-refresh:${input.chainId}`,
      intervalMs: POST_TX_REFRESH_INTERVAL_MS,
      run: runPostTxRefresh,
      enabled: () => pendingRef.current,
      visibleOnly: false,
      runImmediately: false,
      skipIfInFlight: true,
    });
    handleRef.current = handle;
    return () => {
      if (handleRef.current === handle) handleRef.current = null;
      if (debounceTimerRef.current !== undefined) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = undefined;
      }
      handle.unregister();
    };
  }, [input.chainId, input.tokenIn?.address, input.tokenOut?.address, input.walletAccount]);

  const triggerPostTxRefresh = (activeWallet: WalletState, swapHash?: `0x${string}`, notificationId?: string) => {
    const latest = inputRef.current;
    const runRefresh = () => {
      pendingRef.current = true;
      snapshotRef.current = {
        wallet: activeWallet,
        tokenIn: latest.tokenIn,
        tokenOut: latest.tokenOut,
        poolKinds: buildKnownHandlerPoolKinds(
          [latest.tokenIn, latest.tokenOut],
          latest.quoteResult ?? latest.displayQuoteResult,
          latest.selectionPoolKinds,
        ),
      };
      if (!USE_DIRECT_SWAP_AGGREGATE) {
        const handle = handleRef.current;
        if (handle) handle.runNow();
        else latest.onFallbackBalanceRefresh();
        return;
      }
      if (debounceTimerRef.current !== undefined) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = undefined;
        const handle = handleRef.current;
        if (handle) handle.runNow();
        else latest.onFallbackBalanceRefresh();
      }, POST_TX_REFRESH_INTERVAL_MS);
    };

    if (swapHash) {
      void import('../../../domains/wallet/transactions')
        .then((module) => module.waitForSubmittedTxReceipt(activeWallet, swapHash))
        .then((receipt) => {
          if (notificationId) {
            if (receipt.status === 'reverted') notifyTxFailed(notificationId);
            else if (receipt.status === 'success') notifyTxSuccess(notificationId);
          }
          // hash 返回时可能还没出块，receipt 确认后再触发一次 source-aware 刷新才能拿到真实成交后的余额和价格。
          runRefresh();
        })
        .catch(() => {
          // receipt 监听失败不代表交易失败，避免把网络/RPC 问题误显示成链上失败。
        });
    }
    runRefresh();
  };

  return { triggerPostTxRefresh };
}
