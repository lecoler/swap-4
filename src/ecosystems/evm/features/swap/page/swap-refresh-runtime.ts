import type { Dispatch, StateUpdater } from 'preact/hooks';
import type { RouteFiOnchainQuoteResult } from '../../../domains/routefi/onchain/types';
import { createRouteFiQuoteRpcClient } from '../../../domains/routefi/onchain/quote-rpc-client';
import type { FinalQuote, PreviewQuote, Token } from '../../../domains/routefi/types';
import { HandlerTokenPriceClient } from '../../../domains/handler/handler-token-price-client';
import { buildHandlerPriceContextKey } from '../../../domains/handler/handler-price-context';
import { buildHandlerPriceCacheKey } from '../../../domains/handler/handler-price-cache-key';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import { getCachedPrices, setCachedPrices } from '../../../domains/market/price-cache';
import type { InternalPoolKind } from '../../../domains/quotes/internal/internal-pool-types';
import type { OpenFourRuntime } from '../../../domains/quotes/internal/openfour-mapper';
import type { CheeseRuntime } from '../../../domains/quotes/internal/cheese-quote-model';
import {
  isOnchainStandardQuoteSourceId,
  type QuoteRequestContext,
  type QuoteResult,
} from '../../../domains/quotes/quote-source';
import { requestQuoteFromRegistry, canPollQuote } from '../../../domains/quotes/quote-polling';
import { buildRouteFiQuoteResultFromRaw } from '../../../domains/quotes/routefi-onchain-quote-source';
import { executeAggregateReadPlan, type AggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import type { SwapApprovalMode } from '../../../domains/wallet/swap-approval-mode';
import { createSelectedWalletPublicClient } from '../../../domains/wallet/wallet-client';
import {
  buildSwapAllowanceContextKey,
  getSwapAllowanceSnapshot,
  refreshSwapAllowanceSnapshotQuietly,
  shouldPeriodicallyRefreshSwapAllowance,
  type SwapAllowanceContext,
} from '../../../domains/wallet/swap-allowance-snapshot';
import { decimalToUnits } from '../../../../../shared/amount';
import { logDevEvent } from '../../../../../shared/debug/dev-event-log';
import { t } from '../../../../../shared/i18n';
import type { RefreshTaskHandle } from '../../../../../shared/scheduler/global-refresh-scheduler';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { buildRouteFiAmountRefreshPlan } from '../modes/routefi/routefi-amount-refresh';
import type { QuoteRate } from '../quote/quote-estimate';
import { buildQuoteRate } from '../quote/quote-estimate';
import { buildQuoteRateCacheKey, setCachedQuoteRate } from '../quote/quote-rate-cache';
import { isTransientQuoteError } from '../quote/quote-error-policy';
import { setCachedPreview } from '../quote/quote-cache';
import {
  buildRouteFiBestRefreshAmountKey,
  buildRouteFiRouteCacheContext,
  consumeRouteFiBestRefreshQuote,
  deleteRouteFiRouteCacheEntry,
  getRouteFiRouteCacheEntry,
  noteRouteFiBestRefreshFailure,
  requestRouteFiBestRefresh,
  requestRouteFiBestRefreshBand,
  runRouteFiQuoteSingleFlight,
} from '../quote/routefi-route-cache';
import {
  buildSwapQuoteTimingContextKey,
  recordSwapQuoteTiming,
} from '../quote/swap-quote-timing';
import { previewInput, previewOutput } from './swap-display-helpers';
import { buildSwapAsyncContext, isAbortError, sameSwapAsyncContext, sameSwapTokenAccountContext } from './swap-async-context';
import { isInternalSwapMode } from './swap-internal-mode-state';
import { resolveQuoteReadyStatus } from './swap-quote-status-helpers';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import { isUnifiedSwapChain, isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import type { SwapStatus } from '../tx/swap-status';
import { shouldPauseQuoteForSubmitAttempt, type SubmitAttemptState } from '../tx/swap-submit-attempt';
import { loadInternalMode } from './internal-mode-loaders';
import { getSwapQuoteRegistry } from './quote-registry-runtime';
import type { InternalModeInitState, SwapAsyncContext, SwapPairBalanceResult } from './swap-page-types';
import type {
  AccountAwareOutputRequest,
  AccountAwareOutputResolution,
  AccountAwareOutputState,
} from '../../../domains/routefi/onchain/account-aware-output';
import type {
  UnifiedDynamicSlippageRequest,
  UnifiedDynamicSlippageResolution,
  UnifiedDynamicSlippageState,
} from '../../../domains/unified/versions/single-plan-v7/dynamic-slippage';
export { reprojectFreshBscInternalAggregatorQuote } from './bsc-internal-aggregator-protection-projection';

const handlerPriceClient = new HandlerTokenPriceClient();
const allowancePeriodicCheckedAt = new Map<string, number>();

let finalQuoteRuntimePromise: Promise<typeof import('./swap-final-quote-runtime')> | undefined;
let routeFiErrorRuntimePromise: Promise<typeof import('../../../domains/routefi/errors')> | undefined;

function loadFinalQuoteRuntime() {
  finalQuoteRuntimePromise ??= import('./swap-final-quote-runtime').catch((error) => {
    finalQuoteRuntimePromise = undefined;
    throw error;
  });
  return finalQuoteRuntimePromise;
}

function loadRouteFiErrorRuntime() {
  routeFiErrorRuntimePromise ??= import('../../../domains/routefi/errors').catch((error) => {
    routeFiErrorRuntimePromise = undefined;
    throw error;
  });
  return routeFiErrorRuntimePromise;
}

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

export interface SwapRefreshEffectInput {
  activePriceTokens: Token[];
  activeSwapMode: SwapMode;
  approvalMode: SwapApprovalMode;
  balanceDirtyKey: string;
  chainId: number;
  currentQuoteKey: string;
  estimatedQuoteActive: boolean;
  hasActiveAmount: boolean;
  internalModeInitKey: string;
  internalModeInitState?: InternalModeInitState;
  isPreviewFresh: boolean;
  knownPricePoolKinds?: Record<string, HandlerPoolKind>;
  pollingQuoteContext?: QuoteRequestContext;
  previewKey: string;
  quotePollingSubmitting: boolean;
  quoteRefreshRequestRevision: number;
  quoteResult?: QuoteResult;
  refreshDefaultGasPrice?: () => Promise<string | undefined>;
  allowanceReadinessKey: string;
  allowanceContext?: SwapAllowanceContext;
  allowanceRefreshIntervalMs: number;
  readinessPrecheckKey: string;
  onchainRecipient?: `0x${string}`;
  baseSlippageBps: number;
  accountAwareOutputRequest?: AccountAwareOutputRequest;
  accountAwareOutputResolution: AccountAwareOutputResolution;
  unifiedDynamicSlippageRequest?: UnifiedDynamicSlippageRequest;
  unifiedDynamicSlippageResolution: UnifiedDynamicSlippageResolution;
  status: SwapStatus;
  tokenIn?: Token;
  tokenOut?: Token;
  tokenPriceKey: string;
  wallet?: WalletState;
  balanceDirtyKeyRef: { current: string };
  latestSwapAsyncContextRef: { current: SwapAsyncContext };
  latestSwapStatusRef: { current: SwapStatus };
  latestAccountAwareOutputIdentityRef: { current: string };
  latestUnifiedDynamicSlippageIdentityRef: { current: string };
  submitAttemptRef: { current: SubmitAttemptState };
  pendingSwapRefreshRunKeyRef: { current: string };
  readinessPrecheckKeyRef: { current: string };
  swapRefreshHandleRef: { current: RefreshTaskHandle | null };
  setCurrentQuoteKey: Dispatch<StateUpdater<string>>;
  clearTransientQuoteError: () => void;
  setTransientQuoteError: Dispatch<StateUpdater<string>>;
  setEstimatedQuoteActive: Dispatch<StateUpdater<boolean>>;
  setExecutablePreviewKey: Dispatch<StateUpdater<string>>;
  setFinalQuote: Dispatch<StateUpdater<FinalQuote | undefined>>;
  setInternalModeKind: Dispatch<StateUpdater<InternalPoolKind | undefined>>;
  clearInit: Dispatch<StateUpdater<InternalModeInitState | undefined>>;
  setLastInternalQuoteResult: Dispatch<StateUpdater<QuoteResult | undefined>>;
  setPayAmount: Dispatch<StateUpdater<string>>;
  setPayBalance: (balance: string | undefined) => void;
  setPreview: Dispatch<StateUpdater<PreviewQuote | undefined>>;
  setPreviewKey: Dispatch<StateUpdater<string>>;
  setPriceRefreshKey: Dispatch<StateUpdater<number>>;
  setPrices: Dispatch<StateUpdater<Record<string, number>>>;
  setQuoteBlockingMessage: Dispatch<StateUpdater<string>>;
  setQuotePollingActive: Dispatch<StateUpdater<boolean>>;
  setQuoteRate: Dispatch<StateUpdater<QuoteRate | undefined>>;
  setQuoteResult: Dispatch<StateUpdater<QuoteResult | undefined>>;
  setReadinessPrecheckReadyKey: Dispatch<StateUpdater<string>>;
  setReceiveAmount: Dispatch<StateUpdater<string>>;
  setReceiveBalance: (balance: string | undefined) => void;
  setStatus: Dispatch<StateUpdater<SwapStatus>>;
  setAccountAwareOutputState: Dispatch<StateUpdater<AccountAwareOutputState>>;
  setUnifiedDynamicSlippageState: Dispatch<StateUpdater<UnifiedDynamicSlippageState>>;
  reselect: () => void;
}

export async function runSwapAllowancePeriodicRefresh(
  input: SwapRefreshEffectInput,
  control: Pick<SwapRefreshRuntimeControl, 'isStopped'>,
): Promise<void> {
  const context = input.allowanceContext;
  if (!input.hasActiveAmount || !input.wallet || !context) return;
  if (['approving', 'approvalPending', 'batchSubmitting', 'swapSubmitting'].includes(
    input.submitAttemptRef.current.phase,
  )) return;
  const snapshot = getSwapAllowanceSnapshot(context);
  if (!shouldPeriodicallyRefreshSwapAllowance(snapshot, input.approvalMode)) return;
  const key = buildSwapAllowanceContextKey(context);
  const now = Date.now();
  if (now - (allowancePeriodicCheckedAt.get(key) ?? 0) < input.allowanceRefreshIntervalMs) return;
  allowancePeriodicCheckedAt.set(key, now);
  try {
    await refreshSwapAllowanceSnapshotQuietly({
      ...context,
      client: createSelectedWalletPublicClient(input.wallet),
    });
  } catch {
    // 安静周期失败保留最近 ready snapshot；明确失效刷新仍由事件路径负责。
  }
  if (control.isStopped()) return;
}

export interface SwapRefreshRuntimeControl {
  isStopped: () => boolean;
  quoteControllerRef: { current: AbortController | undefined };
}

export async function runSwapPriceRefreshRuntime(
  input: SwapRefreshEffectInput,
  control: Pick<SwapRefreshRuntimeControl, 'isStopped'>,
): Promise<void> {
  if (!input.hasActiveAmount || !input.activePriceTokens.length || !input.tokenPriceKey) return;
  // 报价按链出块周期刷新，但 USD 市价只用于 UI 和价格影响展示。命中新鲜缓存时
  // 不再调用 PriceLens，避免同一条 V7 路径每个报价周期都重复询价并反写 Route 缓存。
  const unifiedRuntime = isUnifiedSwapChain(input.chainId);
  if (unifiedRuntime && getCachedPrices(input.tokenPriceKey)) return;
  try {
    input.setPriceRefreshKey((key) => key + 1);
    const quoteResult = input.quoteResult;
    const cacheKey = unifiedRuntime
      ? input.tokenPriceKey
      : buildHandlerPriceCacheKey(
          input.chainId,
          input.activePriceTokens,
          input.knownPricePoolKinds,
          buildHandlerPriceContextKey(input.chainId, quoteResult),
        );
    const nextPrices = await handlerPriceClient.getTokenPrices(
      input.chainId,
      input.activePriceTokens,
      input.knownPricePoolKinds,
      { quoteResult },
    );
    if (control.isStopped() || !Object.keys(nextPrices).length) return;
    setCachedPrices(cacheKey, nextPrices);
    input.setPrices((current) => ({ ...current, ...nextPrices }));
  } catch {
    // USD 价格只用于展示，刷新失败保持当前值，避免扰动交易主流程。
  }
}

export function canRefreshSwapQuote(
  input: Pick<
    SwapRefreshEffectInput,
    | 'currentQuoteKey'
    | 'estimatedQuoteActive'
    | 'hasActiveAmount'
    | 'pollingQuoteContext'
    | 'quotePollingSubmitting'
    | 'status'
  >,
): boolean {
  const quoteContextReady = input.hasActiveAmount
    && Boolean(input.pollingQuoteContext && input.currentQuoteKey);
  const initialQuoteReady = quoteContextReady && input.status === 'previewLoading';
  return canPollQuote({
    enabled: quoteContextReady,
    pageVisible: true,
    hasActiveAmount: input.hasActiveAmount,
    inputIdle: quoteContextReady,
    submitting: input.quotePollingSubmitting,
    estimatedQuoteActive: initialQuoteReady ? false : input.estimatedQuoteActive,
  });
}

export function shouldShowSwapQuoteRefreshLoading(
  input: Pick<SwapRefreshEffectInput, 'isPreviewFresh' | 'previewKey'>,
  requestKey: string,
): boolean {
  return !input.isPreviewFresh || input.previewKey !== requestKey;
}

export function shouldUseLegacyInternalAggregate(
  input: Pick<
    SwapRefreshEffectInput,
    | 'activeSwapMode'
    | 'chainId'
    | 'currentQuoteKey'
    | 'hasActiveAmount'
    | 'internalModeInitKey'
    | 'internalModeInitState'
    | 'pollingQuoteContext'
  >,
  unifiedRuntime = isUnifiedSwapRuntime(input.chainId),
): boolean {
  return !unifiedRuntime
    && isInternalSwapMode(input.activeSwapMode)
    && Boolean(input.internalModeInitState && input.internalModeInitState.key === input.internalModeInitKey)
    && input.hasActiveAmount
    && Boolean(input.pollingQuoteContext && input.currentQuoteKey);
}

export async function runSwapRefreshRuntime(
  input: SwapRefreshEffectInput,
  control: SwapRefreshRuntimeControl,
  options: { skipQuote?: boolean; skipReadiness?: boolean } = {},
): Promise<void> {
    const quoteCanRefresh = () => canRefreshSwapQuote(input);

    const isCurrentQuoteContext = (requestKey: string) => sameSwapAsyncContext(
      buildSwapAsyncContext({
        quoteKey: requestKey,
        tokenIn: input.tokenIn,
        tokenOut: input.tokenOut,
        account: input.wallet?.account,
      }),
      input.latestSwapAsyncContextRef.current,
    );

    const applyQuoteRefreshResult = (result: QuoteResult, requestKey: string) => {
      if (
        control.isStopped()
        || result.requestKey !== requestKey
        || !result.preview
        || !isCurrentQuoteContext(requestKey)
      ) return;
      input.setQuoteBlockingMessage('');
      // 后台报价成功只能清理由报价请求自身产生的瞬时错误，不能覆盖用户刚刚
      // 点击交易后得到的 estimateGas / 合约错误。
      input.clearTransientQuoteError();
      setCachedPreview(input.chainId, requestKey, result.preview);
      input.setPreview(result.preview);
      input.setQuoteResult(result);
      input.setLastInternalQuoteResult(result.internalDetails ? result : undefined);
      input.setInternalModeKind(result.internalDetails?.kind);
      input.setPreviewKey(requestKey);
      input.setExecutablePreviewKey(requestKey);
      if (
        !shouldPauseQuoteForSubmitAttempt(input.submitAttemptRef.current.phase)
        && input.latestSwapStatusRef.current !== 'approveReady'
        && input.latestSwapStatusRef.current !== 'approvalPending'
      ) {
        input.setStatus(resolveQuoteReadyStatus(result));
      }
      input.setEstimatedQuoteActive(false);
      if (__DEV_EVENT_LOG__) {
        recordSwapQuoteTiming('quote:displayed', {
          contextKey: buildSwapQuoteTimingContextKey({
            chainId: input.chainId,
            tokenIn: input.tokenIn?.address,
            tokenOut: input.tokenOut?.address,
            quoteSide: input.pollingQuoteContext?.quoteSide,
          }),
          amountKey: requestKey,
          terminal: true,
        });
      }
      if (result.previewRequest) {
        const nextRate = buildQuoteRate(result.previewRequest, result.preview, 'confirmed');
        if (nextRate) {
          setCachedQuoteRate(buildQuoteRateCacheKey(result.previewRequest, result.sourceId), nextRate);
          input.setQuoteRate(nextRate);
        }
      }
      const previewQuoteSide = result.previewRequest?.quoteSide ?? result.preview.quoteSide;
      if (previewQuoteSide === 'EXACT_INPUT') input.setReceiveAmount(previewOutput(result.preview, input.tokenIn, input.tokenOut));
      else input.setPayAmount(previewInput(result.preview, input.tokenIn, input.tokenOut));
    };

    const canResetUnavailableQuote = (requestKey: string): boolean => {
      if (control.isStopped()) return false;
      if (!isCurrentQuoteContext(requestKey)) return false;
      if (shouldPauseQuoteForSubmitAttempt(input.submitAttemptRef.current.phase)) return false;
      if (input.latestSwapStatusRef.current !== 'previewLoading' && input.previewKey === requestKey) return false;
      return true;
    };

    const resetUnavailableQuote = async (quoteError: unknown, requestKey: string) => {
      if (!canResetUnavailableQuote(requestKey)) return;
      let message: string;
      try {
        const { friendlyError } = await loadRouteFiErrorRuntime();
        message = friendlyError(quoteError);
      } catch {
        message = t('Quote failed. Try again later.');
      }
      if (!canResetUnavailableQuote(requestKey)) return;
      if (__DEV_EVENT_LOG__) {
        const { getRouteFiOnchainErrorCode } = await import('../../../domains/routefi/onchain/errors');
        if (!canResetUnavailableQuote(requestKey)) return;
        if (getRouteFiOnchainErrorCode(quoteError) === 'TOKEN_TO_TOKEN_NOT_ALLOWED') {
          logDevEvent(
            'quote',
            'routefi:TOKEN_TO_TOKEN_NOT_ALLOWED',
            () => ({
              code: 'TOKEN_TO_TOKEN_NOT_ALLOWED',
              chainId: input.chainId,
              quoteSide: input.pollingQuoteContext?.quoteSide,
              tokenIn: input.pollingQuoteContext?.inputToken.address ?? input.tokenIn?.address,
              tokenOut: input.pollingQuoteContext?.outputToken.address ?? input.tokenOut?.address,
              requestKey,
              message: quoteError instanceof Error ? quoteError.message : String(quoteError),
              error: quoteError,
            }),
            'error',
          );
        }
      }
      if (isTransientQuoteError(quoteError)) {
        // 后台刷新遇到运输层抖动时，软过期报价在链级硬期限内继续可执行且静默重试，
        // 避免弱网把一次可提交交易降级成 loading。硬期限到达后才进入阻塞状态。
        if (input.isPreviewFresh && input.previewKey === requestKey) {
          input.clearTransientQuoteError();
          return;
        }
        input.setStatus('previewLoading');
        input.setQuoteBlockingMessage('');
        input.setTransientQuoteError(message);
        input.setExecutablePreviewKey('');
        input.setFinalQuote(undefined);
        return;
      }
      input.setStatus('quoteUnavailable');
      input.setQuoteBlockingMessage(message);
      input.clearTransientQuoteError();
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

    const refreshRouteFiQuote = async () => {
      if (!input.pollingQuoteContext || !input.currentQuoteKey || !quoteCanRefresh()) return;
      const requestKey = input.currentQuoteKey;
      const showLoading = shouldShowSwapQuoteRefreshLoading(input, requestKey);
      if (showLoading) input.setQuotePollingActive(true);
      try {
        const amountRefreshInput = {
          chainId: input.chainId,
          tokenIn: input.pollingQuoteContext.inputToken,
          tokenOut: input.pollingQuoteContext.outputToken,
          payAmount: input.pollingQuoteContext.payAmount,
          receiveAmount: input.pollingQuoteContext.receiveAmount,
          quoteSide: input.pollingQuoteContext.quoteSide,
          slippageBps: input.pollingQuoteContext.slippageBps,
          feeMode: input.pollingQuoteContext.feeMode,
          feeConfigVersion: input.pollingQuoteContext.feeConfigVersion,
          exactOutTaxBps: input.pollingQuoteContext.exactOutTaxBps,
          account: input.pollingQuoteContext.account,
        };
        const cacheContext = buildRouteFiRouteCacheContext(input.pollingQuoteContext);
        let cachedRoute = await getRouteFiRouteCacheEntry(cacheContext);
        const completedBestQuote = consumeRouteFiBestRefreshQuote(
          cacheContext,
          buildRouteFiBestRefreshAmountKey(input.pollingQuoteContext),
        );
        const readQuote = async (route?: RouteFiOnchainQuoteResult['route']) => {
          return runRouteFiQuoteSingleFlight({
            context: cacheContext,
            requestKey,
            routeHash: route?.routeHash,
          }, async () => {
            const quoteRead = await executeAggregateReadPlan({
              chainId: input.chainId,
              source: route ? 'routefi:amount-refresh:route' : 'routefi:amount-refresh:best',
              client: createRouteFiQuoteRpcClient(input.chainId),
              plan: buildRouteFiAmountRefreshPlan({ ...amountRefreshInput, route }),
            });
            return quoteRead.values['routefi.quote'] as RouteFiOnchainQuoteResult | undefined;
          });
        };
        const discoverBest = () => requestRouteFiBestRefresh({
          context: cacheContext,
          amountKey: buildRouteFiBestRefreshAmountKey(input.pollingQuoteContext!),
          priority: 'user',
          task: () => readQuote(),
        });
        let rawQuote: RouteFiOnchainQuoteResult | undefined = completedBestQuote;
        if (!rawQuote && cachedRoute) rawQuote = await readQuote(cachedRoute.route);
        else if (!rawQuote) {
          const discovery = await discoverBest();
          if (discovery.status === 'superseded') return;
          rawQuote = discovery.quote;
        }
        if (
          cachedRoute
          && rawQuote
          && (!rawQuote.ok || !rawQuote.route.legs.length || rawQuote.route.routeHash !== cachedRoute.route.routeHash)
        ) {
          await deleteRouteFiRouteCacheEntry(cacheContext);
          cachedRoute = undefined;
          const discovery = await discoverBest();
          if (discovery.status === 'superseded') return;
          rawQuote = discovery.quote;
        }
        if (!rawQuote) return;
        if (cachedRoute && requestRouteFiBestRefreshBand(cachedRoute, rawQuote) !== undefined) {
          void discoverBest()
            .then((outcome) => {
              if (outcome.status === 'completed' && !outcome.quote?.ok) throw new Error('ROUTEFI_BEST_REFRESH_FAILED');
            })
            .catch(() => noteRouteFiBestRefreshFailure(cachedRoute!));
        }
        const result = buildRouteFiQuoteResultFromRaw({
          context: input.pollingQuoteContext,
          requestKey,
          quote: rawQuote,
        });
        applyQuoteRefreshResult(result, requestKey);
      } catch (quoteError) {
        await resetUnavailableQuote(quoteError, requestKey);
      } finally {
        if (showLoading && isCurrentQuoteContext(requestKey)) input.setQuotePollingActive(false);
      }
    };

    const refreshInternalAggregate = async () => {
      if (!input.pollingQuoteContext || !input.currentQuoteKey || !quoteCanRefresh()) return;
      if (!input.internalModeInitState || input.internalModeInitState.key !== input.internalModeInitKey) return;
      const mode = input.internalModeInitState.match.kind;
      if (input.activeSwapMode !== mode) return;
      const internalIntent = input.pollingQuoteContext.internalIntent;
      if ((mode === 'fourmeme' || mode === 'flap') && !internalIntent) return;
      if (
        (mode === 'flap'
          || mode === 'cheese'
          || internalIntent?.executionRoute === 'fourmeme-native-bridge')
        && input.pollingQuoteContext.quoteSide === 'exactOut'
      ) return;
      const requestKey = input.currentQuoteKey;
      const showLoading = shouldShowSwapQuoteRefreshLoading(input, requestKey);
      if (showLoading) input.setQuotePollingActive(true);
      try {
        if (input.pollingQuoteContext.internalAggregatorIntent) {
          const { refreshBscInternalAggregatorQuote } = await import(
            './bsc-internal-aggregator-route-refresh-runtime',
          );
          try {
            const result = await refreshBscInternalAggregatorQuote({
              context: input.pollingQuoteContext,
              match: input.internalModeInitState.match,
              requestKey,
            });
            applyQuoteRefreshResult(result, requestKey);
            return;
          } catch (error) {
            if (!(error instanceof Error && error.message === 'BSC_INTERNAL_AGGREGATOR_OFFICIAL_FALLBACK')) {
              throw error;
            }
          }
        }
        const loadedMode = await loadInternalMode(mode);
        const inputAmount = input.pollingQuoteContext.payAmount
          ? BigInt(decimalToUnits(input.pollingQuoteContext.payAmount, input.pollingQuoteContext.inputToken.decimals))
          : 0n;
        const outputAmount = input.pollingQuoteContext.receiveAmount
          ? BigInt(decimalToUnits(input.pollingQuoteContext.receiveAmount, input.pollingQuoteContext.outputToken.decimals))
          : 0n;
        let plan: AggregateReadPlan;
        if (loadedMode.kind === 'fourmeme') {
          plan = loadedMode.module.buildFourMemeAmountRefreshPlan({
            chainId: input.chainId,
            match: input.internalModeInitState.match,
            quoteSide: input.pollingQuoteContext.quoteSide,
            inputAmount,
            outputAmount,
            intent: internalIntent!,
          });
        } else if (loadedMode.kind === 'flap') {
          plan = loadedMode.module.buildFlapAmountRefreshPlan({
            chainId: input.chainId,
            match: input.internalModeInitState.match,
            inputAmount,
            intent: internalIntent!,
          });
        } else if (loadedMode.kind === 'openfour') {
          plan = loadedMode.module.buildOpenFourAmountRefreshPlan({
            chainId: input.chainId,
            match: input.internalModeInitState.match,
            quoteSide: input.pollingQuoteContext.quoteSide,
            trader: input.pollingQuoteContext.account,
            inputAmount,
            outputAmount,
          });
        } else {
          if (!input.internalModeInitState.cheeseRuntime) throw new Error('CHEESE_RUNTIME_MISSING');
          plan = loadedMode.module.buildCheeseAmountRefreshPlan({
            chainId: input.chainId,
            match: input.internalModeInitState.match,
            runtime: input.internalModeInitState.cheeseRuntime,
            inputAmount,
          });
        }
        const aggregate = await executeAggregateReadPlan({
          chainId: input.chainId,
          source: `${mode}:amount-refresh`,
          plan,
        });
        let aggregateValues = aggregate.values;
        if (loadedMode.kind === 'fourmeme' && internalIntent?.executionRoute === 'fourmeme-native-bridge') {
          const trySell = aggregate.values['fourmeme.trySell'] as readonly unknown[] | undefined;
          const quoteTokenAddress = input.internalModeInitState.raisedToken.address;
          const quoteAmount = input.internalModeInitState.match.isSell
            ? trySell?.[2]
            : aggregate.values['fourmeme.calcTokenOut'];
          if (
            typeof quoteAmount !== 'bigint'
            || quoteAmount <= 0n
            || (input.internalModeInitState.match.isSell
              && String(trySell?.[1]).toLowerCase() !== quoteTokenAddress.toLowerCase())
          ) throw new Error('FOURMEME_NATIVE_QUOTE_UNAVAILABLE');
          const bridgeAggregate = await executeAggregateReadPlan({
            chainId: input.chainId,
            source: `${mode}:native-bridge-refresh`,
            plan: loadedMode.module.buildFourMemeNativeBridgeQuotePlan({
              chainId: input.chainId,
              match: input.internalModeInitState.match,
              direction: input.internalModeInitState.match.isSell ? 'sell' : 'buy',
              quoteTokenAddress,
              quoteAmount,
            }),
          });
          aggregateValues = { ...aggregate.values, ...bridgeAggregate.values };
        }
        let result: QuoteResult;
        if (loadedMode.kind === 'fourmeme') {
          result = loadedMode.module.buildFourMemeQuoteResultFromAggregate({
              context: input.pollingQuoteContext,
              requestKey,
              match: input.internalModeInitState.match,
              raisedToken: input.internalModeInitState.raisedToken,
              values: aggregateValues,
            });
        } else if (loadedMode.kind === 'flap') {
          result = loadedMode.module.buildFlapQuoteResultFromAggregate({
                context: input.pollingQuoteContext,
                requestKey,
                match: input.internalModeInitState.match,
                raisedToken: input.internalModeInitState.raisedToken,
                values: aggregateValues,
              });
        } else if (loadedMode.kind === 'openfour') {
          result = loadedMode.module.buildOpenFourQuoteResultFromAggregate({
                context: input.pollingQuoteContext,
                requestKey,
                match: input.internalModeInitState.match,
                runtime: input.internalModeInitState.openFourRuntime as OpenFourRuntime,
                values: aggregate.values,
              });
        } else {
          result = loadedMode.module.buildCheeseQuoteResultFromAggregate({
            context: input.pollingQuoteContext,
            requestKey,
            match: input.internalModeInitState.match,
            raisedToken: input.internalModeInitState.raisedToken,
            runtime: input.internalModeInitState.cheeseRuntime as CheeseRuntime,
            values: aggregate.values,
          });
        }
        applyQuoteRefreshResult(result, requestKey);
      } catch (quoteError) {
        // 金额快速变化时，被最新前台报价替换的 pending 请求属于调度控制流，
        // 不能映射为“询价不可用”并清空仍在排队的最新相同币对请求。
        const aggregatorErrors = input.pollingQuoteContext?.internalAggregatorIntent
          ? await import('../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-errors')
          : undefined;
        if (aggregatorErrors?.isBscInternalAggregatorRequestSupersededError(quoteError)) return;
        if (
          mode === 'cheese'
          && quoteError instanceof Error
          && /^(CHEESE_POOL_CHANGED|CHEESE_POOL_NOT_TRADEABLE|CHEESE_QUOTE_TOKEN_CHANGED)$/.test(quoteError.message)
        ) {
          input.clearInit(undefined);
          input.reselect();
        }
        if (
          (mode === 'fourmeme' || mode === 'flap')
          && quoteError instanceof Error
          && /(INTERNAL_EXECUTION_IDENTITY_CHANGED|RAISED_TOKEN_CHANGED|NATIVE_BUY_DISABLED)/.test(quoteError.message)
        ) {
          input.clearInit(undefined);
          input.reselect();
        }
        const displayError = aggregatorErrors
            ? new Error(aggregatorErrors.friendlyBscInternalAggregatorError(quoteError))
          : quoteError;
        await resetUnavailableQuote(displayError, requestKey);
      } finally {
        if (showLoading && isCurrentQuoteContext(requestKey)) input.setQuotePollingActive(false);
      }
    };

    const refreshQuote = async () => {
      if (!input.pollingQuoteContext || !input.currentQuoteKey || !quoteCanRefresh() || control.quoteControllerRef.current) return;
      control.quoteControllerRef.current = new AbortController();
      const requestKey = input.currentQuoteKey;
      const showLoading = shouldShowSwapQuoteRefreshLoading(input, requestKey);
      if (showLoading) input.setQuotePollingActive(true);
      try {
        const result = await requestQuoteFromRegistry(getSwapQuoteRegistry(), input.pollingQuoteContext, {
          requestKey,
          signal: control.quoteControllerRef.current.signal,
        });
        applyQuoteRefreshResult(result, requestKey);
      } catch (quoteError) {
        if (isAbortError(quoteError)) return;
        await resetUnavailableQuote(quoteError, requestKey);
      } finally {
        control.quoteControllerRef.current = undefined;
        if (showLoading && isCurrentQuoteContext(requestKey)) input.setQuotePollingActive(false);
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
        if (
          (input.accountAwareOutputRequest && input.accountAwareOutputResolution.status === 'blocked')
          || (input.unifiedDynamicSlippageRequest && input.unifiedDynamicSlippageResolution.status === 'blocked')
        ) {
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
        if (control.isStopped() || input.readinessPrecheckKeyRef.current !== input.readinessPrecheckKey) return;
        if (!sameSwapAsyncContext(readinessContext, input.latestSwapAsyncContextRef.current)) {
          // 输入、代币或钱包已变化时释放本次 dirty key，避免过期预检占住新上下文的重试机会。
          if (input.readinessPrecheckKeyRef.current === input.readinessPrecheckKey) input.readinessPrecheckKeyRef.current = '';
          return;
        }
        const routeFiRefreshInFlight = isOnchainStandardQuoteSourceId(input.quoteResult.sourceId)
          && input.latestSwapStatusRef.current === 'previewLoading';
        if (!['previewReady', 'approveReady', 'approvalPending', 'readyToSwap'].includes(input.latestSwapStatusRef.current)
          && !routeFiRefreshInFlight) {
          // 内盘 source 首次确认时可能触发一次模式切换重报价；等 previewReady 恢复后再执行同一个预检 key。
          if (input.readinessPrecheckKeyRef.current === input.readinessPrecheckKey) input.readinessPrecheckKeyRef.current = '';
          return;
        }
        const accountRequest = input.accountAwareOutputRequest;
        const unifiedDynamicRequest = input.unifiedDynamicSlippageRequest;
        if (accountRequest && nextFinalQuote.needApprove) {
          input.setAccountAwareOutputState((current) => (
            current.status === 'waiting-allowance' && current.identity === accountRequest.identity
              ? current
              : { status: 'waiting-allowance', identity: accountRequest.identity }
          ));
        } else if (
          unifiedDynamicRequest
          && input.unifiedDynamicSlippageResolution.status === 'pending'
        ) {
          if (!input.unifiedDynamicSlippageResolution.lastKnownGood) input.setFinalQuote(undefined);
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
          const { simulateUnifiedDynamicSlippage } = await import(
            '../../../domains/unified/versions/single-plan-v7/dynamic-slippage-simulation',
          );
          const outcome = await simulateUnifiedDynamicSlippage(unifiedDynamicRequest);
          if (
            control.isStopped()
            || input.latestUnifiedDynamicSlippageIdentityRef.current !== unifiedDynamicRequest.identity
            || !sameSwapAsyncContext(readinessContext, input.latestSwapAsyncContextRef.current)
          ) return;
          input.setUnifiedDynamicSlippageState(
            outcome.status === 'unavailable' && lastKnownGood
              ? { ...outcome, lastKnownGood }
              : outcome,
          );
          return;
        } else if (
          accountRequest
          && input.accountAwareOutputResolution.status === 'pending'
          && accountRequest.allowanceReady
          && accountRequest.allowanceSufficient
        ) {
          // 首次模拟没有可执行保护值时才清空；兼容执行上下文的 freshness / Q 重验
          // 继续保留 last-known-good 派生值，避免后台刷新引起按钮和详情抖动。
          if (!input.accountAwareOutputResolution.lastKnownGood) input.setFinalQuote(undefined);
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
          const { simulateAccountAwareOutput } = await import(
            '../../../domains/routefi/onchain/account-aware-output-simulation',
          );
          const outcome = await simulateAccountAwareOutput(accountRequest);
          if (
            control.isStopped()
            || input.latestAccountAwareOutputIdentityRef.current !== accountRequest.identity
            || !sameSwapAsyncContext(readinessContext, input.latestSwapAsyncContextRef.current)
          ) return;
          input.setAccountAwareOutputState(
            outcome.status === 'unavailable' && lastKnownGood
              ? { ...outcome, lastKnownGood }
              : outcome,
          );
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
        input.setReadinessPrecheckReadyKey((readyKey) =>
          readyKey === input.allowanceReadinessKey ? '' : readyKey);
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
        if (control.isStopped() || input.balanceDirtyKeyRef.current !== input.balanceDirtyKey) return;
        if (!sameSwapTokenAccountContext(balanceContext, input.latestSwapAsyncContextRef.current)) return;
        input.setPayBalance(nextBalances.payBalance);
        input.setReceiveBalance(nextBalances.receiveBalance);
      } catch {
        if (!control.isStopped() && input.balanceDirtyKeyRef.current === input.balanceDirtyKey) {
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
          readinessPrecheckKey: input.readinessPrecheckKey,
          balanceDirtyKey: input.balanceDirtyKey,
          hasActiveAmount: input.hasActiveAmount,
        }));
      }
      try {
        const useRouteFiDirectQuote = !options.skipQuote &&
          input.activeSwapMode === 'routefi' &&
          !isUnifiedSwapRuntime(input.chainId) &&
          input.hasActiveAmount &&
          Boolean(input.pollingQuoteContext && input.currentQuoteKey);
        const useInternalAggregate = !options.skipQuote
          && shouldUseLegacyInternalAggregate(input);
        const results = await Promise.allSettled([
          options.skipQuote
            ? Promise.resolve()
            : useRouteFiDirectQuote
              ? refreshRouteFiQuote()
              : useInternalAggregate
                ? refreshInternalAggregate()
                : refreshQuote(),
          options.skipReadiness ? Promise.resolve() : refreshBalancesDirty(),
          options.skipReadiness ? Promise.resolve() : refreshReadinessPrecheck(),
        ]);
        if (__DEV_EVENT_LOG__) {
          logDevEvent('swap-refresh', 'tick:end', () => ({
            chainId: input.chainId,
            currentQuoteKey: input.currentQuoteKey,
            durationMs: Math.round(performance.now() - startedAt),
            results: results.map((result) => result.status),
          }));
        }
      } catch (error) {
        if (__DEV_EVENT_LOG__) {
          logDevEvent('swap-refresh', 'tick:error', () => ({
            chainId: input.chainId,
            currentQuoteKey: input.currentQuoteKey,
            durationMs: Math.round(performance.now() - startedAt),
            error: error instanceof Error ? error.message : String(error),
          }));
        }
        throw error;
      }
    };

  await runSwapRefresh();
}
