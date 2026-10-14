import { useEffect, useRef } from 'preact/hooks';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/trading/types';
import { notifyTxFailed, notifyTxSuccess } from '../../../domains/tx/tx-notifications';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { getChainRefreshIntervalMs } from '../../../config/chains';
import { buildHandlerPriceContextKey } from '../../../domains/handler/handler-price-context';
import { globalRefreshScheduler } from '../../../../../shared/scheduler/global-refresh-scheduler';
import type { PostTxRefreshSnapshot, SwapPairBalanceResult } from './swap-page-types';

const loadPostTxRefreshRuntime = () => import('./post-tx-refresh-runtime');

export function usePostTxRefresh(input: {
  chainId: number;
  walletAccount?: string;
  tokenIn?: Token;
  tokenOut?: Token;
  quoteResult?: QuoteResult;
  displayQuoteResult?: QuoteResult;
  selectionPoolKinds: Record<string, HandlerPoolKind>;
  onBalances: (balances: SwapPairBalanceResult) => void;
  onPrices: (prices: Record<string, number>) => void;
  onFallbackBalanceRefresh: () => void;
}): {
  triggerPostTxRefresh: (
    activeWallet: WalletState,
    swapHash?: `0x${string}`,
    notificationId?: string,
    onReceiptStatus?: (status: 'success' | 'failed') => void,
  ) => void;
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

      try {
        const runtime = await loadPostTxRefreshRuntime();
        await runtime.executePostTxRefresh({
          chainId: latest.chainId,
          walletAccount: latest.walletAccount,
          snapshot,
          tokenIn: latest.tokenIn,
          tokenOut: latest.tokenOut,
          onBalances: latest.onBalances,
          onPrices: (prices) => {
            const current = inputRef.current;
            if (buildHandlerPriceContextKey(current.chainId, current.displayQuoteResult ?? current.quoteResult)
              === buildHandlerPriceContextKey(snapshot.wallet.chainId, snapshot.priceQuoteResult)) current.onPrices(prices);
          },
          isCurrent: () => {
            const current = inputRef.current;
            return current.chainId === latest.chainId && current.walletAccount === latest.walletAccount
              && current.tokenIn?.address === latest.tokenIn?.address && current.tokenOut?.address === latest.tokenOut?.address;
          },
        });
      } catch {
        // 交易后刷新失败时保持当前余额和价格；后续用户操作会重新触发 dirty 刷新。
      }
    };

    const handle = globalRefreshScheduler.register({
      id: `post-tx-refresh:${input.chainId}`,
      intervalMs: getChainRefreshIntervalMs(input.chainId),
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

  const triggerPostTxRefresh = (
    activeWallet: WalletState,
    swapHash?: `0x${string}`,
    notificationId?: string,
    onReceiptStatus?: (status: 'success' | 'failed') => void,
  ) => {
    const latest = inputRef.current;
    const runRefresh = () => {
      void loadPostTxRefreshRuntime()
        .then((runtime) => {
          pendingRef.current = true;
          snapshotRef.current = runtime.buildPostTxRefreshSnapshot({
            wallet: activeWallet,
            tokenIn: latest.tokenIn,
            tokenOut: latest.tokenOut,
            quoteResult: latest.quoteResult,
            displayQuoteResult: latest.displayQuoteResult,
            selectionPoolKinds: latest.selectionPoolKinds,
          });
          if (debounceTimerRef.current !== undefined) {
            window.clearTimeout(debounceTimerRef.current);
          }
          debounceTimerRef.current = window.setTimeout(() => {
            debounceTimerRef.current = undefined;
            const handle = handleRef.current;
            if (handle) handle.runNow();
            else latest.onFallbackBalanceRefresh();
          }, getChainRefreshIntervalMs(latest.chainId));
        })
        .catch(() => {
          // Chunk 加载失败时保持当前余额和价格，避免交易后刷新造成未处理的 Promise rejection。
        });
    };

    if (swapHash) {
      void import('../../../domains/wallet/transactions')
        .then((module) => module.waitForSubmittedTxReceipt(activeWallet, swapHash))
        .then((receipt) => {
          if (receipt.status === 'reverted') {
            if (notificationId) notifyTxFailed(notificationId);
            onReceiptStatus?.('failed');
          } else if (receipt.status === 'success') {
            if (notificationId) notifyTxSuccess(notificationId);
            onReceiptStatus?.('success');
          }
          // One confirmed refresh publishes balances to both the page and the shared selector cache.
          runRefresh();
        })
        .catch(() => {
          // receipt 监听失败不代表交易失败，避免把网络/RPC 问题误显示成链上失败。
        });
    } else runRefresh();
  };

  return { triggerPostTxRefresh };
}
