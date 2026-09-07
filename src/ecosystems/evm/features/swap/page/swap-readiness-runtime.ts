import { createLazyModuleLoader } from '../../../../../shared/async/lazy-module';
import { isOnchainStandardQuoteSourceId } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/trading/types';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { stabilizeUnifiedDynamicSlippageOutcome } from '../../../domains/unified/versions/single-plan-v7/dynamic-slippage';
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
      const [payBalance, receiveBalance] = await Promise.all([
        input.tokenIn ? readTokenBalance(input.wallet.account, input.tokenIn) : Promise.resolve(undefined),
        input.tokenOut ? readTokenBalance(input.wallet.account, input.tokenOut) : Promise.resolve(undefined),
      ]);
      return { payBalance, receiveBalance };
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
      if ((input.accountAwareOutputRequest && input.accountAwareOutputResolution.status === 'blocked')
        || (input.unifiedDynamicSlippageRequest && input.unifiedDynamicSlippageResolution.status === 'blocked')) {
        input.setFinalQuote(undefined);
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
        recipient: isOnchainStandardQuoteSourceId(input.quoteResult.sourceId) ? input.onchainRecipient : undefined,
        baseSlippageBps: input.baseSlippageBps,
        routeFiPublicClient: isOnchainStandardQuoteSourceId(input.quoteResult.sourceId)
          ? createSelectedWalletPublicClient(input.wallet)
          : undefined,
        // RouteFi allowance 已在选币阶段预载；V2 子币和内盘在同一后台 readiness 中首次读取。
        allowanceMode: isOnchainStandardQuoteSourceId(input.quoteResult.sourceId) ? 'cache-only' : 'refresh-if-needed',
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
      const routeFiRefreshInFlight = isOnchainStandardQuoteSourceId(input.quoteResult.sourceId)
        && input.latestSwapStatusRef.current === 'previewLoading';
      if (!['previewReady', 'approveReady', 'approvalPending', 'readyToSwap'].includes(input.latestSwapStatusRef.current)
        && !routeFiRefreshInFlight) {
        // 内盘 source 首次确认时可能触发一次模式切换重报价；等 previewReady 恢复后再执行同一个预检 key。
        if (input.readinessPrecheckKeyRef.current === input.readinessPrecheckKey)
          input.readinessPrecheckKeyRef.current = '';
        return;
      }
      const accountRequest = input.accountAwareOutputRequest;
      const unifiedDynamicRequest = input.unifiedDynamicSlippageRequest;
      if (accountRequest && nextFinalQuote.needApprove) {
        input.setAccountAwareOutputState((current) => (current.status === 'waiting-allowance' && current.identity === accountRequest.identity
          ? current
          : { status: 'waiting-allowance', identity: accountRequest.identity }));
      } else if (unifiedDynamicRequest
        && input.unifiedDynamicSlippageResolution.status === 'pending') {
        if (!input.unifiedDynamicSlippageResolution.lastKnownGood)
          input.setFinalQuote(undefined);
        const lastKnownGood = input.unifiedDynamicSlippageResolution.lastKnownGood;
        input.setUnifiedDynamicSlippageState((current) => {
          const currentLastKnownGood = current.status === 'ready'
            && current.snapshot.identity === unifiedDynamicRequest.identity
            ? current.snapshot
            : (current.status === 'simulating' || current.status === 'unavailable')
              && current.identity === unifiedDynamicRequest.identity
              ? current.lastKnownGood
              : undefined;
          return {
            status: 'simulating',
            identity: unifiedDynamicRequest.identity,
            startedAt: Date.now(),
            lastKnownGood: lastKnownGood ?? currentLastKnownGood,
          };
        });
        const { simulateUnifiedDynamicSlippage } = await import('../../../domains/unified/versions/single-plan-v7/dynamic-slippage-simulation');
        const outcome = await simulateUnifiedDynamicSlippage(unifiedDynamicRequest);
        if (control.isStopped()
          || input.latestUnifiedDynamicSlippageIdentityRef.current !== unifiedDynamicRequest.identity
          || !sameSwapAsyncContext(readinessContext, input.latestSwapAsyncContextRef.current))
          return;
        const retainedOutcome = outcome.status === 'unavailable' && lastKnownGood
          ? { ...outcome, lastKnownGood }
          : outcome;
        input.setUnifiedDynamicSlippageState(stabilizeUnifiedDynamicSlippageOutcome(lastKnownGood, retainedOutcome));
        return;
      } else if (accountRequest
        && input.accountAwareOutputResolution.status === 'pending'
        && accountRequest.allowanceReady
        && accountRequest.allowanceSufficient) {
        // 首次模拟没有可执行保护值时才清空；兼容执行上下文的 freshness / Q 重验
        // 继续保留 last-known-good 派生值，避免后台刷新引起按钮和详情抖动。
        if (!input.accountAwareOutputResolution.lastKnownGood)
          input.setFinalQuote(undefined);
        const lastKnownGood = input.accountAwareOutputResolution.lastKnownGood;
        input.setAccountAwareOutputState((current) => {
          const currentLastKnownGood = current.status === 'ready'
            && current.snapshot.identity === accountRequest.identity
            ? current.snapshot
            : (current.status === 'simulating' || current.status === 'unavailable')
              && current.identity === accountRequest.identity
              ? current.lastKnownGood
              : undefined;
          return {
            status: 'simulating',
            identity: accountRequest.identity,
            startedAt: Date.now(),
            lastKnownGood: lastKnownGood ?? currentLastKnownGood,
          };
        });
        const { simulateAccountAwareOutput } = await import('../../../domains/routefi/onchain/account-aware-output-simulation');
        const outcome = await simulateAccountAwareOutput(accountRequest);
        if (control.isStopped()
          || input.latestAccountAwareOutputIdentityRef.current !== accountRequest.identity
          || !sameSwapAsyncContext(readinessContext, input.latestSwapAsyncContextRef.current))
          return;
        input.setAccountAwareOutputState(outcome.status === 'unavailable' && lastKnownGood
          ? { ...outcome, lastKnownGood }
          : outcome);
        return;
      }
      input.setFinalQuote(nextFinalQuote);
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
      input.setPayBalance(nextBalances.payBalance);
      input.setReceiveBalance(nextBalances.receiveBalance);
    } catch {
      if (!control.isStopped() && input.balanceDirtyKeyRef.current === input.balanceDirtyKey) {
        input.setPayBalance(undefined);
        input.setReceiveBalance(undefined);
      }
    }
  };
  await Promise.allSettled([refreshBalancesDirty(), refreshReadinessPrecheck()]);
}
