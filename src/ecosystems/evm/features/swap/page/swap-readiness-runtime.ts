import { createLazyModuleLoader } from '../../../../../shared/async/lazy-module';
import { isOnchainTradeQuote } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/trading/types';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { createSelectedWalletPublicClient } from '../../../domains/wallet/wallet-client';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { shouldPauseQuoteForSubmitAttempt } from '../tx/swap-submit-attempt';
import { buildSwapAsyncContext, sameSwapAsyncContext, sameSwapTokenAccountContext } from './swap-async-context';
import type { SwapPairBalanceResult } from './swap-page-types';
import type { SwapRefreshEffectInput, SwapRefreshRuntimeControl } from './swap-refresh-types';
const loadFinalQuoteRuntime = /* @__PURE__ */ createLazyModuleLoader(() => import('./swap-final-quote-runtime'));
async function readSwapPairBalances(input: {
  wallet: WalletState;
  tokenIn?: Token;
  tokenOut?: Token;
}): Promise<SwapPairBalanceResult> {
  const { readTokenBalance, readTokenBalancesInfoMulticall, readTokenBalancesInfoQueuedMulticall } = await import('../../../domains/wallet/balances');
  const balanceTokens = Array.from(new Map([input.tokenIn, input.tokenOut].filter((token): token is Token => Boolean(token)).map((token) => [tokenKey(token), token])).values());
  try {
    // 余额是低频 dirty 读取；quote 与 Handler 当前价已使用独立直连请求，不在这里等待余额。
    const balanceInfo = await readTokenBalancesInfoQueuedMulticall(input.wallet.account, balanceTokens);
    return {
      payBalance: input.tokenIn ? balanceInfo[tokenKey(input.tokenIn)]?.formatted : undefined,
      receiveBalance: input.tokenOut ? balanceInfo[tokenKey(input.tokenOut)]?.formatted : undefined,
    };
  } catch {
    try {
      const balanceInfo = await readTokenBalancesInfoMulticall(input.wallet.account, balanceTokens);
      return {
        payBalance: input.tokenIn ? balanceInfo[tokenKey(input.tokenIn)]?.formatted : undefined,
        receiveBalance: input.tokenOut ? balanceInfo[tokenKey(input.tokenOut)]?.formatted : undefined,
      };
    } catch {
      const [payBalance, receiveBalance] = await Promise.allSettled([
        input.tokenIn ? readTokenBalance(input.wallet.account, input.tokenIn) : Promise.resolve(undefined),
        input.tokenOut ? readTokenBalance(input.wallet.account, input.tokenOut) : Promise.resolve(undefined),
      ]);
      return {
        payBalance: payBalance.status === 'fulfilled' ? payBalance.value : undefined,
        receiveBalance: receiveBalance.status === 'fulfilled' ? receiveBalance.value : undefined,
      };
    }
  }
}
export async function runSwapReadiness(input: SwapRefreshEffectInput, control: SwapRefreshRuntimeControl): Promise<void> {
  const refreshReadinessPrecheck = async () => {
    if (!input.readinessPrecheckKey || input.readinessPrecheckKeyRef.current === input.readinessPrecheckKey)
      return;
    if (!input.wallet || !input.tokenIn || !input.tokenOut || !input.quoteResult)
      return;
    input.readinessPrecheckKeyRef.current = input.readinessPrecheckKey;
    const readinessContext = buildSwapAsyncContext({
      quoteKey: input.currentQuoteKey,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      account: input.wallet.account,
    });
    try {
      if (input.accountProtectionBlocked) {
        input.quoteActions.prepareExecution(undefined);
        input.setReadinessPrecheckReadyKey(input.allowanceReadinessKey);
        return;
      }
      const { buildFinalQuoteForSource } = await loadFinalQuoteRuntime();
      const nextFinalQuote = await buildFinalQuoteForSource({
        chainId: input.chainId,
        quote: input.quoteResult,
        inputToken: input.tokenIn,
        outputToken: input.tokenOut,
        account: input.wallet.account,
        recipient: isOnchainTradeQuote(input.quoteResult) ? input.onchainRecipient : undefined,
        baseSlippageBps: input.baseSlippageBps,
        publicClient: isOnchainTradeQuote(input.quoteResult)
          ? createSelectedWalletPublicClient(input.wallet)
          : undefined,
        // RouteFi allowance 已在选币阶段预载；V2 子币和内盘在同一后台 readiness 中首次读取。
        allowanceMode: isOnchainTradeQuote(input.quoteResult) ? 'cache-only' : 'refresh-if-needed',
        approvalMode: input.approvalMode,
      });
      if (control.isStopped() || input.readinessPrecheckKeyRef.current !== input.readinessPrecheckKey)
        return;
      if (!sameSwapAsyncContext(readinessContext, input.latestSwapAsyncContextRef.current)) {
        // 输入、代币或钱包已变化时释放本次 dirty key，避免过期预检占住新上下文的重试机会。
        if (input.readinessPrecheckKeyRef.current === input.readinessPrecheckKey)
          input.readinessPrecheckKeyRef.current = '';
        return;
      }
      const routeFiRefreshInFlight = isOnchainTradeQuote(input.quoteResult)
        && input.latestSwapStatusRef.current === 'previewLoading';
      if (!['previewReady', 'approveReady', 'approvalPending', 'readyToSwap'].includes(input.latestSwapStatusRef.current)
        && !routeFiRefreshInFlight) {
        // 内盘 source 首次确认时可能触发一次模式切换重报价；等 previewReady 恢复后再执行同一个预检 key。
        if (input.readinessPrecheckKeyRef.current === input.readinessPrecheckKey)
          input.readinessPrecheckKeyRef.current = '';
        return;
      }
      // 税率模拟由模式 host 静默更新；readiness 仅准备当前金额的最终报价与授权。
      input.quoteActions.prepareExecution(nextFinalQuote);
      if (nextFinalQuote.needApprove) {
        if (!shouldPauseQuoteForSubmitAttempt(input.submitAttemptRef.current.phase)) {
          input.latestSwapStatusRef.current = 'approveReady';
          input.setStatus('approveReady');
        }
      }
      input.setReadinessPrecheckReadyKey(input.allowanceReadinessKey);
    } catch {
      if (input.readinessPrecheckKeyRef.current === input.readinessPrecheckKey) {
        input.readinessPrecheckKeyRef.current = '';
      }
      input.setReadinessPrecheckReadyKey((readyKey) => readyKey === input.allowanceReadinessKey ? '' : readyKey);
    }
  };
  const refreshBalancesDirty = async () => {
    if (!input.balanceDirtyKey || input.balanceDirtyKeyRef.current === input.balanceDirtyKey)
      return;
    if (!input.wallet)
      return;
    input.balanceDirtyKeyRef.current = input.balanceDirtyKey;
    let complete = false;
    const balanceContext = buildSwapAsyncContext({
      quoteKey: input.currentQuoteKey,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      account: input.wallet.account,
    });
    try {
      const nextBalances = await readSwapPairBalances({ wallet: input.wallet, tokenIn: input.tokenIn, tokenOut: input.tokenOut });
      if (control.isStopped() || input.balanceDirtyKeyRef.current !== input.balanceDirtyKey)
        return;
      if (!sameSwapTokenAccountContext(balanceContext, input.latestSwapAsyncContextRef.current))
        return;
      // 部分失败不能抹掉同一上下文最近成功的余额，也不能补成确定的 0。
      if (nextBalances.payBalance !== undefined) input.setPayBalance(nextBalances.payBalance);
      if (nextBalances.receiveBalance !== undefined) input.setReceiveBalance(nextBalances.receiveBalance);
      complete = (!input.tokenIn || nextBalances.payBalance !== undefined)
        && (!input.tokenOut || nextBalances.receiveBalance !== undefined);
    } catch {
      // 保留最近余额；首次尚未取得的余额继续保持未知。
    } finally {
      // key 在请求期间用于去重，只有完整成功才保留为已完成。
      // 失败、部分成功或任务取消均交还现有调度器，节点冷却恢复后可再次读取。
      if (!complete && input.balanceDirtyKeyRef.current === input.balanceDirtyKey)
        input.balanceDirtyKeyRef.current = '';
    }
  };
  await Promise.allSettled([refreshBalancesDirty(), refreshReadinessPrecheck()]);
}
