import { useEffect, type Dispatch, type StateUpdater } from 'preact/hooks';
import { friendlyError } from '../../../domains/routefi/errors';
import type { RouteFiExecutionMode } from '../../../domains/routefi/onchain/final-quote';
import type { RouteFiOnchainQuoteResult } from '../../../domains/routefi/onchain/types';
import type { FinalQuote, PreviewQuote, Token } from '../../../domains/routefi/types';
import { HandlerTokenPriceClient } from '../../../domains/handler/handler-token-price-client';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import { setCachedPrices } from '../../../domains/market/price-cache';
import type { InternalPoolKind } from '../../../domains/quotes/internal/internal-pool-types';
import type { OpenFourRuntime } from '../../../domains/quotes/internal/openfour-mapper';
import type { QuoteRequestContext, QuoteResult } from '../../../domains/quotes/quote-source';
import type { QuoteSourceRegistry } from '../../../domains/quotes/quote-source-registry';
import { requestQuoteFromRegistry, canPollQuote } from '../../../domains/quotes/quote-polling';
import { buildRouteFiQuoteResultFromRaw } from '../../../domains/quotes/routefi-onchain-quote-source';
import { executeAggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { PRICE_ACTIVE_POLL_INTERVAL_MS, PRICE_IDLE_POLL_INTERVAL_MS } from '../../../hooks/useTokenPricePolling';
import { decimalToUnits } from '../../../shared/amount';
import { logDevEvent } from '../../../shared/debug/dev-event-log';
import { globalRefreshScheduler, type RefreshTaskHandle } from '../../../shared/scheduler/global-refresh-scheduler';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { buildRouteFiAmountRefreshPlan } from '../modes/routefi/routefi-amount-refresh';
import type { QuoteRate } from '../quote/quote-estimate';
import { buildQuoteRate } from '../quote/quote-estimate';
import { setCachedPreview } from '../quote/quote-cache';
import { previewInput, previewOutput, resolveQuoteReadyStatus, isAbortError, isInternalSwapMode, buildKnownHandlerPoolKinds, buildSwapAsyncContext, sameSwapAsyncContext, sameSwapTokenAccountContext } from './swap-page-helpers';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import type { SwapStatus } from '../tx/swap-machine';
import { loadInternalMode } from './internal-mode-loaders';
import type { InternalModeInitState, SwapAsyncContext, SwapPairBalanceResult } from './swap-page-types';

const handlerPriceClient = new HandlerTokenPriceClient();

async function readSwapPairBalances(input: {
  wallet: WalletState;
  tokenIn?: Token;
  tokenOut?: Token;
}): Promise<SwapPairBalanceResult> {
  const { readTokenBalance, readTokenBalancesInfoMulticall, readTokenBalancesInfoQueuedMulticall } = await import('../../../domains/wallet/balances');
  const balanceTokens = Array.from(
    new Map([input.tokenIn, input.tokenOut].filter((token): token is Token => Boolean(token)).map((token) => [tokenKey(token), token])).values(),
  );
  try {
    // Swap 刷新路径优先进入统一读队列，方便与 quote、price、allowance 合并为同一个 aggregate3。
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

interface BuildFinalQuoteForSourceInput {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  outputToken: Token;
  account: `0x${string}`;
  routeFiExecutionMode?: RouteFiExecutionMode;
}

interface SwapRefreshEffectInput {
  activePriceTokens: Token[];
  activeSwapMode: SwapMode;
  balanceDirtyKey: string;
  chainId: number;
  currentQuoteKey: string;
  displayQuoteResult?: QuoteResult;
  estimatedQuoteActive: boolean;
  hasActiveAmount: boolean;
  internalModeInitKey: string;
  internalModeInitState?: InternalModeInitState;
  isPreviewFresh: boolean;
  knownPricePoolKinds?: Record<string, HandlerPoolKind>;
  pollingQuoteContext?: QuoteRequestContext;
  previewKey: string;
  quotePollingSubmitting: boolean;
  quoteRegistry: QuoteSourceRegistry;
  quoteResult?: QuoteResult;
  readinessPrecheckKey: string;
  routeFiExecutionMode: RouteFiExecutionMode;
  selectionPoolKinds: Record<string, HandlerPoolKind>;
  status: SwapStatus;
  tokenIn?: Token;
  tokenOut?: Token;
  tokenPriceKey: string;
  wallet?: WalletState;
  balanceDirtyKeyRef: { current: string };
  latestSwapAsyncContextRef: { current: SwapAsyncContext };
  latestSwapStatusRef: { current: SwapStatus };
  pendingSwapRefreshRunKeyRef: { current: string };
  readinessPrecheckKeyRef: { current: string };
  swapRefreshHandleRef: { current: RefreshTaskHandle | null };
  buildFinalQuoteForSource: (input: BuildFinalQuoteForSourceInput) => Promise<FinalQuote>;
  setCurrentQuoteKey: Dispatch<StateUpdater<string>>;
  setError: Dispatch<StateUpdater<string>>;
  setEstimatedQuoteActive: Dispatch<StateUpdater<boolean>>;
  setExecutablePreviewKey: Dispatch<StateUpdater<string>>;
  setFinalQuote: Dispatch<StateUpdater<FinalQuote | undefined>>;
  setInternalModeKind: Dispatch<StateUpdater<InternalPoolKind | undefined>>;
  setLastInternalQuoteResult: Dispatch<StateUpdater<QuoteResult | undefined>>;
  setPayAmount: Dispatch<StateUpdater<string>>;
  setPayBalance: Dispatch<StateUpdater<string | undefined>>;
  setPreview: Dispatch<StateUpdater<PreviewQuote | undefined>>;
  setPreviewKey: Dispatch<StateUpdater<string>>;
  setPriceRefreshKey: Dispatch<StateUpdater<number>>;
  setPrices: Dispatch<StateUpdater<Record<string, number>>>;
  setQuoteBlockingMessage: Dispatch<StateUpdater<string>>;
  setQuotePollingActive: Dispatch<StateUpdater<boolean>>;
  setQuoteRate: Dispatch<StateUpdater<QuoteRate | undefined>>;
  setQuoteResult: Dispatch<StateUpdater<QuoteResult | undefined>>;
  setReceiveAmount: Dispatch<StateUpdater<string>>;
  setReceiveBalance: Dispatch<StateUpdater<string | undefined>>;
  setStatus: Dispatch<StateUpdater<SwapStatus>>;
}

export function useSwapRefreshEffect(input: SwapRefreshEffectInput) {
  useEffect(() => {
    const hasPendingBalanceDirty = () => Boolean(input.balanceDirtyKey && input.balanceDirtyKeyRef.current !== input.balanceDirtyKey);
    const hasPendingReadinessPrecheck = () => Boolean(input.readinessPrecheckKey && input.readinessPrecheckKeyRef.current !== input.readinessPrecheckKey);
    const hasAmountRefreshWork = input.hasActiveAmount && (
      Boolean(input.tokenPriceKey) ||
      Boolean(input.pollingQuoteContext && input.currentQuoteKey)
    );
    const hasSwapRefreshWork = () => hasAmountRefreshWork || hasPendingBalanceDirty() || hasPendingReadinessPrecheck();

    // 当前价只跟随 swap-refresh 批次刷新，避免输入金额时额外产生独立 Handler 价格请求。
    // 授权预检和余额都是 swap-refresh 的 dirty 子任务，只标记状态，不在 effect 内额外抢跑链上请求。
    if (!input.readinessPrecheckKey) input.readinessPrecheckKeyRef.current = '';
    if (!input.balanceDirtyKey) {
      input.balanceDirtyKeyRef.current = '';
      input.setPayBalance(undefined);
      input.setReceiveBalance(undefined);
    } else if (input.balanceDirtyKeyRef.current !== input.balanceDirtyKey) {
      // 余额是 swap-refresh 的 dirty 子任务；选币/钱包变化或显式刷新 key 变化时只读一次。
      input.setPayBalance(undefined);
      input.setReceiveBalance(undefined);
    }

    if (!hasSwapRefreshWork()) return undefined;

    let stopped = false;
    let quoteController: AbortController | undefined;
    const intervalMs = input.hasActiveAmount ? PRICE_ACTIVE_POLL_INTERVAL_MS : PRICE_IDLE_POLL_INTERVAL_MS;
    const quoteCanRefresh = () => {
      const initialQuoteReady = input.hasActiveAmount && Boolean(input.currentQuoteKey) && input.status === 'previewLoading';
      const quoteInputReady = input.isPreviewFresh || initialQuoteReady;
      return canPollQuote({
        enabled: quoteInputReady,
        pageVisible: true,
        hasActiveAmount: input.hasActiveAmount,
        inputIdle: quoteInputReady,
        submitting: input.quotePollingSubmitting,
        estimatedQuoteActive: initialQuoteReady ? false : input.estimatedQuoteActive,
      });
    };

    const refreshPrices = async () => {
      if (!input.hasActiveAmount || !input.activePriceTokens.length || !input.tokenPriceKey) return;
      try {
        input.setPriceRefreshKey((key) => key + 1);
        const nextPrices = await handlerPriceClient.getTokenPrices(input.chainId, input.activePriceTokens, input.knownPricePoolKinds);
        if (stopped) return;
        setCachedPrices(input.tokenPriceKey, nextPrices);
        input.setPrices(nextPrices);
      } catch {
        // USD 价格只用于展示，刷新失败保持旧值，避免扰动交易主流程。
      }
    };

    const applyQuoteRefreshResult = (result: QuoteResult, requestKey: string) => {
      if (stopped || result.requestKey !== requestKey || !result.preview) return;
      input.setQuoteBlockingMessage('');
      setCachedPreview(requestKey, result.preview);
      input.setPreview(result.preview);
      input.setQuoteResult(result);
      input.setLastInternalQuoteResult(result.internalDetails ? result : undefined);
      input.setInternalModeKind(result.internalDetails?.kind);
      input.setPreviewKey(requestKey);
      input.setExecutablePreviewKey(requestKey);
      if (input.latestSwapStatusRef.current !== 'approveReady') {
        input.setStatus(resolveQuoteReadyStatus(result));
      }
      input.setEstimatedQuoteActive(false);
      if (result.previewRequest) {
        const nextRate = buildQuoteRate(result.previewRequest, result.preview, 'confirmed');
        if (nextRate) input.setQuoteRate(nextRate);
      }
      const previewQuoteSide = result.previewRequest?.quoteSide ?? result.preview.quoteSide;
      if (previewQuoteSide === 'EXACT_INPUT') input.setReceiveAmount(previewOutput(result.preview, input.tokenOut));
      else input.setPayAmount(previewInput(result.preview, input.tokenIn));
    };

    const resetUnavailableQuote = (quoteError: unknown, requestKey: string) => {
      if (input.latestSwapStatusRef.current !== 'previewLoading' && input.previewKey === requestKey) return;
      const message = friendlyError(quoteError);
      input.setStatus('quoteUnavailable');
      input.setQuoteBlockingMessage(message);
      input.setError('');
      input.setPreview(undefined);
      input.setQuoteResult(undefined);
      input.setLastInternalQuoteResult(undefined);
      input.setInternalModeKind(undefined);
      input.setPreviewKey('');
      input.setExecutablePreviewKey('');
      input.setCurrentQuoteKey('');
      input.setFinalQuote(undefined);
      input.setQuoteRate(undefined);
      input.setEstimatedQuoteActive(false);
      if (input.pollingQuoteContext?.quoteSide === 'exactIn') input.setReceiveAmount('');
      else input.setPayAmount('');
    };

    const refreshRouteFiAggregate = async () => {
      if (!input.pollingQuoteContext || !input.currentQuoteKey || !quoteCanRefresh()) return;
      const requestKey = input.currentQuoteKey;
      input.setQuotePollingActive(true);
      try {
        const plan = buildRouteFiAmountRefreshPlan({
          chainId: input.chainId,
          tokenIn: input.pollingQuoteContext.inputToken,
          tokenOut: input.pollingQuoteContext.outputToken,
          payAmount: input.pollingQuoteContext.payAmount,
          receiveAmount: input.pollingQuoteContext.receiveAmount,
          quoteSide: input.pollingQuoteContext.quoteSide,
          slippageBps: input.pollingQuoteContext.slippageBps,
          feeConfigVersion: input.pollingQuoteContext.feeConfigVersion,
          account: input.pollingQuoteContext.account,
          poolKinds: buildKnownHandlerPoolKinds(
            [input.pollingQuoteContext.inputToken, input.pollingQuoteContext.outputToken],
            input.displayQuoteResult,
            input.selectionPoolKinds,
            true,
          ) ?? {},
        });
        const aggregate = await executeAggregateReadPlan({
          chainId: input.chainId,
          source: 'routefi:amount-refresh',
          plan,
        });
        const nextPrices = aggregate.values['handler.price'] as Record<string, number> | undefined;
        if (nextPrices && input.tokenPriceKey) {
          input.setPriceRefreshKey((key) => key + 1);
          setCachedPrices(input.tokenPriceKey, nextPrices);
          input.setPrices(nextPrices);
        }
        const rawQuote = aggregate.values['routefi.quote'] as RouteFiOnchainQuoteResult | undefined;
        if (!rawQuote) return;
        const result = buildRouteFiQuoteResultFromRaw({
          context: input.pollingQuoteContext,
          requestKey,
          quote: rawQuote,
        });
        applyQuoteRefreshResult(result, requestKey);
      } catch (quoteError) {
        resetUnavailableQuote(quoteError, requestKey);
      } finally {
        input.setQuotePollingActive(false);
      }
    };

    const refreshInternalAggregate = async () => {
      if (!input.pollingQuoteContext || !input.currentQuoteKey || !quoteCanRefresh()) return;
      if (!input.internalModeInitState || input.internalModeInitState.key !== input.internalModeInitKey) return;
      const mode = input.internalModeInitState.match.kind;
      if (input.activeSwapMode !== mode) return;
      if (mode === 'flap' && input.pollingQuoteContext.quoteSide === 'exactOut') return;
      const requestKey = input.currentQuoteKey;
      input.setQuotePollingActive(true);
      try {
        const loadedMode = await loadInternalMode(mode);
        const inputAmount = input.pollingQuoteContext.payAmount
          ? BigInt(decimalToUnits(input.pollingQuoteContext.payAmount, input.pollingQuoteContext.inputToken.decimals))
          : 0n;
        const outputAmount = input.pollingQuoteContext.receiveAmount
          ? BigInt(decimalToUnits(input.pollingQuoteContext.receiveAmount, input.pollingQuoteContext.outputToken.decimals))
          : 0n;
        const plan = loadedMode.kind === 'fourmeme'
          ? loadedMode.module.buildFourMemeAmountRefreshPlan({
              chainId: input.chainId,
              match: input.internalModeInitState.match,
              quoteSide: input.pollingQuoteContext.quoteSide,
              inputAmount,
              outputAmount,
            })
          : loadedMode.kind === 'flap'
            ? loadedMode.module.buildFlapAmountRefreshPlan({
                chainId: input.chainId,
                match: input.internalModeInitState.match,
                inputAmount,
                cachedQuoteTokenAddress: input.internalModeInitState.flapQuoteTokenAddress ?? input.internalModeInitState.match.raisedTokenAddress,
              })
            : loadedMode.module.buildOpenFourAmountRefreshPlan({
                chainId: input.chainId,
                match: input.internalModeInitState.match,
                quoteSide: input.pollingQuoteContext.quoteSide,
                trader: input.pollingQuoteContext.account,
                inputAmount,
                outputAmount,
              });
        const aggregate = await executeAggregateReadPlan({
          chainId: input.chainId,
          source: `${mode}:amount-refresh`,
          plan,
        });
        const result = loadedMode.kind === 'fourmeme'
          ? loadedMode.module.buildFourMemeQuoteResultFromAggregate({
              context: input.pollingQuoteContext,
              requestKey,
              match: input.internalModeInitState.match,
              values: aggregate.values,
            })
          : loadedMode.kind === 'flap'
            ? loadedMode.module.buildFlapQuoteResultFromAggregate({
                context: input.pollingQuoteContext,
                requestKey,
                match: input.internalModeInitState.match,
                values: aggregate.values,
              })
            : loadedMode.module.buildOpenFourQuoteResultFromAggregate({
                context: input.pollingQuoteContext,
                requestKey,
                match: input.internalModeInitState.match,
                runtime: input.internalModeInitState.openFourRuntime as OpenFourRuntime,
                values: aggregate.values,
              });
        applyQuoteRefreshResult(result, requestKey);
      } catch (quoteError) {
        resetUnavailableQuote(quoteError, requestKey);
      } finally {
        input.setQuotePollingActive(false);
      }
    };

    const refreshQuote = async () => {
      if (!input.pollingQuoteContext || !input.currentQuoteKey || !quoteCanRefresh() || quoteController) return;
      quoteController = new AbortController();
      const requestKey = input.currentQuoteKey;
      input.setQuotePollingActive(true);
      try {
        const result = await requestQuoteFromRegistry(input.quoteRegistry, input.pollingQuoteContext, {
          requestKey,
          signal: quoteController.signal,
        });
        applyQuoteRefreshResult(result, requestKey);
      } catch (quoteError) {
        if (isAbortError(quoteError)) return;
        resetUnavailableQuote(quoteError, requestKey);
      } finally {
        quoteController = undefined;
        input.setQuotePollingActive(false);
      }
    };

    const refreshReadinessPrecheck = async () => {
      if (!input.readinessPrecheckKey || input.readinessPrecheckKeyRef.current === input.readinessPrecheckKey) return;
      if (!input.wallet || !input.tokenIn || !input.tokenOut || !input.quoteResult) return;
      input.readinessPrecheckKeyRef.current = input.readinessPrecheckKey;
      const readinessContext = buildSwapAsyncContext({
        quoteKey: input.currentQuoteKey,
        tokenIn: input.tokenIn,
        tokenOut: input.tokenOut,
        account: input.wallet.account,
      });
      try {
        const nextFinalQuote = await input.buildFinalQuoteForSource({
          chainId: input.chainId,
          quote: input.quoteResult,
          inputToken: input.tokenIn,
          outputToken: input.tokenOut,
          account: input.wallet.account,
          routeFiExecutionMode: input.routeFiExecutionMode,
        });
        if (stopped || input.readinessPrecheckKeyRef.current !== input.readinessPrecheckKey) return;
        if (!sameSwapAsyncContext(readinessContext, input.latestSwapAsyncContextRef.current)) {
          // 输入、代币或钱包已变化时释放本次 dirty key，避免旧预检占住新上下文的重试机会。
          if (input.readinessPrecheckKeyRef.current === input.readinessPrecheckKey) input.readinessPrecheckKeyRef.current = '';
          return;
        }
        if (input.latestSwapStatusRef.current !== 'previewReady') {
          // 内盘 source 首次确认时可能触发一次模式切换重报价；等 previewReady 恢复后再执行同一个预检 key。
          if (input.readinessPrecheckKeyRef.current === input.readinessPrecheckKey) input.readinessPrecheckKeyRef.current = '';
          return;
        }
        if (nextFinalQuote.needApprove) {
          input.setFinalQuote(nextFinalQuote);
          input.latestSwapStatusRef.current = 'approveReady';
          input.setStatus('approveReady');
        } else {
          // 不需要授权时不缓存 swap calldata；用户点击交易时再用最新 quote 构造 final quote。
          input.setFinalQuote(undefined);
        }
      } catch {
        // dirty 授权预检只做一次辅助状态刷新；失败时保留点击提交时的正式 final quote 构造。
      }
    };

    const refreshBalancesDirty = async () => {
      if (!input.balanceDirtyKey || input.balanceDirtyKeyRef.current === input.balanceDirtyKey) return;
      if (!input.wallet) return;
      input.balanceDirtyKeyRef.current = input.balanceDirtyKey;
      const balanceContext = buildSwapAsyncContext({
        quoteKey: input.currentQuoteKey,
        tokenIn: input.tokenIn,
        tokenOut: input.tokenOut,
        account: input.wallet.account,
      });
      try {
        const nextBalances = await readSwapPairBalances({ wallet: input.wallet, tokenIn: input.tokenIn, tokenOut: input.tokenOut });
        if (stopped || input.balanceDirtyKeyRef.current !== input.balanceDirtyKey) return;
        if (!sameSwapTokenAccountContext(balanceContext, input.latestSwapAsyncContextRef.current)) return;
        input.setPayBalance(nextBalances.payBalance);
        input.setReceiveBalance(nextBalances.receiveBalance);
      } catch {
        if (!stopped && input.balanceDirtyKeyRef.current === input.balanceDirtyKey) {
          input.setPayBalance(undefined);
          input.setReceiveBalance(undefined);
        }
      }
    };

    const runSwapRefresh = async () => {
      const startedAt = performance.now();
      if (__DEV_EVENT_LOG__) {
        logDevEvent('swap-refresh', 'tick:start', () => ({
          chainId: input.chainId,
          currentQuoteKey: input.currentQuoteKey,
          tokenPriceKey: input.tokenPriceKey,
          readinessPrecheckKey: input.readinessPrecheckKey,
          balanceDirtyKey: input.balanceDirtyKey,
          hasActiveAmount: input.hasActiveAmount,
        }));
      }
      try {
        const useRouteFiAggregate =
          input.activeSwapMode === 'routefi' &&
          input.hasActiveAmount &&
          Boolean(input.pollingQuoteContext && input.currentQuoteKey);
        const useInternalAggregate =
          isInternalSwapMode(input.activeSwapMode) &&
          Boolean(input.internalModeInitState && input.internalModeInitState.key === input.internalModeInitKey) &&
          input.hasActiveAmount &&
          Boolean(input.pollingQuoteContext && input.currentQuoteKey);
        const results = await Promise.allSettled([
          useRouteFiAggregate ? refreshRouteFiAggregate() : useInternalAggregate ? refreshInternalAggregate() : refreshQuote(),
          useRouteFiAggregate || useInternalAggregate ? Promise.resolve() : refreshPrices(),
          refreshBalancesDirty(),
          refreshReadinessPrecheck(),
        ]);
        if (__DEV_EVENT_LOG__) {
          logDevEvent('swap-refresh', 'tick:end', () => ({
            chainId: input.chainId,
            currentQuoteKey: input.currentQuoteKey,
            tokenPriceKey: input.tokenPriceKey,
            durationMs: Math.round(performance.now() - startedAt),
            results: results.map((result) => result.status),
          }));
        }
      } catch (error) {
        if (__DEV_EVENT_LOG__) {
          logDevEvent('swap-refresh', 'tick:error', () => ({
            chainId: input.chainId,
            currentQuoteKey: input.currentQuoteKey,
            tokenPriceKey: input.tokenPriceKey,
            durationMs: Math.round(performance.now() - startedAt),
            error: error instanceof Error ? error.message : String(error),
          }));
        }
        throw error;
      }
    };

    const handle = globalRefreshScheduler.register({
      id: `swap-refresh:${input.chainId}:${input.tokenPriceKey || 'no-price'}:${input.currentQuoteKey || 'no-quote'}`,
      intervalMs,
      run: runSwapRefresh,
      enabled: hasSwapRefreshWork,
      visibleOnly: true,
      runImmediately: false,
      skipIfInFlight: true,
      dependencyKey: () =>
        `${input.tokenPriceKey}:${input.currentQuoteKey}:${input.hasActiveAmount}:${input.isPreviewFresh}:${input.readinessPrecheckKey}:${input.balanceDirtyKey}`,
    });
    input.swapRefreshHandleRef.current = handle;
    if (input.currentQuoteKey && input.pendingSwapRefreshRunKeyRef.current === input.currentQuoteKey) {
      input.pendingSwapRefreshRunKeyRef.current = '';
      // 输入 debounce 到期但任务尚未注册时，注册完成后立即补跑首个 swap-refresh。
      handle.runNow();
    }
    return () => {
      stopped = true;
      if (input.swapRefreshHandleRef.current === handle) input.swapRefreshHandleRef.current = null;
      handle.unregister();
      input.setQuotePollingActive(false);
      quoteController?.abort();
    };
  }, [
    input.activePriceTokens,
    input.activeSwapMode,
    input.balanceDirtyKey,
    input.balanceDirtyKeyRef,
    input.buildFinalQuoteForSource,
    input.chainId,
    input.currentQuoteKey,
    input.displayQuoteResult,
    input.estimatedQuoteActive,
    input.hasActiveAmount,
    input.internalModeInitKey,
    input.internalModeInitState,
    input.isPreviewFresh,
    input.knownPricePoolKinds,
    input.latestSwapAsyncContextRef,
    input.latestSwapStatusRef,
    input.pendingSwapRefreshRunKeyRef,
    input.pollingQuoteContext,
    input.previewKey,
    input.quotePollingSubmitting,
    input.quoteRegistry,
    input.quoteResult,
    input.readinessPrecheckKey,
    input.readinessPrecheckKeyRef,
    input.routeFiExecutionMode,
    input.selectionPoolKinds,
    input.status,
    input.swapRefreshHandleRef,
    input.tokenIn,
    input.tokenOut,
    input.tokenPriceKey,
    input.wallet,
  ]);
}
