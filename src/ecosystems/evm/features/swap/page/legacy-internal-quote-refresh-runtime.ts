import { decimalToUnits } from '../../../../../shared/amount';
import type { CheeseRuntime } from '../../../domains/quotes/internal/cheese-quote-model';
import type { OpenFourRuntime } from '../../../domains/quotes/internal/openfour-mapper';
import { type QuoteResult } from '../../../domains/quotes/quote-source';
import { executeAggregateReadPlan, type AggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import { loadInternalMode } from './internal-mode-loaders';
import { canRefreshSwapQuote, shouldShowSwapQuoteRefreshLoading } from './swap-refresh-policy';
import type { QuoteRefreshCallbacks, SwapRefreshEffectInput } from './swap-refresh-types';
export async function refreshInternalAggregate(input: SwapRefreshEffectInput, callbacks: QuoteRefreshCallbacks): Promise<void> {
  const { applyQuoteRefreshResult, resetUnavailableQuote, isCurrentQuoteContext } = callbacks;
  const quoteCanRefresh = () => canRefreshSwapQuote(input);
  if (!input.pollingQuoteContext || !input.currentQuoteKey || !quoteCanRefresh())
    return;
  if (!input.internalModeInitState || input.internalModeInitState.key !== input.internalModeInitKey)
    return;
  const mode = input.internalModeInitState.match.kind;
  if (input.activeSwapMode !== mode)
    return;
  const internalIntent = input.pollingQuoteContext.internalIntent;
  if ((mode === 'fourmeme' || mode === 'flap') && !internalIntent)
    return;
  if ((mode === 'flap'
    || mode === 'cheese'
    || internalIntent?.executionRoute === 'fourmeme-native-bridge')
    && input.pollingQuoteContext.quoteSide === 'exactOut')
    return;
  const requestKey = input.currentQuoteKey;
  const showLoading = shouldShowSwapQuoteRefreshLoading(input, requestKey);
  if (showLoading)
    input.setQuotePollingActive(true);
  try {
    if (input.pollingQuoteContext.internalAggregatorIntent) {
      const { refreshBscInternalAggregatorQuote } = await import('./bsc-internal-aggregator-route-refresh-runtime');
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
      if (!input.internalModeInitState.cheeseRuntime)
        throw new Error('CHEESE_RUNTIME_MISSING');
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
      if (typeof quoteAmount !== 'bigint'
        || quoteAmount <= 0n
        || (input.internalModeInitState.match.isSell
          && String(trySell?.[1]).toLowerCase() !== quoteTokenAddress.toLowerCase()))
        throw new Error('FOURMEME_NATIVE_QUOTE_UNAVAILABLE');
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
    if (aggregatorErrors?.isBscInternalAggregatorRequestSupersededError(quoteError))
      return;
    if (mode === 'cheese'
      && quoteError instanceof Error
      && /^(CHEESE_POOL_CHANGED|CHEESE_POOL_NOT_TRADEABLE|CHEESE_QUOTE_TOKEN_CHANGED)$/.test(quoteError.message)) {
      input.clearInit(undefined);
      input.reselect();
    }
    if ((mode === 'fourmeme' || mode === 'flap')
      && quoteError instanceof Error
      && /(INTERNAL_EXECUTION_IDENTITY_CHANGED|RAISED_TOKEN_CHANGED|NATIVE_BUY_DISABLED)/.test(quoteError.message)) {
      input.clearInit(undefined);
      input.reselect();
    }
    const displayError = aggregatorErrors
      ? new Error(aggregatorErrors.friendlyBscInternalAggregatorError(quoteError))
      : quoteError;
    await resetUnavailableQuote(displayError, requestKey);
  } finally {
    if (showLoading && isCurrentQuoteContext(requestKey))
      input.setQuotePollingActive(false);
  }
}
