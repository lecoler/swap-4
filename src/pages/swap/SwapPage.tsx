import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getChain, ZERO_ADDRESS } from '../../config/chains';
import { getEnv } from '../../config/env';
import { calculateUsdValuation, type ValuationResult } from '../../domains/market/usd-valuation';
import { formatOnChainError } from '../../shared/errors/onchain-error';
import type { TradeRecord } from '../../domains/history/trade-history';
import { GoPlusClient } from '../../domains/risk/goplus';
import { t } from '../../shared/i18n';
import { buildRiskCacheKey, getCachedRisk, setCachedRisk } from '../../domains/risk/risk-cache';
import { summarizeTokenRisk, type TokenRiskSummary } from '../../domains/risk/token-risk';
import { friendlyError } from '../../domains/routefi/errors';
import type { Address, FinalQuote, PreviewQuote, Token } from '../../domains/routefi/types';
import type { RouteFiOnchainRawQuote, RouteFiOnchainRoute } from '../../domains/routefi/onchain/types';
import { createDefaultQuoteSourceRegistry } from '../../domains/quotes/default-quote-source-registry';
import type { QuoteResult, QuoteSide as SourceQuoteSide } from '../../domains/quotes/quote-source';
import { findInternalRaisedToken } from '../../domains/quotes/internal/internal-raised-tokens';
import type { InternalPoolKind, InternalPoolMatch } from '../../domains/quotes/internal/internal-pool-types';
import type { OpenFourRuntime } from '../../domains/quotes/internal/openfour-mapper';
import { getFourMemeContracts } from '../../domains/quotes/internal/fourmeme-contracts';
import { getFlapContracts } from '../../domains/quotes/internal/flap-contracts';
import { getOpenFourContracts } from '../../domains/quotes/internal/openfour-contracts';
import { canPollQuote, requestQuoteFromRegistry } from '../../domains/quotes/quote-polling';
import { decimalToUnits, limitDecimalPlaces, percentDecimalAmount, unitsToDecimal } from '../../shared/amount';
import { buildQuoteCacheKey, getCachedPreview, setCachedPreview } from '../../features/swap/quote/quote-cache';
import { deriveQuoteDisplayState, selectDisplayQuoteResult } from '../../features/swap/quote/quote-display';
import {
  buildQuoteRate,
  estimateAmountIn,
  estimateAmountOut,
  isQuoteRateUsable,
  type QuoteRate,
} from '../../features/swap/quote/quote-estimate';
import { buildPreviewRequest } from '../../features/swap/quote/quote-mapping';
import { quoteSideFromEditedSide, type EditedSide } from '../../features/swap/core/quote-mode';
import { resolveStoredTokenSelection, storeTokenSelection } from '../../features/swap/core/token-selection';
import { resolveSeedAmount } from '../../features/swap/core/seed-amount';
import { clampSlippageBps, getStoredSlippageBps, storeSlippageBps } from '../../shared/settings/slippage';
import type { SwapStatus } from '../../features/swap/tx/swap-machine';
import type { ThemeMode } from '../../shared/theme/theme';
import {
  clearCustomTokens,
  getCustomTokens,
  removeCustomToken,
  saveCustomToken,
} from '../../domains/tokens/custom-tokens';
import { getCommonTokens, isCommonToken, resolveDefaultTokenPair } from '../../domains/tokens/common-tokens';
import { applyTokenPairSelection } from '../../domains/tokens/token-pair-selection';
import { tokenKey } from '../../domains/tokens/token-selector-model';
import { buildTokenRegistry } from '../../domains/tokens/token-registry';
import { getNativeWrapPair, getWrappedNative, type NativeWrapPair } from '../../domains/tokens/wrapped-native';
import { loadTokenList } from '../../domains/tokens/load-token-list';
import { switchWalletChain } from '../../domains/wallet/eip1193';
import { supportsAtomicBatch } from '../../domains/wallet/eip5792';
import type { WalletState } from '../../domains/wallet/wallet-types';
import type { RouteFiExecutionMode } from '../../domains/routefi/onchain/final-quote';
import { useGasSpeedSettings } from '../../domains/wallet/use-gas-speed-settings';
import { useBatchSettings } from '../../domains/wallet/use-batch-settings';
import { useFastSwapSettings } from '../../domains/wallet/use-fast-swap-settings';
import { resolveGasSpeedOverrides } from '../../domains/wallet/gas-overrides';
import { notifyTx, notifyTxFailed, notifyTxSubmitted, notifyTxSuccess } from '../../domains/tx/tx-notifications';
import { QuoteDetails } from '../../components/QuoteDetails';
import { SwapPanel } from '../../components/SwapPanel';
import { useLazyComponent } from '../../hooks/useLazyComponent';
import { buildTokenPricePollingCacheKey, PRICE_ACTIVE_POLL_INTERVAL_MS, PRICE_IDLE_POLL_INTERVAL_MS } from '../../hooks/useTokenPricePolling';
import { HandlerTokenPriceClient } from '../../domains/handler/handler-token-price-client';
import { detectHandlerPoolTypes } from '../../domains/handler/handler-pool-types';
import type { HandlerPoolKind } from '../../domains/handler/handler-types';
import {
  combinePairTax,
  commonTokenTaxResult,
  isHandlerTaxExcludedToken,
  quoteHandlerTaxBuyExpectedOut,
  simulateHandlerTokenTaxes,
  type HandlerTaxResult,
} from '../../domains/handler/handler-tax';
import { globalRefreshScheduler, requestRefreshIdleCallback, type RefreshTaskHandle } from '../../shared/scheduler/global-refresh-scheduler';
import { getCachedPrices, setCachedPrices } from '../../domains/market/price-cache';
import { logDevEvent } from '../../shared/debug/dev-event-log';
import { executeAggregateReadPlan } from '../../domains/rpc/aggregate-read-plan';
import { runSelectionOrchestrator, type SwapMode } from '../../features/swap/orchestration/swap-mode-orchestrator';
import { buildRouteFiModeInitPlan, buildRouteFiSeedContext } from '../../features/swap/modes/routefi/routefi-mode-init';
import { buildRouteFiAmountRefreshPlan } from '../../features/swap/modes/routefi/routefi-amount-refresh';
import { runPostTxAggregateRefresh } from '../../features/swap/orchestration/post-tx-refresh';
import {
  buildFourMemeAmountRefreshPlan,
  buildFourMemeInitPlan,
  buildFourMemeQuoteResultFromAggregate,
} from '../../features/swap/modes/fourmeme/fourmeme-mode';
import {
  buildFlapAmountRefreshPlan,
  buildFlapInitPlan,
  buildFlapQuoteResultFromAggregate,
  getFlapQuoteTokenAddressFromValue,
} from '../../features/swap/modes/flap/flap-mode';
import {
  buildOpenFourAmountRefreshPlan,
  buildOpenFourInitContextFromAggregate,
  buildOpenFourInitPlan,
  buildOpenFourQuoteResultFromAggregate,
} from '../../features/swap/modes/openfour/openfour-mode';
import { buildRouteFiQuoteResultFromRaw } from '../../domains/quotes/routefi-onchain-quote-source';
import type { RouteFiOnchainQuoteResult } from '../../domains/routefi/onchain/types';
import { setCachedAllowance, writeApprovedAllowanceFromTx } from '../../features/swap/tx/allowance-readiness';

const env = getEnv();
const quoteRegistry = createDefaultQuoteSourceRegistry();
const handlerPriceClient = new HandlerTokenPriceClient();
const goPlus = new GoPlusClient(env.riskApiBaseUrl);
const QUOTE_DEBOUNCE_MS = 200;
const SEED_QUOTE_IDLE_TIMEOUT_MS = 1500;
const SEED_QUOTE_FALLBACK_DELAY_MS = 1000;
const POST_TX_REFRESH_INTERVAL_MS = 1_500;
const ROUTEFI_DISPLAY_OFFSET_BPS = 80n;
const BPS_DENOMINATOR = 10_000n;
const USE_DIRECT_SWAP_AGGREGATE = import.meta.env.MODE !== 'test';

const loadTokenSelector = () => import('../../components/TokenSelector').then((module) => module.TokenSelector);
const loadManageTokensDialog = () => import('../../components/ManageTokensDialog').then((module) => module.ManageTokensDialog);
const loadSwapSettingsDialog = () => import('../../components/SwapSettingsDialog').then((module) => module.SwapSettingsDialog);
const loadSwapChartDialog = () => import('../../components/SwapChartDialog').then((module) => module.SwapChartDialog);
const loadTokenRiskDialog = () => import('../../components/TokenRiskDialog').then((module) => module.TokenRiskDialog);
const loadRouteFiAdvancedRouteDialog = () =>
  import('../../components/RouteFiAdvancedRouteDialog').then((module) => module.RouteFiAdvancedRouteDialog);

function scheduleSeedQuoteWarmup(callback: () => void): () => void {
  // seed 预询价保留“用户输入前预热”的价值，但让浏览器先完成首屏渲染和高优先级交互。
  return requestRefreshIdleCallback(callback, SEED_QUOTE_IDLE_TIMEOUT_MS, SEED_QUOTE_FALLBACK_DELAY_MS, 'selection-prewarm');
}

function unavailableHandlerTaxResult(): HandlerTaxResult {
  return {
    status: 'unavailable',
    buyTaxBps: null,
    sellTaxBps: null,
    transferTaxBps: null,
    failedStage: 0,
    statusBits: 0,
  };
}

function nativeTokenRisk(): TokenRiskSummary {
  return {
    severity: 'low',
    flags: [t('risk.nativeToken')],
    trusted: true,
    raw: null,
    items: [],
  };
}

function fallbackTokens(chainId: number): Token[] {
  const commonTokens = getCommonTokens(chainId);
  if (commonTokens.length >= 2) {
    const { tokenIn, tokenOut } = resolveDefaultTokenPair(chainId, commonTokens);
    return [
      ...(tokenIn ? [tokenIn] : []),
      ...(tokenOut ? [tokenOut] : []),
      ...commonTokens.filter((token) => token.address !== tokenIn?.address && token.address !== tokenOut?.address),
    ];
  }
  const chain = getChain(chainId);
  const native: Token = {
    chainId,
    address: ZERO_ADDRESS,
    symbol: chain.nativeCurrency.symbol,
    name: chain.nativeCurrency.name,
    decimals: chain.nativeCurrency.decimals,
  };
  const stable: Token = {
    chainId,
    address:
      chainId === 56
        ? '0x55d398326f99059ff775485246999027b3197955'
        : '0xdac17f958d2ee523a2206206994597c13d831ec7',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: chainId === 1 ? 6 : 18,
  };
  return [native, stable];
}

function initialTokenList(chainId: number): Token[] {
  // 普通兑换已迁移到 CA 询价，无 backend loader 时不要把旧 Java token list 缓存带回页面。
  return buildTokenRegistry(chainId, fallbackTokens(chainId), getCustomTokens(chainId)).tokens;
}

function getRouteFiRouteFromQuoteResult(result?: QuoteResult): RouteFiOnchainRoute | undefined {
  if (result?.sourceId !== 'routefi') return undefined;
  const raw = result.raw as Partial<RouteFiOnchainRawQuote> | undefined;
  return raw?.quote?.route?.legs?.length ? raw.quote.route : undefined;
}

async function buildFinalQuoteForSource(input: {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  outputToken: Token;
  account: `0x${string}`;
  routeFiExecutionMode?: RouteFiExecutionMode;
}): Promise<FinalQuote> {
  if (input.quote.sourceId === 'native-wrap') {
    const { buildNativeWrapFinalQuote } = await import('../../domains/quotes/native-wrap/native-wrap-final-quote');
    return buildNativeWrapFinalQuote({
      chainId: input.chainId,
      inputToken: input.inputToken,
      outputToken: input.outputToken,
      inputAmount: input.quote.inputAmount ?? '0',
      account: input.account,
    });
  }
  if (input.quote.sourceId === 'routefi') {
    const { buildRouteFiOnchainFinalQuote } = await import('../../domains/routefi/onchain/final-quote');
    return buildRouteFiOnchainFinalQuote({
      chainId: input.chainId,
      quote: input.quote,
      inputToken: input.inputToken,
      account: input.account,
      executionMode: input.routeFiExecutionMode ?? 'fixed-route',
    });
  }

  const { buildInternalFinalQuote } = await import('../../domains/quotes/internal/internal-trade-plan');
  return buildInternalFinalQuote({
    chainId: input.chainId,
    quote: input.quote,
    inputToken: input.inputToken,
    account: input.account,
  });
}

function roundUpDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

function routeFiDisplayAmount(value: string | undefined, quoteSource: string | undefined, side: 'pay' | 'receive'): string | undefined {
  if (!value || quoteSource !== 'routefi-onchain') return value;
  try {
    const raw = BigInt(value);
    if (raw <= 0n) return value;
    // 该偏移只用于界面预估值展示，不能回写到 quote、滑点保护或交易 calldata。
    return side === 'receive'
      ? roundUpDiv(raw * (BPS_DENOMINATOR + ROUTEFI_DISPLAY_OFFSET_BPS), BPS_DENOMINATOR).toString()
      : ((raw * (BPS_DENOMINATOR - ROUTEFI_DISPLAY_OFFSET_BPS)) / BPS_DENOMINATOR).toString();
  } catch {
    return value;
  }
}

function previewOutput(preview: PreviewQuote | undefined, tokenOut: Token | undefined): string {
  const value = preview?.expectedAmountOut ?? preview?.requestedAmountOut;
  const displayValue = routeFiDisplayAmount(value, preview?.source, 'receive');
  return displayValue && tokenOut ? limitDecimalPlaces(unitsToDecimal(displayValue, tokenOut.decimals), tokenOut.decimals) : '';
}

function previewInput(preview: PreviewQuote | undefined, tokenIn: Token | undefined): string {
  const value = preview?.requiredAmountIn ?? preview?.maxAmountIn;
  const displayValue = routeFiDisplayAmount(value, preview?.source, 'pay');
  return displayValue && tokenIn ? limitDecimalPlaces(unitsToDecimal(displayValue, tokenIn.decimals), tokenIn.decimals) : '';
}

function safeDecimalToUnits(value: string, decimals: number): string | undefined {
  if (!value || Number(value) <= 0) return undefined;
  try {
    return decimalToUnits(value, decimals);
  } catch {
    return undefined;
  }
}

function hasPositiveDisplayAmount(value: string, token: Token | undefined): boolean {
  if (!token) return false;
  const units = safeDecimalToUnits(value, token.decimals);
  return Boolean(units && BigInt(units) > 0n);
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function toSourceQuoteSide(side: 'EXACT_INPUT' | 'EXACT_OUTPUT'): SourceQuoteSide {
  return side === 'EXACT_INPUT' ? 'exactIn' : 'exactOut';
}

function normalizeInternalProgressPercent(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  // 内盘来源可能返回 0-1 比例或 0-100 百分比；业务判断先统一成百分比。
  return value > 0 && value <= 1 ? value * 100 : value;
}

function resolveQuoteReadyStatus(result: QuoteResult): SwapStatus {
  const details = result.internalDetails;
  if (!details) return 'previewReady';
  if ((normalizeInternalProgressPercent(details.progressRate) ?? 0) >= 100) return 'launched';
  if (details.kind === 'fourmeme' && details.status !== undefined && details.status !== 0) return 'tradingUnavailable';
  if (details.kind === 'openfour' && details.status !== undefined && details.status !== 0) return 'tradingUnavailable';
  if (details.kind === 'flap' && details.status !== undefined && details.status !== 1) return 'tradingUnavailable';
  return 'previewReady';
}

function nativeWrapSubmitText(pair: NativeWrapPair | undefined, tokenIn: Token | undefined): string | undefined {
  if (!pair || !tokenIn) return undefined;
  // 产品要求 native <-> wrapped native 的主按钮固定展示英文 Swap，不再区分“包装/解包”。
  return 'Swap';
}

function nativeWrapTxTitle(pair: NativeWrapPair): string {
  return pair.direction === 'wrap' ? t('txToast.wrapTitle') : t('txToast.unwrapTitle');
}

function nativeWrapRouteFallback(pair: NativeWrapPair): string {
  return pair.direction === 'wrap' ? t('history.wrapFallback') : t('history.unwrapFallback');
}

function sameTokenAddress(a: string | undefined, b: string | undefined): boolean {
  return Boolean(a && b && a.toLowerCase() === b.toLowerCase());
}

interface SwapAsyncContext {
  quoteKey: string;
  tokenInAddress: string;
  tokenOutAddress: string;
  account: string;
}

function buildSwapAsyncContext(input: {
  quoteKey: string;
  tokenIn?: Token;
  tokenOut?: Token;
  account?: string;
}): SwapAsyncContext {
  return {
    quoteKey: input.quoteKey,
    tokenInAddress: input.tokenIn?.address.toLowerCase() ?? '',
    tokenOutAddress: input.tokenOut?.address.toLowerCase() ?? '',
    account: input.account?.toLowerCase() ?? '',
  };
}

function sameSwapAsyncContext(left: SwapAsyncContext, right: SwapAsyncContext): boolean {
  return (
    left.quoteKey === right.quoteKey &&
    left.tokenInAddress === right.tokenInAddress &&
    left.tokenOutAddress === right.tokenOutAddress &&
    left.account === right.account
  );
}

function sameSwapTokenAccountContext(left: SwapAsyncContext, right: SwapAsyncContext): boolean {
  return (
    left.tokenInAddress === right.tokenInAddress &&
    left.tokenOutAddress === right.tokenOutAddress &&
    left.account === right.account
  );
}

function buildKnownHandlerPoolKinds(
  tokens: Array<Token | undefined>,
  result: QuoteResult | undefined,
  prewarmedPoolKinds?: Record<string, HandlerPoolKind>,
  fillMissingRouteFi = false,
): Record<string, HandlerPoolKind> | undefined {
  const output: Record<string, HandlerPoolKind> = {};
  for (const [address, kind] of Object.entries(prewarmedPoolKinds ?? {})) {
    output[address.toLowerCase()] = kind;
  }
  if (result || fillMissingRouteFi) {
    for (const token of tokens) {
      if (!token) continue;
      const address = token.address.toLowerCase();
      output[address] = output[address] ?? 'routefi';
    }
  }
  if (result?.internalDetails?.availableTokenAddress) {
    // source 已确认后才把主内盘 token 标记为内盘；source 未确认时仍交给 Handler 检测，避免误判。
    output[result.internalDetails.availableTokenAddress.toLowerCase()] = result.internalDetails.kind;
  }
  return Object.keys(output).length ? output : undefined;
}

export function isPricePoolKindsReadyForSwap(input: {
  selectionPoolTypeKey: string;
  selectionPoolKindReadyKey: string;
  hasDisplayQuoteResult: boolean;
}): boolean {
  return !input.selectionPoolTypeKey || input.selectionPoolKindReadyKey === input.selectionPoolTypeKey || input.hasDisplayQuoteResult;
}

function refreshTokenFromList(token: Token | undefined, tokens: Token[]): Token | undefined {
  if (!token) return undefined;
  return tokens.find((item) => sameTokenAddress(item.address, token.address)) ?? token;
}

function uniqueNonCommonHandlerTokens(tokens: Array<Token | undefined>): Token[] {
  const output: Token[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    if (!token || isCommonToken(token) || token.address.toLowerCase() === ZERO_ADDRESS) continue;
    const address = token.address.toLowerCase();
    if (seen.has(address)) continue;
    seen.add(address);
    output.push(token);
  }
  return output;
}

function uniqueHandlerTaxTokens(tokens: Array<Token | undefined>): Token[] {
  const output: Token[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    if (!token || isCommonToken(token) || isHandlerTaxExcludedToken(token)) continue;
    const address = token.address.toLowerCase();
    if (seen.has(address)) continue;
    seen.add(address);
    output.push(token);
  }
  return output;
}

function missingMetadataAddresses(tokens: Array<Token | undefined>): `0x${string}`[] {
  const output: `0x${string}`[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    if (!token || token.address.toLowerCase() === ZERO_ADDRESS || token.name?.trim()) continue;
    const address = token.address.toLowerCase() as `0x${string}`;
    if (seen.has(address)) continue;
    seen.add(address);
    output.push(address);
  }
  return output;
}

async function resolveRaisedToken(
  chainId: number,
  kind: InternalPoolKind,
  address: string,
  tokens: Token[],
): Promise<Token | undefined> {
  const existing = tokens.find((token) => sameTokenAddress(token.address, address));
  if (existing) return existing;
  const raised = findInternalRaisedToken(kind, address);
  if (!raised) {
    if (kind !== 'openfour' || sameTokenAddress(address, ZERO_ADDRESS)) return undefined;
    try {
      const { resolveTokenMetadata } = await import('../../domains/tokens/token-metadata');
      return await resolveTokenMetadata(chainId, address, { knownTokens: tokens });
    } catch {
      return undefined;
    }
  }
  const chain = getChain(chainId);
  return {
    chainId,
    address: raised.address,
    symbol: raised.symbol,
    name: sameTokenAddress(raised.address, ZERO_ADDRESS) ? chain.nativeCurrency.name : raised.symbol,
    decimals: raised.decimals,
  };
}

function resolveDefaultOppositeToken(chainId: number, side: EditedSide, selectedToken: Token, tokens: Token[]): Token | undefined {
  const defaults = resolveDefaultTokenPair(chainId, tokens.length ? tokens : fallbackTokens(chainId));
  const preferred = side === 'pay' ? defaults.tokenOut : defaults.tokenIn;
  const fallback = side === 'pay' ? defaults.tokenIn : defaults.tokenOut;
  if (preferred && !sameTokenAddress(preferred.address, selectedToken.address)) return preferred;
  if (fallback && !sameTokenAddress(fallback.address, selectedToken.address)) return fallback;
  return undefined;
}

function isNativeWrappedEquivalent(chainId: number, left: string | undefined, right: string | undefined): boolean {
  const wrapped = getWrappedNative(chainId);
  if (!wrapped || !left || !right) return false;
  return (
    (sameTokenAddress(left, ZERO_ADDRESS) && sameTokenAddress(right, wrapped.address)) ||
    (sameTokenAddress(left, wrapped.address) && sameTokenAddress(right, ZERO_ADDRESS))
  );
}

function resolveDisplayedInternalRaisedAddress(chainId: number, actualRaised: string | undefined, selectedRaised?: Token): Address | undefined {
  if (!actualRaised) return undefined;
  const wrapped = getWrappedNative(chainId);
  if (wrapped && selectedRaised && sameTokenAddress(selectedRaised.address, ZERO_ADDRESS) && sameTokenAddress(actualRaised, wrapped.address)) {
    return ZERO_ADDRESS as Address;
  }
  return actualRaised.toLowerCase() as Address;
}

function internalRaisedMatches(chainId: number, actualRaised: string | undefined, selectedRaised?: Token): boolean {
  if (!actualRaised || !selectedRaised) return false;
  return sameTokenAddress(actualRaised, selectedRaised.address) || isNativeWrappedEquivalent(chainId, actualRaised, selectedRaised.address);
}

interface SwapPageProps {
  chainId: number;
  wallet?: WalletState;
  onWalletChange: (wallet: WalletState) => void;
  connectWallet: () => Promise<WalletState>;
  themeMode?: ThemeMode;
  onThemeChange?: (mode: ThemeMode) => void;
  onTradeRecorded?: (record: TradeRecord) => void;
  onOpenHistory?: () => void;
}

interface SwapPairBalanceResult {
  payBalance?: string;
  receiveBalance?: string;
}

interface PostTxRefreshSnapshot {
  wallet: WalletState;
  tokenIn?: Token;
  tokenOut?: Token;
  poolKinds?: Record<string, HandlerPoolKind>;
}

interface InternalModeInitState {
  key: string;
  match: InternalPoolMatch;
  flapQuoteTokenAddress?: Address;
  openFourRuntime?: OpenFourRuntime;
}

function isInternalSwapMode(mode: SwapMode): mode is InternalPoolKind {
  return mode === 'fourmeme' || mode === 'flap' || mode === 'openfour';
}

function buildInternalModeInitKey(input: {
  chainId: number;
  mode: SwapMode;
  match?: InternalPoolMatch;
  tokenIn?: Token;
  tokenOut?: Token;
  owner?: Address;
}): string {
  if (!isInternalSwapMode(input.mode) || !input.match || !input.tokenIn || !input.tokenOut) return '';
  return [
    input.chainId,
    input.mode,
    input.match.mainTokenAddress.toLowerCase(),
    input.match.raisedTokenAddress.toLowerCase(),
    input.match.isSell ? 'sell' : 'buy',
    input.tokenIn.address.toLowerCase(),
    input.tokenOut.address.toLowerCase(),
    input.owner?.toLowerCase() ?? '',
  ].join(':');
}

function internalModeSpender(chainId: number, mode: InternalPoolKind): Address | undefined {
  if (mode === 'fourmeme') return getFourMemeContracts(chainId)?.contract;
  if (mode === 'flap') return getFlapContracts(chainId)?.contract;
  return getOpenFourContracts(chainId)?.contract;
}

function writeInternalInitAllowance(input: {
  chainId: number;
  mode: InternalPoolKind;
  token?: Token;
  owner?: Address;
  resultItems: Record<string, { success: boolean }>;
  values: Record<string, unknown>;
}): void {
  if (!input.token || !input.owner || sameTokenAddress(input.token.address, ZERO_ADDRESS)) return;
  const spender = internalModeSpender(input.chainId, input.mode);
  if (!spender) return;
  const id = `allowance.${input.token.address.toLowerCase()}.${spender.toLowerCase()}`;
  const item = input.resultItems[id];
  if (!item) return;
  const allowance = typeof input.values[id] === 'bigint' ? input.values[id] as bigint : 0n;
  setCachedAllowance({
    chainId: input.chainId,
    token: input.token.address,
    owner: input.owner,
    spender,
    allowance,
    status: item.success ? 'ready' : 'failed',
  });
}

async function readSwapPairBalances(input: {
  wallet: WalletState;
  tokenIn?: Token;
  tokenOut?: Token;
}): Promise<SwapPairBalanceResult> {
  const { readTokenBalance, readTokenBalancesInfoMulticall, readTokenBalancesInfoQueuedMulticall } = await import('../../domains/wallet/balances');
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

export function SwapPage(props: SwapPageProps) {
  const { chainId, wallet } = props;
  const [tokens, setTokens] = useState<Token[]>(() => initialTokenList(chainId));
  const [tokenIn, setTokenIn] = useState<Token | undefined>(tokens[0]);
  const [tokenOut, setTokenOut] = useState<Token | undefined>(tokens[1]);
  const [payAmount, setPayAmount] = useState('');
  const [receiveAmount, setReceiveAmount] = useState('');
  const [editedSide, setEditedSide] = useState<EditedSide>('pay');
  const [slippageBps, setSlippageBps] = useState(() => getStoredSlippageBps());
  const [status, setStatus] = useState<SwapStatus>('idle');
  const [preview, setPreview] = useState<PreviewQuote>();
  const [quoteResult, setQuoteResult] = useState<QuoteResult>();
  const [seedQuoteResult, setSeedQuoteResult] = useState<QuoteResult>();
  const [lastInternalQuoteResult, setLastInternalQuoteResult] = useState<QuoteResult>();
  const [previewKey, setPreviewKey] = useState('');
  const [executablePreviewKey, setExecutablePreviewKey] = useState('');
  const [currentQuoteKey, setCurrentQuoteKey] = useState('');
  const [quoteRate, setQuoteRate] = useState<QuoteRate>();
  const [estimatedQuoteActive, setEstimatedQuoteActive] = useState(false);
  const [quotePollingActive, setQuotePollingActive] = useState(false);
  const [finalQuote, setFinalQuote] = useState<FinalQuote>();
  const [selectionPoolKinds, setSelectionPoolKinds] = useState<Record<string, HandlerPoolKind>>({});
  const [selectionPoolKindReadyKey, setSelectionPoolKindReadyKey] = useState('');
  const [selectionTaxExpectedOutByToken, setSelectionTaxExpectedOutByToken] = useState<Record<string, bigint>>({});
  const [selectionTaxExpectedOutReadyKey, setSelectionTaxExpectedOutReadyKey] = useState('');
  const [activeSwapMode, setActiveSwapMode] = useState<SwapMode>('routefi');
  const [activeInternalMatch, setActiveInternalMatch] = useState<InternalPoolMatch>();
  const [internalModeInitState, setInternalModeInitState] = useState<InternalModeInitState>();
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [priceRefreshKey, setPriceRefreshKey] = useState(0);
  const [handlerTaxDetails, setHandlerTaxDetails] = useState<HandlerTaxResult | null>(null);
  const [handlerTaxLoading, setHandlerTaxLoading] = useState(false);
  const [tokenInRisk, setTokenInRisk] = useState<TokenRiskSummary>();
  const [tokenOutRisk, setTokenOutRisk] = useState<TokenRiskSummary>();
  const [tokenInRiskLoading, setTokenInRiskLoading] = useState(false);
  const [tokenOutRiskLoading, setTokenOutRiskLoading] = useState(false);
  const [error, setError] = useState('');
  const [quoteBlockingMessage, setQuoteBlockingMessage] = useState('');
  const [payBalance, setPayBalance] = useState<string>();
  const [receiveBalance, setReceiveBalance] = useState<string>();
  const [balanceRefreshKey, setBalanceRefreshKey] = useState(0);
  const [selectorSide, setSelectorSide] = useState<EditedSide | null>(null);
  const [lastManualSelectionSide, setLastManualSelectionSide] = useState<EditedSide>();
  const tokenSelectionTouchedRef = useRef(false);
  const postTxRefreshPendingRef = useRef(false);
  const postTxRefreshHandleRef = useRef<RefreshTaskHandle | null>(null);
  const postTxRefreshDebounceTimerRef = useRef<number | undefined>(undefined);
  const postTxRefreshSnapshotRef = useRef<PostTxRefreshSnapshot | null>(null);
  const swapRefreshHandleRef = useRef<RefreshTaskHandle | null>(null);
  const pendingSwapRefreshRunKeyRef = useRef('');
  const balanceDirtyKeyRef = useRef('');
  const readinessPrecheckKeyRef = useRef('');
  const handlerTaxRunKeyRef = useRef('');
  const latestSwapStatusRef = useRef<SwapStatus>('idle');
  const latestSwapAsyncContextRef = useRef<SwapAsyncContext>(
    buildSwapAsyncContext({ quoteKey: '', tokenIn: undefined, tokenOut: undefined, account: undefined }),
  );
  const [internalModeKind, setInternalModeKind] = useState<InternalPoolKind>();
  const [manageOpen, setManageOpen] = useState(false);
  const [manageReturnSide, setManageReturnSide] = useState<EditedSide | null>(null);
  const [tokenSelectionReady, setTokenSelectionReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const [riskDialogSide, setRiskDialogSide] = useState<'in' | 'out'>();
  const [routeDetailsOpen, setRouteDetailsOpen] = useState(false);
  const TokenSelector = useLazyComponent(selectorSide !== null, loadTokenSelector);
  const ManageTokensDialog = useLazyComponent(manageOpen, loadManageTokensDialog);
  const SwapSettingsDialog = useLazyComponent(settingsOpen, loadSwapSettingsDialog);
  const SwapChartDialog = useLazyComponent(chartOpen, loadSwapChartDialog);
  const TokenRiskDialog = useLazyComponent(Boolean(riskDialogSide), loadTokenRiskDialog);
  const RouteFiAdvancedRouteDialog = useLazyComponent(routeDetailsOpen, loadRouteFiAdvancedRouteDialog);
  const gasSettings = useGasSpeedSettings({ chainId, wallet });
  const batchSettings = useBatchSettings({ wallet });
  const fastSwapSettings = useFastSwapSettings();
  const routeFiExecutionMode: RouteFiExecutionMode = fastSwapSettings.fastSwapEnabled ? 'fast-swap' : 'fixed-route';
  latestSwapAsyncContextRef.current = buildSwapAsyncContext({
    quoteKey: currentQuoteKey,
    tokenIn,
    tokenOut,
    account: wallet?.account,
  });
  latestSwapStatusRef.current = status;

  const customTokens = useMemo(() => getCustomTokens(chainId), [chainId, tokens.length]);
  const activeAmount = editedSide === 'pay' ? payAmount : receiveAmount;
  const activeAmountRef = useRef(activeAmount);
  activeAmountRef.current = activeAmount;
  const pendingQuoteEstimateAmount = editedSide === 'pay' ? receiveAmount : payAmount;
  const pendingQuoteEstimateToken = editedSide === 'pay' ? tokenOut : tokenIn;
  const hasPendingQuoteEstimate =
    status === 'previewLoading' && hasPositiveDisplayAmount(pendingQuoteEstimateAmount, pendingQuoteEstimateToken);
  const isPreviewFresh = Boolean(
    preview &&
      previewKey &&
      previewKey === currentQuoteKey &&
      executablePreviewKey === currentQuoteKey &&
      status !== 'previewLoading',
  );
  const hasActiveAmount = Boolean(activeAmount && Number(activeAmount) > 0);
  const quoteDisplay = deriveQuoteDisplayState({
    hasActiveAmount,
    hasPreview: Boolean(preview),
    hasEstimate: estimatedQuoteActive,
    isPreviewExecutable: isPreviewFresh,
    isLoading: status === 'previewLoading',
    hasError: Boolean(error || quoteBlockingMessage),
  });
  const valuation: ValuationResult | undefined = useMemo(() => {
    if (!tokenIn || !tokenOut) return undefined;
    return calculateUsdValuation({
      tokenIn,
      tokenOut,
      amountInUnits: safeDecimalToUnits(payAmount, tokenIn.decimals),
      amountOutUnits:
        safeDecimalToUnits(receiveAmount, tokenOut.decimals) ??
        preview?.expectedAmountOut ??
        preview?.requestedAmountOut,
      prices,
    });
  }, [tokenIn, tokenOut, payAmount, receiveAmount, preview, prices]);
  const pollingQuoteContext = useMemo(() => {
    if (!tokenIn || !tokenOut || !hasActiveAmount) return undefined;
    const quoteSide = quoteSideFromEditedSide(editedSide);
    return {
      chainId,
      inputToken: tokenIn,
      outputToken: tokenOut,
      payAmount,
      receiveAmount,
      quoteSide: toSourceQuoteSide(quoteSide),
      slippageBps,
      feeMode: 'FROM_INPUT' as const,
      feeConfigVersion: getChain(chainId).feeConfigVersion,
      account: wallet?.account,
    };
  }, [chainId, editedSide, hasActiveAmount, payAmount, receiveAmount, slippageBps, tokenIn, tokenOut, wallet?.account]);
  const quotePollingSubmitting =
    status === 'finalLoading' ||
    status === 'approveReady' ||
    status === 'approving' ||
    status === 'readyToSwap' ||
    status === 'batchSubmitting' ||
    status === 'swapSubmitting';
  const readinessPrecheckKey = useMemo(() => {
    if (!wallet || !tokenIn || !tokenOut || !quoteResult || quoteResult.sourceId === 'native-wrap') return '';
    if (!isPreviewFresh || batchSettings.gasSavingEnabled || status !== 'previewReady') return '';
    if (quoteResult.requestKey !== currentQuoteKey) return '';
    const approvalAmount =
      quoteResult.inputAmount ??
      quoteResult.preview?.requiredAmountIn ??
      quoteResult.preview?.maxAmountIn ??
      '';
    return [
      chainId,
      currentQuoteKey,
      tokenIn.address.toLowerCase(),
      tokenOut.address.toLowerCase(),
      quoteResult.sourceId,
      wallet.account.toLowerCase(),
      routeFiExecutionMode,
      approvalAmount,
    ].join(':');
  }, [
    batchSettings.gasSavingEnabled,
    chainId,
    currentQuoteKey,
    isPreviewFresh,
    quoteResult,
    routeFiExecutionMode,
    status,
    tokenIn,
    tokenOut,
    wallet,
  ]);
  const balanceDirtyKey = useMemo(() => {
    if (!wallet || (!tokenIn && !tokenOut)) return '';
    return [
      chainId,
      wallet.account.toLowerCase(),
      tokenIn?.address.toLowerCase() ?? '',
      tokenOut?.address.toLowerCase() ?? '',
      balanceRefreshKey,
    ].join(':');
  }, [balanceRefreshKey, chainId, tokenIn, tokenOut, wallet]);
  const internalModeInitKey = useMemo(
    () => buildInternalModeInitKey({
      chainId,
      mode: activeSwapMode,
      match: activeInternalMatch,
      tokenIn,
      tokenOut,
      owner: wallet?.account,
    }),
    [activeInternalMatch, activeSwapMode, chainId, tokenIn, tokenOut, wallet?.account],
  );
  const pricePollIntervalMs = hasActiveAmount ? PRICE_ACTIVE_POLL_INTERVAL_MS : PRICE_IDLE_POLL_INTERVAL_MS;
  // Flap 当前只支持 swapExactInput，不开放 exactOut；命中 Flap 时直接锁定下方接收输入框。
  const receiveInputReadonly = internalModeKind === 'flap' || quoteResult?.sourceId === 'flap';
  const displayQuoteResult = selectDisplayQuoteResult({
    hasActiveAmount,
    quoteResult,
    seedQuoteResult,
    lastInternalQuoteResult,
  });
  const displayPreview = hasActiveAmount ? preview : undefined;
  const showSwapDetails = hasActiveAmount || Boolean(seedQuoteResult?.internalDetails);
  const routeDetailsRoute = getRouteFiRouteFromQuoteResult(displayQuoteResult);
  const nativeWrapPair =
    displayQuoteResult?.sourceId === 'native-wrap' && tokenIn && tokenOut
      ? getNativeWrapPair(chainId, tokenIn, tokenOut)
      : undefined;
  const submitText = nativeWrapSubmitText(nativeWrapPair, tokenIn);
  const selectionPoolTypeTokens = useMemo(
    () => uniqueNonCommonHandlerTokens([tokenIn, tokenOut]),
    [tokenIn, tokenOut],
  );
  const selectionPoolTypeKey = useMemo(
    () =>
      selectionPoolTypeTokens.length
        ? `${chainId}:${selectionPoolTypeTokens.map((token) => token.address.toLowerCase()).sort().join(',')}`
        : '',
    [chainId, selectionPoolTypeTokens],
  );
  const selectionTaxTokens = useMemo(
    () => uniqueHandlerTaxTokens([tokenIn, tokenOut]),
    [tokenIn, tokenOut],
  );
  const selectionTaxExpectedOutKey = useMemo(
    () =>
      selectionTaxTokens.length
        ? `${chainId}:${selectionTaxTokens.map((token) => token.address.toLowerCase()).sort().join(',')}`
        : '',
    [chainId, selectionTaxTokens],
  );
  const pricePoolKindsReady = isPricePoolKindsReadyForSwap({
    selectionPoolTypeKey,
    selectionPoolKindReadyKey,
    hasDisplayQuoteResult: Boolean(displayQuoteResult),
  });
  const knownPricePoolKinds = useMemo(
    () => buildKnownHandlerPoolKinds([tokenIn, tokenOut], displayQuoteResult, selectionPoolKinds, pricePoolKindsReady),
    [displayQuoteResult, pricePoolKindsReady, selectionPoolKinds, tokenIn, tokenOut],
  );
  const activePriceTokens = useMemo(
    () => [tokenIn, tokenOut].filter((token): token is Token => Boolean(token)),
    [tokenIn, tokenOut],
  );
  const tokenPriceKey = useMemo(
    () => pricePoolKindsReady && activePriceTokens.length
      ? buildTokenPricePollingCacheKey(chainId, activePriceTokens, knownPricePoolKinds)
      : '',
    [activePriceTokens, chainId, knownPricePoolKinds, pricePoolKindsReady],
  );

  useEffect(() => {
    if (tokenPriceKey) setPrices(getCachedPrices(tokenPriceKey) ?? {});
    else setPrices({});
  }, [tokenPriceKey]);

  useEffect(() => {
    const hasPendingBalanceDirty = () => Boolean(balanceDirtyKey && balanceDirtyKeyRef.current !== balanceDirtyKey);
    const hasPendingReadinessPrecheck = () => Boolean(readinessPrecheckKey && readinessPrecheckKeyRef.current !== readinessPrecheckKey);
    const hasAmountRefreshWork = hasActiveAmount && (
      Boolean(tokenPriceKey) ||
      Boolean(pollingQuoteContext && currentQuoteKey)
    );
    const hasSwapRefreshWork = () => hasAmountRefreshWork || hasPendingBalanceDirty() || hasPendingReadinessPrecheck();

    // 当前价只跟随 swap-refresh 批次刷新，避免输入金额时额外产生独立 Handler 价格请求。
    // 授权预检和余额都是 swap-refresh 的 dirty 子任务，只标记状态，不在 effect 内额外抢跑链上请求。
    if (!readinessPrecheckKey) readinessPrecheckKeyRef.current = '';
    if (!balanceDirtyKey) {
      balanceDirtyKeyRef.current = '';
      setPayBalance(undefined);
      setReceiveBalance(undefined);
    } else if (balanceDirtyKeyRef.current !== balanceDirtyKey) {
      // 余额是 swap-refresh 的 dirty 子任务；选币/钱包变化或显式刷新 key 变化时只读一次。
      setPayBalance(undefined);
      setReceiveBalance(undefined);
    }

    if (!hasSwapRefreshWork()) return undefined;

    let stopped = false;
    let quoteController: AbortController | undefined;
    const intervalMs = hasActiveAmount ? PRICE_ACTIVE_POLL_INTERVAL_MS : PRICE_IDLE_POLL_INTERVAL_MS;
    const quoteCanRefresh = () => {
      const initialQuoteReady = hasActiveAmount && Boolean(currentQuoteKey) && status === 'previewLoading';
      const quoteInputReady = isPreviewFresh || initialQuoteReady;
      return canPollQuote({
        enabled: quoteInputReady,
        pageVisible: true,
        hasActiveAmount,
        inputIdle: quoteInputReady,
        submitting: quotePollingSubmitting,
        estimatedQuoteActive: initialQuoteReady ? false : estimatedQuoteActive,
      });
    };

    const refreshPrices = async () => {
      if (!hasActiveAmount || !activePriceTokens.length || !tokenPriceKey) return;
      try {
        setPriceRefreshKey((key) => key + 1);
        const nextPrices = await handlerPriceClient.getTokenPrices(chainId, activePriceTokens, knownPricePoolKinds);
        if (stopped) return;
        setCachedPrices(tokenPriceKey, nextPrices);
        setPrices(nextPrices);
      } catch {
        // USD 价格只用于展示，刷新失败保持旧值，避免扰动交易主流程。
      }
    };

    const applyQuoteRefreshResult = (result: QuoteResult, requestKey: string) => {
      if (stopped || result.requestKey !== requestKey || !result.preview) return;
      clearQuoteBlockingMessage();
      setCachedPreview(requestKey, result.preview);
      setPreview(result.preview);
      setQuoteResult(result);
      setLastInternalQuoteResult(result.internalDetails ? result : undefined);
      setInternalModeKind(result.internalDetails?.kind);
      setPreviewKey(requestKey);
      setExecutablePreviewKey(requestKey);
      if (latestSwapStatusRef.current !== 'approveReady') {
        setStatus(resolveQuoteReadyStatus(result));
      }
      setEstimatedQuoteActive(false);
      if (result.previewRequest) {
        const nextRate = buildQuoteRate(result.previewRequest, result.preview, 'confirmed');
        if (nextRate) setQuoteRate(nextRate);
      }
      const previewQuoteSide = result.previewRequest?.quoteSide ?? result.preview.quoteSide;
      if (previewQuoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(result.preview, tokenOut));
      else setPayAmount(previewInput(result.preview, tokenIn));
    };

    const refreshRouteFiAggregate = async () => {
      if (!pollingQuoteContext || !currentQuoteKey || !quoteCanRefresh()) return;
      const requestKey = currentQuoteKey;
      setQuotePollingActive(true);
      try {
        const plan = buildRouteFiAmountRefreshPlan({
          chainId,
          tokenIn: pollingQuoteContext.inputToken,
          tokenOut: pollingQuoteContext.outputToken,
          payAmount: pollingQuoteContext.payAmount,
          receiveAmount: pollingQuoteContext.receiveAmount,
          quoteSide: pollingQuoteContext.quoteSide,
          slippageBps: pollingQuoteContext.slippageBps,
          feeConfigVersion: pollingQuoteContext.feeConfigVersion,
          account: pollingQuoteContext.account,
          poolKinds: buildKnownHandlerPoolKinds(
            [pollingQuoteContext.inputToken, pollingQuoteContext.outputToken],
            displayQuoteResult,
            selectionPoolKinds,
            true,
          ) ?? {},
        });
        const aggregate = await executeAggregateReadPlan({
          chainId,
          source: 'routefi:amount-refresh',
          plan,
        });
        const nextPrices = aggregate.values['handler.price'] as Record<string, number> | undefined;
        if (nextPrices && tokenPriceKey) {
          setPriceRefreshKey((key) => key + 1);
          setCachedPrices(tokenPriceKey, nextPrices);
          setPrices(nextPrices);
        }
        const rawQuote = aggregate.values['routefi.quote'] as RouteFiOnchainQuoteResult | undefined;
        if (!rawQuote) return;
        const result = buildRouteFiQuoteResultFromRaw({
          context: pollingQuoteContext,
          requestKey,
          quote: rawQuote,
        });
        applyQuoteRefreshResult(result, requestKey);
      } catch (quoteError) {
        if (latestSwapStatusRef.current === 'previewLoading' || previewKey !== requestKey) {
          const message = friendlyError(quoteError);
          setStatus('quoteUnavailable');
          setQuoteBlockingMessage(message);
          setError('');
          setPreview(undefined);
          setQuoteResult(undefined);
          setLastInternalQuoteResult(undefined);
          setInternalModeKind(undefined);
          setPreviewKey('');
          setExecutablePreviewKey('');
          setCurrentQuoteKey('');
          setFinalQuote(undefined);
          setQuoteRate(undefined);
          setEstimatedQuoteActive(false);
          if (pollingQuoteContext.quoteSide === 'exactIn') setReceiveAmount('');
          else setPayAmount('');
        }
      } finally {
        setQuotePollingActive(false);
      }
    };

    const refreshInternalAggregate = async () => {
      if (!pollingQuoteContext || !currentQuoteKey || !quoteCanRefresh()) return;
      if (!internalModeInitState || internalModeInitState.key !== internalModeInitKey) return;
      const mode = internalModeInitState.match.kind;
      if (activeSwapMode !== mode) return;
      if (mode === 'flap' && pollingQuoteContext.quoteSide === 'exactOut') return;
      const requestKey = currentQuoteKey;
      setQuotePollingActive(true);
      try {
        const inputAmount = pollingQuoteContext.payAmount
          ? BigInt(decimalToUnits(pollingQuoteContext.payAmount, pollingQuoteContext.inputToken.decimals))
          : 0n;
        const outputAmount = pollingQuoteContext.receiveAmount
          ? BigInt(decimalToUnits(pollingQuoteContext.receiveAmount, pollingQuoteContext.outputToken.decimals))
          : 0n;
        const plan = mode === 'fourmeme'
          ? buildFourMemeAmountRefreshPlan({
              chainId,
              match: internalModeInitState.match,
              quoteSide: pollingQuoteContext.quoteSide,
              inputAmount,
              outputAmount,
            })
          : mode === 'flap'
            ? buildFlapAmountRefreshPlan({
                chainId,
                match: internalModeInitState.match,
                inputAmount,
                cachedQuoteTokenAddress: internalModeInitState.flapQuoteTokenAddress ?? internalModeInitState.match.raisedTokenAddress,
              })
            : buildOpenFourAmountRefreshPlan({
                chainId,
                match: internalModeInitState.match,
                quoteSide: pollingQuoteContext.quoteSide,
                trader: pollingQuoteContext.account,
                inputAmount,
                outputAmount,
              });
        const aggregate = await executeAggregateReadPlan({
          chainId,
          source: `${mode}:amount-refresh`,
          plan,
        });
        const result = mode === 'fourmeme'
          ? buildFourMemeQuoteResultFromAggregate({
              context: pollingQuoteContext,
              requestKey,
              match: internalModeInitState.match,
              values: aggregate.values,
            })
          : mode === 'flap'
            ? buildFlapQuoteResultFromAggregate({
                context: pollingQuoteContext,
                requestKey,
                match: internalModeInitState.match,
                values: aggregate.values,
              })
            : buildOpenFourQuoteResultFromAggregate({
                context: pollingQuoteContext,
                requestKey,
                match: internalModeInitState.match,
                runtime: internalModeInitState.openFourRuntime as OpenFourRuntime,
                values: aggregate.values,
              });
        applyQuoteRefreshResult(result, requestKey);
      } catch (quoteError) {
        if (latestSwapStatusRef.current === 'previewLoading' || previewKey !== requestKey) {
          const message = friendlyError(quoteError);
          setStatus('quoteUnavailable');
          setQuoteBlockingMessage(message);
          setError('');
          setPreview(undefined);
          setQuoteResult(undefined);
          setLastInternalQuoteResult(undefined);
          setInternalModeKind(undefined);
          setPreviewKey('');
          setExecutablePreviewKey('');
          setCurrentQuoteKey('');
          setFinalQuote(undefined);
          setQuoteRate(undefined);
          setEstimatedQuoteActive(false);
          if (pollingQuoteContext.quoteSide === 'exactIn') setReceiveAmount('');
          else setPayAmount('');
        }
      } finally {
        setQuotePollingActive(false);
      }
    };

    const refreshQuote = async () => {
      if (!pollingQuoteContext || !currentQuoteKey || !quoteCanRefresh() || quoteController) return;
      quoteController = new AbortController();
      const requestKey = currentQuoteKey;
      setQuotePollingActive(true);
      try {
        const result = await requestQuoteFromRegistry(quoteRegistry, pollingQuoteContext, {
          requestKey,
          signal: quoteController.signal,
        });
        applyQuoteRefreshResult(result, requestKey);
      } catch (quoteError) {
        if (isAbortError(quoteError)) return;
        if (latestSwapStatusRef.current === 'previewLoading' || previewKey !== requestKey) {
          const message = friendlyError(quoteError);
          setStatus('quoteUnavailable');
          setQuoteBlockingMessage(message);
          setError('');
          setPreview(undefined);
          setQuoteResult(undefined);
          setLastInternalQuoteResult(undefined);
          setInternalModeKind(undefined);
          setPreviewKey('');
          setExecutablePreviewKey('');
          setCurrentQuoteKey('');
          setFinalQuote(undefined);
          setQuoteRate(undefined);
          setEstimatedQuoteActive(false);
          // 首笔询价失败时清空派生数量，避免旧估算被误认为当前可执行报价。
          if (pollingQuoteContext.quoteSide === 'exactIn') setReceiveAmount('');
          else setPayAmount('');
        }
      } finally {
        quoteController = undefined;
        setQuotePollingActive(false);
      }
    };

    const refreshReadinessPrecheck = async () => {
      if (!readinessPrecheckKey || readinessPrecheckKeyRef.current === readinessPrecheckKey) return;
      if (!wallet || !tokenIn || !tokenOut || !quoteResult) return;
      readinessPrecheckKeyRef.current = readinessPrecheckKey;
      const readinessContext = buildSwapAsyncContext({
        quoteKey: currentQuoteKey,
        tokenIn,
        tokenOut,
        account: wallet.account,
      });
      try {
        const nextFinalQuote = await buildFinalQuoteForSource({
          chainId,
          quote: quoteResult,
          inputToken: tokenIn,
          outputToken: tokenOut,
          account: wallet.account,
          routeFiExecutionMode,
        });
        if (stopped || readinessPrecheckKeyRef.current !== readinessPrecheckKey) return;
        if (!sameSwapAsyncContext(readinessContext, latestSwapAsyncContextRef.current)) {
          // 输入、代币或钱包已变化时释放本次 dirty key，避免旧预检占住新上下文的重试机会。
          if (readinessPrecheckKeyRef.current === readinessPrecheckKey) readinessPrecheckKeyRef.current = '';
          return;
        }
        if (latestSwapStatusRef.current !== 'previewReady') {
          // 内盘 source 首次确认时可能触发一次模式切换重报价；等 previewReady 恢复后再执行同一个预检 key。
          if (readinessPrecheckKeyRef.current === readinessPrecheckKey) readinessPrecheckKeyRef.current = '';
          return;
        }
        if (nextFinalQuote.needApprove) {
          setFinalQuote(nextFinalQuote);
          latestSwapStatusRef.current = 'approveReady';
          setStatus('approveReady');
        } else {
          // 不需要授权时不缓存 swap calldata；用户点击交易时再用最新 quote 构造 final quote。
          setFinalQuote(undefined);
        }
      } catch {
        // dirty 授权预检只做一次辅助状态刷新；失败时保留点击提交时的正式 final quote 构造。
      }
    };

    const refreshBalancesDirty = async () => {
      if (!balanceDirtyKey || balanceDirtyKeyRef.current === balanceDirtyKey) return;
      if (!wallet) return;
      balanceDirtyKeyRef.current = balanceDirtyKey;
      const balanceContext = buildSwapAsyncContext({
        quoteKey: currentQuoteKey,
        tokenIn,
        tokenOut,
        account: wallet.account,
      });
      try {
        const nextBalances = await readSwapPairBalances({ wallet, tokenIn, tokenOut });
        if (stopped || balanceDirtyKeyRef.current !== balanceDirtyKey) return;
        if (!sameSwapTokenAccountContext(balanceContext, latestSwapAsyncContextRef.current)) return;
        setPayBalance(nextBalances.payBalance);
        setReceiveBalance(nextBalances.receiveBalance);
      } catch {
        if (!stopped && balanceDirtyKeyRef.current === balanceDirtyKey) {
          setPayBalance(undefined);
          setReceiveBalance(undefined);
        }
      }
    };

    const runSwapRefresh = async () => {
      const startedAt = performance.now();
      if (__DEV_EVENT_LOG__) {
        logDevEvent('swap-refresh', 'tick:start', () => ({
          chainId,
          currentQuoteKey,
          tokenPriceKey,
          readinessPrecheckKey,
          balanceDirtyKey,
          hasActiveAmount,
        }));
      }
      try {
        const useRouteFiAggregate =
          USE_DIRECT_SWAP_AGGREGATE &&
          activeSwapMode === 'routefi' &&
          hasActiveAmount &&
          Boolean(pollingQuoteContext && currentQuoteKey);
        const useInternalAggregate =
          USE_DIRECT_SWAP_AGGREGATE &&
          isInternalSwapMode(activeSwapMode) &&
          Boolean(internalModeInitState && internalModeInitState.key === internalModeInitKey) &&
          hasActiveAmount &&
          Boolean(pollingQuoteContext && currentQuoteKey);
        const results = await Promise.allSettled([
          useRouteFiAggregate ? refreshRouteFiAggregate() : useInternalAggregate ? refreshInternalAggregate() : refreshQuote(),
          useRouteFiAggregate || useInternalAggregate ? Promise.resolve() : refreshPrices(),
          refreshBalancesDirty(),
          refreshReadinessPrecheck(),
        ]);
        if (__DEV_EVENT_LOG__) {
          logDevEvent('swap-refresh', 'tick:end', () => ({
            chainId,
            currentQuoteKey,
            tokenPriceKey,
            durationMs: Math.round(performance.now() - startedAt),
            results: results.map((result) => result.status),
          }));
        }
      } catch (error) {
        if (__DEV_EVENT_LOG__) {
          logDevEvent('swap-refresh', 'tick:error', () => ({
            chainId,
            currentQuoteKey,
            tokenPriceKey,
            durationMs: Math.round(performance.now() - startedAt),
            error: error instanceof Error ? error.message : String(error),
          }));
        }
        throw error;
      }
    };

    const handle = globalRefreshScheduler.register({
      id: `swap-refresh:${chainId}:${tokenPriceKey || 'no-price'}:${currentQuoteKey || 'no-quote'}`,
      intervalMs,
      run: runSwapRefresh,
      enabled: hasSwapRefreshWork,
      visibleOnly: true,
      runImmediately: false,
      skipIfInFlight: true,
      dependencyKey: () => `${tokenPriceKey}:${currentQuoteKey}:${hasActiveAmount}:${isPreviewFresh}:${readinessPrecheckKey}:${balanceDirtyKey}`,
    });
    swapRefreshHandleRef.current = handle;
    if (currentQuoteKey && pendingSwapRefreshRunKeyRef.current === currentQuoteKey) {
      pendingSwapRefreshRunKeyRef.current = '';
      // 输入 debounce 到期但任务尚未注册时，注册完成后立即补跑首个 swap-refresh。
      handle.runNow();
    }
    return () => {
      stopped = true;
      if (swapRefreshHandleRef.current === handle) swapRefreshHandleRef.current = null;
      handle.unregister();
      setQuotePollingActive(false);
      quoteController?.abort();
    };
  }, [
    activePriceTokens,
    activeSwapMode,
    balanceDirtyKey,
    chainId,
    currentQuoteKey,
    estimatedQuoteActive,
    hasActiveAmount,
    internalModeInitKey,
    internalModeInitState,
    isPreviewFresh,
    knownPricePoolKinds,
    pollingQuoteContext,
    previewKey,
    quotePollingSubmitting,
    quoteResult,
    readinessPrecheckKey,
    routeFiExecutionMode,
    status,
    tokenIn,
    tokenOut,
    tokenPriceKey,
    wallet?.account,
    displayQuoteResult,
    selectionPoolKinds,
  ]);

  useEffect(() => {
    const runPostTxRefresh = async () => {
      if (!postTxRefreshPendingRef.current) return;
      postTxRefreshPendingRef.current = false;
      const snapshot = postTxRefreshSnapshotRef.current;
      if (!snapshot) return;

      const sameSelection =
        sameTokenAddress(snapshot.tokenIn?.address, tokenIn?.address) &&
        sameTokenAddress(snapshot.tokenOut?.address, tokenOut?.address) &&
        snapshot.wallet.account.toLowerCase() === wallet?.account?.toLowerCase();

      if (!USE_DIRECT_SWAP_AGGREGATE) {
        const snapshotTokens = [snapshot.tokenIn, snapshot.tokenOut].filter((token): token is Token => Boolean(token));
        const snapshotPriceTokens = snapshotTokens.filter((token) => !isCommonToken(token));
        try {
          const nextBalances = await readSwapPairBalances({
            wallet: snapshot.wallet,
            tokenIn: snapshot.tokenIn,
            tokenOut: snapshot.tokenOut,
          });
          if (sameSelection) {
            setPayBalance(nextBalances.payBalance);
            setReceiveBalance(nextBalances.receiveBalance);
          }
        } catch {
          // 测试模式保留旧 mock 路径；失败时保持旧余额。
        }
        if (snapshotPriceTokens.length) {
          void handlerPriceClient
            .getTokenPrices(chainId, snapshotPriceTokens, snapshot.poolKinds)
            .then((nextPrices) => {
              const snapshotPriceKey = buildTokenPricePollingCacheKey(chainId, snapshotPriceTokens, snapshot.poolKinds);
              setCachedPrices(snapshotPriceKey, nextPrices);
              if (sameSelection) {
                setPriceRefreshKey((key) => key + 1);
                setPrices(nextPrices);
              }
            })
            .catch(() => undefined);
        }
        return;
      }

      try {
        const refreshed = await runPostTxAggregateRefresh({
          chainId,
          owner: snapshot.wallet.account,
          tokenIn: snapshot.tokenIn,
          tokenOut: snapshot.tokenOut,
          poolKinds: snapshot.poolKinds,
        });
        if (sameSelection) {
          setPayBalance(refreshed.payBalance);
          setReceiveBalance(refreshed.receiveBalance);
          const snapshotTokens = [snapshot.tokenIn, snapshot.tokenOut].filter((token): token is Token => Boolean(token));
          const snapshotPriceTokens = snapshotTokens.filter((token) => !isCommonToken(token));
          if (snapshotPriceTokens.length && Object.keys(refreshed.prices).length) {
            const snapshotPriceKey = buildTokenPricePollingCacheKey(chainId, snapshotPriceTokens, snapshot.poolKinds);
            setCachedPrices(snapshotPriceKey, refreshed.prices);
            setPriceRefreshKey((key) => key + 1);
            setPrices(refreshed.prices);
          }
        }
      } catch {
        // 交易后刷新失败时保持旧余额和价格；后续用户操作会重新触发 dirty 刷新。
      }
    };

    const handle = globalRefreshScheduler.register({
      id: `post-tx-refresh:${chainId}`,
      intervalMs: POST_TX_REFRESH_INTERVAL_MS,
      run: runPostTxRefresh,
      enabled: () => postTxRefreshPendingRef.current,
      visibleOnly: false,
      runImmediately: false,
      skipIfInFlight: true,
    });
    postTxRefreshHandleRef.current = handle;
    return () => {
      if (postTxRefreshHandleRef.current === handle) postTxRefreshHandleRef.current = null;
      if (postTxRefreshDebounceTimerRef.current !== undefined) {
        window.clearTimeout(postTxRefreshDebounceTimerRef.current);
        postTxRefreshDebounceTimerRef.current = undefined;
      }
      handle.unregister();
    };
  }, [chainId, tokenIn, tokenOut, wallet?.account]);

  useEffect(() => {
    if (!hasActiveAmount || !isPreviewFresh || !quoteResult || quoteResult.requestKey !== currentQuoteKey || !tokenIn || !tokenOut) {
      handlerTaxRunKeyRef.current = '';
      setHandlerTaxLoading(false);
      setHandlerTaxDetails(null);
      return undefined;
    }
    if (quoteResult.sourceId !== 'routefi') {
      handlerTaxRunKeyRef.current = '';
      setHandlerTaxLoading(false);
      setHandlerTaxDetails(null);
      return undefined;
    }

    const routeFiTargets = [tokenIn, tokenOut].filter(
      (token, index, tokens): token is Token =>
        Boolean(token) &&
        !isCommonToken(token) &&
        !isHandlerTaxExcludedToken(token) &&
        tokens.findIndex((item) => item?.address.toLowerCase() === token.address.toLowerCase()) === index,
    );
    const taxExpectedOutReady = selectionTaxExpectedOutReadyKey === selectionTaxExpectedOutKey;
    if (routeFiTargets.length && !taxExpectedOutReady) {
      handlerTaxRunKeyRef.current = '';
      setHandlerTaxLoading(false);
      return undefined;
    }

    const taxRunKey = [
      chainId,
      wallet?.account?.toLowerCase() ?? '',
      tokenIn.address.toLowerCase(),
      tokenOut.address.toLowerCase(),
      routeFiTargets.map((token) => token.address.toLowerCase()).sort().join(','),
      taxExpectedOutReady ? selectionTaxExpectedOutKey : 'common-only',
    ].join(':');
    if (handlerTaxRunKeyRef.current === taxRunKey) return undefined;

    let cancelled = false;
    handlerTaxRunKeyRef.current = taxRunKey;
    setHandlerTaxLoading(true);
    const loadBatchTax = () =>
      routeFiTargets.length
        ? simulateHandlerTokenTaxes({
            chainId,
            tokenIn,
            tokenOut,
            targetTokens: routeFiTargets,
            account: wallet?.account,
            buyExpectedOutByToken:
              selectionTaxExpectedOutReadyKey === selectionTaxExpectedOutKey ? selectionTaxExpectedOutByToken : undefined,
          })
        : Promise.resolve<Record<string, HandlerTaxResult>>({});

    const resolveTokenTax = (token: Token, batchTaxPromise: Promise<Record<string, HandlerTaxResult>>): Promise<HandlerTaxResult> => {
      const address = token.address.toLowerCase();
      if (isCommonToken(token)) return Promise.resolve(commonTokenTaxResult());
      if (isHandlerTaxExcludedToken(token)) return Promise.resolve(unavailableHandlerTaxResult());
      return batchTaxPromise.then((result) => result[address] ?? unavailableHandlerTaxResult());
    };

    // 测税是展示参考；等待正式 RouteFi quote 稳定后，对上下币各取一次税，再展示综合损耗。
    const timeout = window.setTimeout(() => {
      const batchTaxPromise = loadBatchTax();
      void Promise.all([resolveTokenTax(tokenIn, batchTaxPromise), resolveTokenTax(tokenOut, batchTaxPromise)])
        .then(([tokenInTax, tokenOutTax]) => {
          if (cancelled) return;
          setHandlerTaxDetails(combinePairTax({ tokenInTax, tokenOutTax }));
        })
        .catch(() => {
          if (cancelled) return;
          setHandlerTaxDetails({
            status: 'failed',
            buyTaxBps: null,
            sellTaxBps: null,
            transferTaxBps: null,
            failedStage: 0,
            statusBits: 0,
          });
        })
        .finally(() => {
          if (!cancelled) setHandlerTaxLoading(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [
    chainId,
    currentQuoteKey,
    hasActiveAmount,
    isPreviewFresh,
    quoteResult,
    selectionTaxExpectedOutByToken,
    selectionTaxExpectedOutKey,
    selectionTaxExpectedOutReadyKey,
    tokenIn,
    tokenOut,
    wallet?.account,
  ]);

  function updateSlippageBps(bps: number): void {
    const nextBps = clampSlippageBps(bps);
    clearQuoteBlockingMessage();
    setSlippageBps(nextBps);
    storeSlippageBps(nextBps);
  }

  function updateFastSwapEnabled(enabled: boolean): void {
    fastSwapSettings.onFastSwapChange(enabled);
    // 切换执行模式后旧 calldata 已不可信，必须重新构造 final quote。
    setFinalQuote(undefined);
    if (quoteResult?.sourceId === 'routefi' && (status === 'approveReady' || status === 'readyToSwap')) {
      setStatus('previewReady');
    }
  }

  function clearQuoteBlockingMessage(): void {
    setQuoteBlockingMessage('');
  }

  function currentGasOverrides() {
    return resolveGasSpeedOverrides({
      chainId,
      selectedGasSpeed: gasSettings.selectedGasSpeed,
      defaultGasPriceWei: gasSettings.defaultGasPriceWei,
    });
  }

  function refreshBalancesAfterSubmittedSwap(activeWallet: WalletState, swapHash?: `0x${string}`, notificationId?: string) {
    const triggerPostTxRefresh = () => {
      postTxRefreshPendingRef.current = true;
      postTxRefreshSnapshotRef.current = {
        wallet: activeWallet,
        tokenIn,
        tokenOut,
        poolKinds: buildKnownHandlerPoolKinds([tokenIn, tokenOut], quoteResult ?? displayQuoteResult, selectionPoolKinds),
      };
      if (!USE_DIRECT_SWAP_AGGREGATE) {
        const handle = postTxRefreshHandleRef.current;
        if (handle) handle.runNow();
        else setBalanceRefreshKey((key) => key + 1);
        return;
      }
      if (postTxRefreshDebounceTimerRef.current !== undefined) {
        window.clearTimeout(postTxRefreshDebounceTimerRef.current);
      }
      postTxRefreshDebounceTimerRef.current = window.setTimeout(() => {
        postTxRefreshDebounceTimerRef.current = undefined;
        const handle = postTxRefreshHandleRef.current;
        if (handle) handle.runNow();
        else setBalanceRefreshKey((key) => key + 1);
      }, POST_TX_REFRESH_INTERVAL_MS);
    };

    if (swapHash) {
      void import('../../domains/wallet/transactions')
        .then((module) => module.waitForSubmittedTxReceipt(activeWallet, swapHash))
        .then((receipt) => {
          if (notificationId) {
            if (receipt.status === 'reverted') notifyTxFailed(notificationId);
            else if (receipt.status === 'success') notifyTxSuccess(notificationId);
          }
          // hash 返回时可能还没出块，receipt 确认后再触发一次 source-aware 刷新才能拿到真实成交后的余额和价格。
          triggerPostTxRefresh();
        })
        .catch(() => {
          // receipt 监听失败不代表交易失败，避免把网络/RPC 问题误显示成链上失败。
        });
    }
    triggerPostTxRefresh();
  }

  function markSwapSubmittedSuccess(activeWallet: WalletState, swapHash?: `0x${string}`, notificationId?: string) {
    // 交易已提交后清掉本次输入和旧报价，避免用户误以为还能按旧结果再次提交。
    clearQuoteBlockingMessage();
    setPayAmount('');
    setReceiveAmount('');
    setEditedSide('pay');
    setPreview(undefined);
    setQuoteResult(undefined);
    setLastInternalQuoteResult(undefined);
    setPreviewKey('');
    setExecutablePreviewKey('');
    setCurrentQuoteKey('');
    setQuoteRate(undefined);
    setEstimatedQuoteActive(false);
    setFinalQuote(undefined);
    setStatus('idle');
    refreshBalancesAfterSubmittedSwap(activeWallet, swapHash, notificationId);
  }

  useEffect(() => {
    let ignore = false;
    tokenSelectionTouchedRef.current = false;
    const initialTokens = initialTokenList(chainId);
    const selected = resolveStoredTokenSelection(chainId, initialTokens);
    setTokens(initialTokens);
    setTokenIn(selected.tokenIn);
    setTokenOut(selected.tokenOut);
    setTokenSelectionReady(true);
    loadTokenList(chainId).then((merged) => {
      if (ignore) return;
      setTokens(merged);
      if (!tokenSelectionTouchedRef.current) {
        const nextSelected = resolveStoredTokenSelection(chainId, merged);
        setTokenIn(nextSelected.tokenIn);
        setTokenOut(nextSelected.tokenOut);
        return;
      }
      setTokenIn((current) => refreshTokenFromList(current, merged));
      setTokenOut((current) => refreshTokenFromList(current, merged));
    });
    return () => {
      ignore = true;
    };
  }, [chainId]);

  useEffect(() => {
    if (!tokenSelectionReady) return;
    if (!tokenIn || !tokenOut) return;
    if (tokenIn.chainId !== chainId || tokenOut.chainId !== chainId) return;
    storeTokenSelection(chainId, tokenIn, tokenOut);
  }, [chainId, tokenIn, tokenOut, tokenSelectionReady]);

  useEffect(() => {
    if (USE_DIRECT_SWAP_AGGREGATE) return;
    if (!tokenSelectionReady || !tokenIn || !tokenOut || chainId !== 56) return;
    const context = {
      chainId,
      inputToken: tokenIn,
      outputToken: tokenOut,
    };
    let ignore = false;

    const syncInternalRaisedToken = async () => {
      const { resolveInternalPairCorrection } = await import('../../domains/quotes/internal/internal-pool-resolver');
      const correction = await resolveInternalPairCorrection(
        context,
        lastManualSelectionSide === 'pay' ? 'input' : lastManualSelectionSide === 'receive' ? 'output' : undefined,
      );
      if (ignore) return;
      if (!correction) {
        setInternalModeKind(undefined);
        return;
      }

      const replaceReceive = correction.mainSide === 'input';
      const currentRaisedToken = replaceReceive ? tokenOut : tokenIn;
      setInternalModeKind(correction.kind);
      if ((correction.kind === 'flap' || correction.kind === 'openfour') && editedSide === 'receive' && correction.mainSide === 'input') {
        setEditedSide('pay');
        setReceiveAmount('');
      }
      if (sameTokenAddress(currentRaisedToken.address, correction.raisedTokenAddress)) return;

      const raisedToken = await resolveRaisedToken(chainId, correction.kind, correction.raisedTokenAddress, tokens);
      if (!raisedToken) return;

      // 内盘真实募集币种来自链上信息，自动替换另一边后必须丢弃旧报价和本地估算。
      resetQuoteAfterTokenChange();
      setTokens((current) =>
        current.some((token) => sameTokenAddress(token.address, raisedToken.address)) ? current : [...current, raisedToken],
      );
      if (replaceReceive) setTokenOut(raisedToken);
      else setTokenIn(raisedToken);
    };

    void syncInternalRaisedToken();
    return () => {
      ignore = true;
    };
  }, [chainId, editedSide, lastManualSelectionSide, tokenIn, tokenOut, tokenSelectionReady, tokens]);

  useEffect(() => {
    setSeedQuoteResult(undefined);
  }, [chainId, tokenIn?.address, tokenOut?.address, activeAmount, slippageBps]);

  useEffect(() => {
    setLastInternalQuoteResult(undefined);
  }, [chainId, tokenIn?.address, tokenOut?.address]);

  useEffect(() => {
    if (!tokenSelectionReady || !tokenIn || !tokenOut) return undefined;
    const quoteSide = 'EXACT_INPUT' as const;
    let cancelled = false;
    setSelectionPoolKinds({});
    setSelectionPoolKindReadyKey('');
    setSelectionTaxExpectedOutByToken({});
    setSelectionTaxExpectedOutReadyKey('');
    const cancelWarmup = scheduleSeedQuoteWarmup(async () => {
      if (document.visibilityState === 'hidden') return;
      if (!USE_DIRECT_SWAP_AGGREGATE) {
        const prewarmPoolKinds = async () => {
          if (selectionPoolTypeTokens.length && selectionPoolTypeKey) {
            const detected = await detectHandlerPoolTypes({
              chainId,
              tokens: selectionPoolTypeTokens.map((token) => token.address),
            });
            if (!cancelled) {
              setSelectionPoolKinds(detected);
              setSelectionPoolKindReadyKey(selectionPoolTypeKey);
            }
          }
        };
        const prewarmSeedQuote = async () => {
          if (activeAmountRef.current || cancelled) return;
          const seedAmount = resolveSeedAmount(tokenIn);
          const request = buildPreviewRequest({
            chainId,
            tokenIn,
            tokenOut,
            payAmount: seedAmount,
            receiveAmount: '',
            quoteSide,
            slippageBps,
            feeMode: 'FROM_INPUT',
            feeConfigVersion: getChain(chainId).feeConfigVersion,
          });
          const quoteKey = buildQuoteCacheKey(request);
          const cachedSeed = getCachedPreview(quoteKey);
          if (cachedSeed) {
            const cachedRate = buildQuoteRate(request, cachedSeed, 'seed');
            if (cachedRate && !cancelled) setQuoteRate(cachedRate);
            return;
          }
          const seedResult = await requestQuoteFromRegistry(
            quoteRegistry,
            {
              chainId,
              inputToken: tokenIn,
              outputToken: tokenOut,
              payAmount: seedAmount,
              receiveAmount: '',
              quoteSide: 'exactIn',
              slippageBps,
              feeMode: 'FROM_INPUT',
              feeConfigVersion: getChain(chainId).feeConfigVersion,
            },
            { requestKey: quoteKey },
          );
          const seedPreview = seedResult.preview;
          if (!seedPreview || cancelled) return;
          const nextRate = buildQuoteRate(request, seedPreview, 'seed');
          if (nextRate) setQuoteRate(nextRate);
          setCachedPreview(quoteKey, seedPreview);
          setSeedQuoteResult(seedResult.internalDetails ? seedResult : undefined);
          if (seedResult.internalDetails) setLastInternalQuoteResult(seedResult);
        };
        const prewarmTaxExpectedOut = async () => {
          if (!selectionTaxTokens.length || !selectionTaxExpectedOutKey) return;
          const results = await Promise.allSettled(
            selectionTaxTokens.map(async (token) => ({
              token,
              expectedOut: await quoteHandlerTaxBuyExpectedOut(chainId, token),
            })),
          );
          if (cancelled) return;
          const nextExpectedOut: Record<string, bigint> = {};
          for (const result of results) {
            if (result.status !== 'fulfilled' || result.value.expectedOut <= 0n) continue;
            nextExpectedOut[result.value.token.address.toLowerCase()] = result.value.expectedOut;
          }
          setSelectionTaxExpectedOutByToken(nextExpectedOut);
          setSelectionTaxExpectedOutReadyKey(selectionTaxExpectedOutKey);
        };
        await Promise.allSettled([prewarmPoolKinds(), prewarmSeedQuote(), prewarmTaxExpectedOut()]);
        return;
      }
      try {
        const selection = await runSelectionOrchestrator({
          chainId,
          tokenIn,
          tokenOut,
          owner: wallet?.account,
        });
        if (cancelled) return;
        setActiveSwapMode(selection.mode);
        setActiveInternalMatch(selection.internalMatch);
        if (!selection.internalMatch) setInternalModeInitState(undefined);
        setInternalModeKind(isInternalSwapMode(selection.mode) ? selection.mode : undefined);
        setSelectionPoolKinds(selection.poolKinds);
        setSelectionPoolKindReadyKey(selectionPoolTypeKey);
        if (selection.warning) setError(selection.warning);
        const pay = selection.balances[tokenKey(tokenIn)]?.formatted;
        const receive = selection.balances[tokenKey(tokenOut)]?.formatted;
        if (pay !== undefined || receive !== undefined) {
          setPayBalance(pay);
          setReceiveBalance(receive);
          if (balanceDirtyKey) balanceDirtyKeyRef.current = balanceDirtyKey;
        }
        if (selection.mode === 'routefi') {
          const seedAmount = resolveSeedAmount(tokenIn);
          const request = buildPreviewRequest({
            chainId,
            tokenIn,
            tokenOut,
            payAmount: seedAmount,
            receiveAmount: '',
            quoteSide,
            slippageBps,
            feeMode: 'FROM_INPUT',
            feeConfigVersion: getChain(chainId).feeConfigVersion,
          });
          const quoteKey = buildQuoteCacheKey(request);
          if (!USE_DIRECT_SWAP_AGGREGATE) {
            const prewarmSeedQuote = async () => {
              if (activeAmountRef.current || cancelled) return;
              const cachedSeed = getCachedPreview(quoteKey);
              if (cachedSeed) {
                const cachedRate = buildQuoteRate(request, cachedSeed, 'seed');
                if (cachedRate && !cancelled) setQuoteRate(cachedRate);
                return;
              }
              const seedResult = await requestQuoteFromRegistry(
                quoteRegistry,
                {
                  chainId,
                  inputToken: tokenIn,
                  outputToken: tokenOut,
                  payAmount: seedAmount,
                  receiveAmount: '',
                  quoteSide: 'exactIn',
                  slippageBps,
                  feeMode: 'FROM_INPUT',
                  feeConfigVersion: getChain(chainId).feeConfigVersion,
                },
                { requestKey: quoteKey },
              );
              const seedPreview = seedResult.preview;
              if (!seedPreview || cancelled) return;
              const nextRate = buildQuoteRate(request, seedPreview, 'seed');
              if (nextRate) setQuoteRate(nextRate);
              setCachedPreview(quoteKey, seedPreview);
              setSeedQuoteResult(seedResult.internalDetails ? seedResult : undefined);
              if (seedResult.internalDetails) setLastInternalQuoteResult(seedResult);
            };
            const prewarmTaxExpectedOut = async () => {
              if (!selectionTaxTokens.length || !selectionTaxExpectedOutKey) return;
              const results = await Promise.allSettled(
                selectionTaxTokens.map(async (token) => ({
                  token,
                  expectedOut: await quoteHandlerTaxBuyExpectedOut(chainId, token),
                })),
              );
              if (cancelled) return;
              const nextExpectedOut: Record<string, bigint> = {};
              for (const result of results) {
                if (result.status !== 'fulfilled' || result.value.expectedOut <= 0n) continue;
                nextExpectedOut[result.value.token.address.toLowerCase()] = result.value.expectedOut;
              }
              setSelectionTaxExpectedOutByToken(nextExpectedOut);
              setSelectionTaxExpectedOutReadyKey(selectionTaxExpectedOutKey);
            };
            await Promise.allSettled([prewarmSeedQuote(), prewarmTaxExpectedOut()]);
            return;
          }
          const initPlan = buildRouteFiModeInitPlan({
            chainId,
            tokenIn,
            tokenOut,
            seedAmount,
            slippageBps,
            feeConfigVersion: getChain(chainId).feeConfigVersion,
            account: wallet?.account,
          });
          const init = await executeAggregateReadPlan({
            chainId,
            source: 'routefi:init',
            plan: initPlan,
          });
          if (cancelled) return;
          const nextExpectedOut: Record<string, bigint> = {};
          for (const [id, value] of Object.entries(init.values)) {
            if (!id.startsWith('handler.taxExpectedOut.')) continue;
            const entry = value as { token?: Token; expectedOut?: bigint };
            if (entry.token && entry.expectedOut && entry.expectedOut > 0n) {
              nextExpectedOut[entry.token.address.toLowerCase()] = entry.expectedOut;
            }
          }
          setSelectionTaxExpectedOutByToken(nextExpectedOut);
          setSelectionTaxExpectedOutReadyKey(selectionTaxExpectedOutKey);
          const rawSeed = init.values['routefi.seedQuote'] as RouteFiOnchainQuoteResult | undefined;
          if (!activeAmountRef.current && rawSeed?.ok) {
            const seedContext = buildRouteFiSeedContext({
              chainId,
              tokenIn,
              tokenOut,
              seedAmount,
              slippageBps,
              feeConfigVersion: getChain(chainId).feeConfigVersion,
              account: wallet?.account,
            });
            const seedResult = buildRouteFiQuoteResultFromRaw({
              context: seedContext,
              requestKey: quoteKey,
              quote: rawSeed,
            });
            const seedPreview = seedResult.preview;
            if (seedPreview) {
              const nextRate = buildQuoteRate(request, seedPreview, 'seed');
              if (nextRate) setQuoteRate(nextRate);
              setCachedPreview(quoteKey, seedPreview);
              setSeedQuoteResult(undefined);
            }
          }
        } else {
          setSelectionTaxExpectedOutByToken({});
          setSelectionTaxExpectedOutReadyKey('');
        }
      } catch (selectionError) {
        if (!cancelled && !isAbortError(selectionError)) {
          setActiveSwapMode('routefi');
          setActiveInternalMatch(undefined);
          setInternalModeInitState(undefined);
          setSelectionPoolKinds({});
          setSelectionPoolKindReadyKey(selectionPoolTypeKey);
        }
      }
    });

    return () => {
      cancelled = true;
      cancelWarmup();
    };
  }, [
    chainId,
    selectionPoolTypeKey,
    selectionPoolTypeTokens,
    balanceDirtyKey,
    selectionTaxExpectedOutKey,
    selectionTaxTokens,
    slippageBps,
    tokenIn,
    tokenOut,
    tokenSelectionReady,
  ]);

  useEffect(() => {
    if (!USE_DIRECT_SWAP_AGGREGATE || !internalModeInitKey || !activeInternalMatch || !isInternalSwapMode(activeSwapMode) || !tokenIn || !tokenOut) {
      if (!isInternalSwapMode(activeSwapMode)) setInternalModeInitState(undefined);
      return undefined;
    }

    let cancelled = false;
    setInternalModeInitState(undefined);
    const mode = activeSwapMode;
    const match = activeInternalMatch;

    const runInternalInit = async () => {
      try {
        const plan = mode === 'fourmeme'
          ? buildFourMemeInitPlan({
              chainId,
              match,
              owner: wallet?.account,
              inputTokenAddress: tokenIn.address,
            })
          : mode === 'flap'
            ? buildFlapInitPlan({
                chainId,
                match,
                owner: wallet?.account,
                inputTokenAddress: tokenIn.address,
              })
            : buildOpenFourInitPlan({
                chainId,
                match,
                owner: wallet?.account,
                inputTokenAddress: tokenIn.address,
              });
        const init = await executeAggregateReadPlan({
          chainId,
          source: `${mode}:init`,
          plan,
        });
        if (cancelled) return;
        let flapQuoteTokenAddress: Address | undefined;
        let openFourRuntime: OpenFourRuntime | undefined;
        let actualRaisedAddress: Address | undefined;
        if (mode === 'fourmeme') {
          const tokenInfo = init.values['fourmeme.tokenInfo'] as readonly unknown[] | undefined;
          actualRaisedAddress = tokenInfo?.[1] as Address | undefined;
        }
        if (mode === 'flap') {
          flapQuoteTokenAddress = getFlapQuoteTokenAddressFromValue({
            match,
            value: init.values['flap.getTokenV7'],
          });
          actualRaisedAddress = flapQuoteTokenAddress;
        }
        if (mode === 'openfour') {
          const openFour = buildOpenFourInitContextFromAggregate(init.values);
          if (!openFour.runtime?.exists || !openFour.runtime.quoteAsset) throw new Error(t('swap.openfourNotMatched'));
          openFourRuntime = openFour.runtime;
          actualRaisedAddress = openFour.runtime.quoteAsset;
        }

        const selectedRaisedToken = match.isSell ? tokenOut : tokenIn;
        if (actualRaisedAddress && !internalRaisedMatches(chainId, actualRaisedAddress, selectedRaisedToken)) {
          const displayedRaisedAddress = resolveDisplayedInternalRaisedAddress(chainId, actualRaisedAddress, selectedRaisedToken);
          const raisedToken = displayedRaisedAddress
            ? await resolveRaisedToken(chainId, mode, displayedRaisedAddress, tokens)
            : undefined;
          if (!cancelled && raisedToken) {
            resetQuoteAfterTokenChange();
            setTokens((current) =>
              current.some((token) => sameTokenAddress(token.address, raisedToken.address)) ? current : [...current, raisedToken],
            );
            if (match.isSell) setTokenOut(raisedToken);
            else setTokenIn(raisedToken);
            return;
          }
        }

        const normalizedMatch: InternalPoolMatch = {
          ...match,
          raisedTokenAddress: resolveDisplayedInternalRaisedAddress(chainId, actualRaisedAddress, selectedRaisedToken) ?? match.raisedTokenAddress,
        };
        writeInternalInitAllowance({
          chainId,
          mode,
          token: tokenIn,
          owner: wallet?.account,
          resultItems: init.items,
          values: init.values,
        });

        const nextState: InternalModeInitState = { key: internalModeInitKey, match: normalizedMatch };
        if (mode === 'flap') nextState.flapQuoteTokenAddress = flapQuoteTokenAddress;
        if (mode === 'openfour') nextState.openFourRuntime = openFourRuntime;
        if (
          activeInternalMatch?.kind !== normalizedMatch.kind ||
          !sameTokenAddress(activeInternalMatch?.mainTokenAddress, normalizedMatch.mainTokenAddress) ||
          !sameTokenAddress(activeInternalMatch?.raisedTokenAddress, normalizedMatch.raisedTokenAddress) ||
          activeInternalMatch?.isSell !== normalizedMatch.isSell
        ) {
          setActiveInternalMatch(normalizedMatch);
        }
        setInternalModeInitState(nextState);
        if (activeAmountRef.current && swapRefreshHandleRef.current) {
          swapRefreshHandleRef.current.runNow();
        }
      } catch (initError) {
        if (cancelled) return;
        setInternalModeInitState(undefined);
        setQuoteBlockingMessage(friendlyError(initError));
        setStatus('quoteUnavailable');
      }
    };

    void runInternalInit();
    return () => {
      cancelled = true;
    };
  }, [
    activeInternalMatch,
    activeSwapMode,
    chainId,
    internalModeInitKey,
    tokenIn,
    tokenOut,
    tokens,
    wallet?.account,
  ]);

  useEffect(() => {
    setFinalQuote(undefined);
    // 清理旧 finalQuote 时同步释放主动授权预检 key；内盘模式切换重报价后需要允许同 key 重新预检。
    readinessPrecheckKeyRef.current = '';
    setExecutablePreviewKey('');
    setError('');
    clearQuoteBlockingMessage();
    setQuoteResult(undefined);

    if (!tokenIn || !tokenOut) {
      pendingSwapRefreshRunKeyRef.current = '';
      return;
    }
    if (internalModeKind === 'flap' && editedSide === 'receive') {
      setStatus('idle');
      setPreview(undefined);
      setReceiveAmount('');
      setEstimatedQuoteActive(false);
      pendingSwapRefreshRunKeyRef.current = '';
      return;
    }
    if (!activeAmount || Number(activeAmount) <= 0) {
      setStatus('idle');
      setPreview(undefined);
      setQuoteResult(undefined);
      setPreviewKey('');
      setCurrentQuoteKey('');
      setExecutablePreviewKey('');
      setEstimatedQuoteActive(false);
      pendingSwapRefreshRunKeyRef.current = '';
      return;
    }

    const quoteSide = quoteSideFromEditedSide(editedSide);
    let request;
    try {
      request = buildPreviewRequest({
        chainId,
        tokenIn,
        tokenOut,
        payAmount,
        receiveAmount,
        quoteSide,
        slippageBps,
        feeMode: 'FROM_INPUT',
        feeConfigVersion: getChain(chainId).feeConfigVersion,
      });
    } catch {
      setStatus('idle');
      setPreview(undefined);
      setPreviewKey('');
      setCurrentQuoteKey('');
      setExecutablePreviewKey('');
      setEstimatedQuoteActive(false);
      pendingSwapRefreshRunKeyRef.current = '';
      return;
    }
    const quoteKey = buildQuoteCacheKey(request);
    setCurrentQuoteKey(quoteKey);

    let cancelled = false;
    setStatus('previewLoading');
    const cachedPreview = getCachedPreview(quoteKey);
    if (cachedPreview) {
      setPreview(cachedPreview);
      setPreviewKey(quoteKey);
      if (quoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(cachedPreview, tokenOut));
      else setPayAmount(previewInput(cachedPreview, tokenIn));
    }
    const timeout = window.setTimeout(() => {
      if (cancelled) return;
      const handle = swapRefreshHandleRef.current;
      if (handle) {
        handle.runNow();
        return;
      }
      // 极端情况下 effect 注册顺序晚于 debounce，到任务注册后补跑同一个 quote key。
      pendingSwapRefreshRunKeyRef.current = quoteKey;
    }, QUOTE_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      if (pendingSwapRefreshRunKeyRef.current === quoteKey) pendingSwapRefreshRunKeyRef.current = '';
    };
  }, [chainId, tokenIn, tokenOut, activeAmount, editedSide, slippageBps, internalModeKind]);

  useEffect(() => {
    let ignore = false;
    setTokenInRisk(undefined);
    setTokenInRiskLoading(false);
    if (!tokenIn) return;
    if (isCommonToken(tokenIn)) return;
    if (tokenIn.address.toLowerCase() === ZERO_ADDRESS) {
      setTokenInRisk(nativeTokenRisk());
      return;
    }
    const riskKey = buildRiskCacheKey(chainId, tokenIn.address);
    const cachedRisk = getCachedRisk(riskKey);
    if (cachedRisk !== undefined) {
      setTokenInRisk(summarizeTokenRisk(cachedRisk));
      return;
    }
    setTokenInRiskLoading(true);
    goPlus
      .getTokenSecurity(chainId, tokenIn.address)
      .then((payload) => {
        setCachedRisk(riskKey, payload);
        if (!ignore) setTokenInRisk(summarizeTokenRisk(payload));
      })
      .catch(() => {
        if (!ignore) setTokenInRisk(summarizeTokenRisk(null));
      })
      .finally(() => {
        if (!ignore) setTokenInRiskLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [chainId, tokenIn]);

  useEffect(() => {
    let ignore = false;
    setTokenOutRisk(undefined);
    setTokenOutRiskLoading(false);
    if (!tokenOut) return;
    if (isCommonToken(tokenOut)) return;
    if (tokenOut.address.toLowerCase() === ZERO_ADDRESS) {
      setTokenOutRisk(nativeTokenRisk());
      return;
    }
    const riskKey = buildRiskCacheKey(chainId, tokenOut.address);
    const cachedRisk = getCachedRisk(riskKey);
    if (cachedRisk !== undefined) {
      setTokenOutRisk(summarizeTokenRisk(cachedRisk));
      return;
    }
    setTokenOutRiskLoading(true);
    goPlus
      .getTokenSecurity(chainId, tokenOut.address)
      .then((payload) => {
        setCachedRisk(riskKey, payload);
        if (!ignore) setTokenOutRisk(summarizeTokenRisk(payload));
      })
      .catch(() => {
        if (!ignore) setTokenOutRisk(summarizeTokenRisk(null));
      })
      .finally(() => {
        if (!ignore) setTokenOutRiskLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [chainId, tokenOut]);

  // 复用当前表单状态生成预览请求，提交前刷新真实报价时也走同一套参数。
  const buildCurrentPreviewRequest = (user?: `0x${string}`) => {
    if (!tokenIn || !tokenOut) throw new Error(t('swap.selectTradeTokenFirst'));
    return buildPreviewRequest({
      chainId,
      tokenIn,
      tokenOut,
      payAmount,
      receiveAmount,
      quoteSide: quoteSideFromEditedSide(editedSide),
      slippageBps,
      feeMode: 'FROM_INPUT',
      feeConfigVersion: getChain(chainId).feeConfigVersion,
      user,
    });
  };

  // 乐观估算只能用于展示；真正提交前必须静默刷新一次可执行预览报价。
  const refreshExecutablePreview = async (user?: `0x${string}`) => {
    const request = buildCurrentPreviewRequest(user);
    if (!tokenIn || !tokenOut) throw new Error(t('swap.selectTradeTokenFirst'));
    const quoteKey = buildQuoteCacheKey(request);
    const quoteResult = await requestQuoteFromRegistry(
      quoteRegistry,
      {
        chainId,
        account: user,
        inputToken: tokenIn,
        outputToken: tokenOut,
        payAmount,
        receiveAmount,
        quoteSide: toSourceQuoteSide(request.quoteSide),
        slippageBps,
        feeMode: 'FROM_INPUT',
        feeConfigVersion: getChain(chainId).feeConfigVersion,
      },
      { requestKey: quoteKey },
    );
    const nextPreview = quoteResult.preview;
    if (!nextPreview) throw new Error(t('swap.noPreviewQuote'));
    setCachedPreview(quoteKey, nextPreview);
    setPreview(nextPreview);
    setQuoteResult(quoteResult);
    setLastInternalQuoteResult(quoteResult.internalDetails ? quoteResult : undefined);
    setInternalModeKind(quoteResult.internalDetails?.kind);
    setPreviewKey(quoteKey);
    setExecutablePreviewKey(quoteKey);
    setCurrentQuoteKey(quoteKey);
    setEstimatedQuoteActive(false);
    const nextRate = buildQuoteRate(request, nextPreview, 'confirmed');
    if (nextRate) setQuoteRate(nextRate);
    if (request.quoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(nextPreview, tokenOut));
    else setPayAmount(previewInput(nextPreview, tokenIn));
    setStatus(resolveQuoteReadyStatus(quoteResult));
    return { request, preview: nextPreview, quoteResult };
  };

  const submit = async () => {
    setError('');
    if (!wallet) {
      try {
        await props.connectWallet();
      } catch (connectError) {
        setError(formatOnChainError(connectError, t('swap.connectWalletFailed')));
      }
      return;
    }
    try {
      let activeWallet = wallet;
      if (wallet.chainId !== chainId) {
        await switchWalletChain(wallet.provider, chainId);
        activeWallet = { ...wallet, chainId };
        props.onWalletChange(activeWallet);
      }
      if (!hasActiveAmount) {
        setError(t('swap.inputAmountRequired'));
        return;
      }
      if (quoteBlockingMessage) {
        return;
      }

      const recordSubmittedTrade = (swapHash: `0x${string}`) => {
        const submittedNativeWrapPair =
          quoteResult?.sourceId === 'native-wrap' && tokenIn && tokenOut
            ? getNativeWrapPair(chainId, tokenIn, tokenOut)
            : undefined;
        const title = submittedNativeWrapPair ? nativeWrapTxTitle(submittedNativeWrapPair) : t('txToast.swapTitle');
        const routeLabel = submittedNativeWrapPair
          ? nativeWrapRouteFallback(submittedNativeWrapPair)
          : preview?.route?.label ?? preview?.route?.protocols?.join(', ');
        setStatus('previewReady');
        const notification = notifyTxSubmitted({
          chainId,
          title,
          description: routeLabel,
          txHash: swapHash,
        });
        props.onTradeRecorded?.({
          id: `${Date.now()}-${swapHash}`,
          chainId,
          wallet: activeWallet.account,
          type: submittedNativeWrapPair?.direction ?? 'swap',
          status: 'submitted',
          title,
          tokenInSymbol: tokenIn?.symbol ?? '',
          tokenOutSymbol: tokenOut?.symbol ?? '',
          amountIn: payAmount,
          amountOut: receiveAmount,
          routeLabel,
          txHash: swapHash,
          riskSeverity: tokenOutRisk?.severity,
          createdAt: Date.now(),
        });
        markSwapSubmittedSuccess(activeWallet, swapHash, notification.id);
      };

      if (status === 'approveReady' && finalQuote) {
        const approveContext = buildSwapAsyncContext({
          quoteKey: currentQuoteKey,
          tokenIn,
          tokenOut,
          account: activeWallet.account,
        });
        setStatus('approving');
        const { submitApproveTx } = await import('../../domains/wallet/transactions');
        const approveHash = await submitApproveTx(activeWallet, finalQuote, undefined, { gasOverrides: currentGasOverrides() });
        if (approveHash) {
          const title = t('txToast.approveTitle');
          notifyTx({
            chainId,
            title,
            txHash: approveHash,
            status: 'success',
          });
          props.onTradeRecorded?.({
            id: `${Date.now()}-${approveHash}`,
            chainId,
            wallet: activeWallet.account,
            type: 'approve',
            status: 'submitted',
            title,
            txHash: approveHash,
            createdAt: Date.now(),
          });
        }
        if (!sameSwapAsyncContext(approveContext, latestSwapAsyncContextRef.current)) {
          // 用户在 approve 等待期间切换了金额/代币/钱包，旧授权结果不能覆盖新的报价状态。
          return;
        }
        writeApprovedAllowanceFromTx({
          chainId,
          owner: activeWallet.account,
          approveTx: finalQuote.approveTx,
        });
        const { approveTx: _approvedTx, ...approvedFinalQuote } = finalQuote;
        let nextFinalQuote: FinalQuote = { ...approvedFinalQuote, needApprove: false };
        if (quoteResult && tokenIn && tokenOut) {
          try {
            const recheckedFinalQuote = await buildFinalQuoteForSource({
              chainId,
              quote: quoteResult,
              inputToken: tokenIn,
              outputToken: tokenOut,
              account: activeWallet.account,
              routeFiExecutionMode,
            });
            if (recheckedFinalQuote && !recheckedFinalQuote.needApprove) {
              nextFinalQuote = recheckedFinalQuote;
            }
          } catch {
            // approve receipt 已确认；allowance 复查失败时沿用去掉 approve 的 swapTx，避免要求用户重复授权。
          }
        }
        if (!sameSwapAsyncContext(approveContext, latestSwapAsyncContextRef.current)) {
          // allowance 复查期间也可能发生输入变化，写回前必须再校验一次上下文。
          return;
        }
        setFinalQuote(nextFinalQuote);
        setStatus('readyToSwap');
        return;
      }

      if (status === 'readyToSwap' && finalQuote) {
        setStatus('swapSubmitting');
        const { submitSwapTx } = await import('../../domains/wallet/transactions');
        const swapHash = await submitSwapTx(activeWallet, finalQuote, { gasOverrides: currentGasOverrides() });
        recordSubmittedTrade(swapHash);
        return;
      }

      setStatus('finalLoading');
      const refreshed = isPreviewFresh
        ? { request: buildCurrentPreviewRequest(activeWallet.account), preview: preview as PreviewQuote, quoteResult }
        : await refreshExecutablePreview(activeWallet.account);
      if (!refreshed.quoteResult) throw new Error(t('swap.noPreviewQuote'));
      let nextFinal = finalQuote;
      if (!nextFinal) {
        nextFinal = await buildFinalQuoteForSource({
          chainId,
          quote: refreshed.quoteResult as QuoteResult,
          inputToken: tokenIn as Token,
          outputToken: tokenOut as Token,
          account: activeWallet.account,
          routeFiExecutionMode,
        });
      }
      if (!nextFinal) throw new Error(t('swap.noPreviewQuote'));
      const resolvedFinalQuote = nextFinal;
      setFinalQuote(resolvedFinalQuote);

      if (resolvedFinalQuote.needApprove) {
        if (batchSettings.gasSavingEnabled) {
          const batchSupported = await supportsAtomicBatch(activeWallet);
          if (batchSupported) {
            setStatus('batchSubmitting');
            const { submitBatchedFinalQuote } = await import('../../domains/wallet/transactions');
            const result = await submitBatchedFinalQuote(activeWallet, resolvedFinalQuote, { gasOverrides: currentGasOverrides() });
            if (result.swapHash) recordSubmittedTrade(result.swapHash);
            else {
              const title = t('txToast.batchTitle');
              notifyTxSubmitted({
                chainId,
                title,
                description: result.batchId,
              });
              props.onTradeRecorded?.({
                id: `${Date.now()}-${result.batchId}`,
                chainId,
                wallet: activeWallet.account,
                type: 'batch',
                status: 'submitted',
                title,
                description: result.batchId,
                createdAt: Date.now(),
              });
              markSwapSubmittedSuccess(activeWallet, result.swapHash);
            }
            return;
          }
        }
        setStatus('approveReady');
        return;
      }

      setStatus('swapSubmitting');
      const { submitSwapTx } = await import('../../domains/wallet/transactions');
      const swapHash = await submitSwapTx(activeWallet, resolvedFinalQuote, { gasOverrides: currentGasOverrides() });
      recordSubmittedTrade(swapHash);
    } catch (submitError) {
      const message = friendlyError(submitError);
      setStatus('error');
      setError(message);
      notifyTx({
        chainId,
        title: t('txToast.failedTitle'),
        description: message,
        status: 'failed',
      });
    }
  };

  function resetQuoteAfterTokenChange() {
    clearQuoteBlockingMessage();
    setPreview(undefined);
    setQuoteResult(undefined);
    setLastInternalQuoteResult(undefined);
    setInternalModeKind(undefined);
    setPreviewKey('');
    setExecutablePreviewKey('');
    setCurrentQuoteKey('');
    setQuoteRate(undefined);
    setEstimatedQuoteActive(false);
    setFinalQuote(undefined);
    setError('');
    if (editedSide === 'pay') setReceiveAmount('');
    else setPayAmount('');
  }

  const selectToken = (token: Token) => {
    const side = selectorSide;
    tokenSelectionTouchedRef.current = true;
    const wasInternalMode = Boolean(internalModeKind || quoteResult?.internalDetails);
    resetQuoteAfterTokenChange();
    if (side) setLastManualSelectionSide(side);
    if (wasInternalMode) {
      const oppositeToken = resolveDefaultOppositeToken(chainId, side ?? 'pay', token, tokens);
      setPayAmount('');
      setReceiveAmount('');
      setEditedSide('pay');
      if (side === 'pay') {
        setTokenIn(token);
        if (oppositeToken) setTokenOut(oppositeToken);
      }
      if (side === 'receive') {
        if (oppositeToken) setTokenIn(oppositeToken);
        setTokenOut(token);
      }
    } else {
      if (side === 'pay') {
        const nextPair = applyTokenPairSelection({ first: tokenIn, second: tokenOut }, 'first', token);
        setTokenIn(nextPair.first);
        setTokenOut(nextPair.second);
      }
      if (side === 'receive') {
        const nextPair = applyTokenPairSelection({ first: tokenIn, second: tokenOut }, 'second', token);
        setTokenIn(nextPair.first);
        setTokenOut(nextPair.second);
      }
    }
    setSelectorSide(null);
  };

  const importToken = (token: Token) => {
    const next = saveCustomToken(token);
    setTokens(buildTokenRegistry(chainId, tokens.filter((item) => !item.imported), next).tokens);
  };

  const refreshTokensAfterCustomChange = (nextCustomTokens: Token[]) => {
    const baseTokens = tokens.filter((token) => !token.imported);
    setTokens(buildTokenRegistry(chainId, baseTokens.length ? baseTokens : fallbackTokens(chainId), nextCustomTokens).tokens);
  };

  const removeToken = (token: Token) => {
    const next = removeCustomToken(chainId, token.address);
    refreshTokensAfterCustomChange(next);
  };

  const clearTokens = () => {
    clearCustomTokens(chainId);
    // 清空自定义代币后保留后端代币列表，避免管理动作意外回退到最小 fallback 列表。
    refreshTokensAfterCustomChange([]);
  };

  const switchTokens = () => {
    tokenSelectionTouchedRef.current = true;
    clearQuoteBlockingMessage();
    setTokenIn(tokenOut);
    setTokenOut(tokenIn);
    setPayAmount(tokenOut ? limitDecimalPlaces(receiveAmount, tokenOut.decimals) : receiveAmount);
    setReceiveAmount(tokenIn ? limitDecimalPlaces(payAmount, tokenIn.decimals) : payAmount);
  };

  const quickAmount = (percent: number) => {
    if (!payBalance || Number(payBalance) <= 0) return;
    const next = tokenIn ? percentDecimalAmount(payBalance, tokenIn.decimals, percent) : payBalance;
    setEditedSide('pay');
    clearQuoteBlockingMessage();
    setPayAmount(next);
    applyLocalEstimate('pay', next);
  };

  const applyLocalEstimate = (side: EditedSide, value: string) => {
    if (!tokenIn || !tokenOut || !quoteRate) {
      setEstimatedQuoteActive(false);
      if (side === 'pay') setReceiveAmount('');
      else setPayAmount('');
      return;
    }
    try {
      const usable = isQuoteRateUsable(quoteRate, {
        chainId,
        tokenIn: tokenIn.address,
        tokenOut: tokenOut.address,
      });
      if (!usable || !value || Number(value) <= 0) {
        setEstimatedQuoteActive(false);
        if (side === 'pay') setReceiveAmount('');
        else setPayAmount('');
        return;
      }
      if (side === 'pay') {
        const amountInUnits = decimalToUnits(value, tokenIn.decimals);
        const estimatedOut = estimateAmountOut(amountInUnits, quoteRate);
        const displayOut = routeFiDisplayAmount(estimatedOut, quoteRate.quoteSource, 'receive');
        setReceiveAmount(
          displayOut ? limitDecimalPlaces(unitsToDecimal(displayOut, tokenOut.decimals), tokenOut.decimals) : '',
        );
      } else {
        const amountOutUnits = decimalToUnits(value, tokenOut.decimals);
        const estimatedIn = estimateAmountIn(amountOutUnits, quoteRate);
        const displayIn = routeFiDisplayAmount(estimatedIn, quoteRate.quoteSource, 'pay');
        setPayAmount(
          displayIn ? limitDecimalPlaces(unitsToDecimal(displayIn, tokenIn.decimals), tokenIn.decimals) : '',
        );
      }
      // 本地估算只提升输入体感，最终可交易状态仍等待 RouteFi 确认报价。
      setEstimatedQuoteActive(true);
      setStatus('previewLoading');
    } catch {
      setEstimatedQuoteActive(false);
      if (side === 'pay') setReceiveAmount('');
      else setPayAmount('');
    }
  };

  return (
    <>
      <section class="swap-layout">
        <SwapPanel
          chainId={chainId}
          tokenIn={tokenIn}
          tokenOut={tokenOut}
          payAmount={payAmount}
          receiveAmount={receiveAmount}
          payBalance={payBalance}
          receiveBalance={receiveBalance}
          walletConnected={Boolean(wallet)}
          payLoading={(quoteDisplay.showInputSpinner || quotePollingActive) && editedSide === 'receive'}
          receiveLoading={(quoteDisplay.showInputSpinner || quotePollingActive) && editedSide === 'pay'}
          receiveReadonly={receiveInputReadonly}
          submitText={submitText}
          status={status}
          error={quoteBlockingMessage ? '' : error}
          quoteBlockingMessage={quoteBlockingMessage}
          // preview 刷新中若已有非 0 本地估算，主按钮保持原提交流程。
          hasPendingQuoteEstimate={hasPendingQuoteEstimate}
          valuation={valuation}
          tokenInRisk={tokenInRisk}
          tokenOutRisk={tokenOutRisk}
          tokenInRiskLoading={tokenInRiskLoading}
          tokenOutRiskLoading={tokenOutRiskLoading}
          onOpenChart={() => setChartOpen(true)}
          onOpenHistory={props.onOpenHistory}
          onOpenRisk={(side) => setRiskDialogSide(side)}
          onPayAmount={(value) => {
            setEditedSide('pay');
            clearQuoteBlockingMessage();
            const next = tokenIn ? limitDecimalPlaces(value, tokenIn.decimals) : value;
            setPayAmount(next);
            applyLocalEstimate('pay', next);
          }}
          onReceiveAmount={(value) => {
            if (receiveInputReadonly) return;
            setEditedSide('receive');
            clearQuoteBlockingMessage();
            const next = tokenOut ? limitDecimalPlaces(value, tokenOut.decimals) : value;
            setReceiveAmount(next);
            applyLocalEstimate('receive', next);
          }}
          onSelectPayToken={() => setSelectorSide('pay')}
          onSelectReceiveToken={() => setSelectorSide('receive')}
          onSwitchTokens={switchTokens}
          onSettings={() => setSettingsOpen(true)}
          onQuickAmount={quickAmount}
          onSubmit={submit}
          showDetails={showSwapDetails}
          details={
            <QuoteDetails
              preview={displayPreview}
              tokenIn={tokenIn}
              tokenOut={tokenOut}
              tokens={tokens}
              chainId={chainId}
              prices={prices}
              quoteResult={displayQuoteResult}
              priceRefreshIntervalMs={pricePollIntervalMs}
              priceRefreshKey={priceRefreshKey}
              slippageBps={slippageBps}
              internalDetails={displayQuoteResult?.internalDetails}
              taxDetails={handlerTaxDetails}
              taxLoading={handlerTaxLoading}
              onEditSlippage={() => setSettingsOpen(true)}
              onOpenRouteDetails={routeDetailsRoute ? () => setRouteDetailsOpen(true) : undefined}
            />
          }
        />
      </section>
      {TokenSelector ? (
        <TokenSelector
          title={selectorSide === 'pay' ? t('tokenSelector.selectPay') : t('tokenSelector.selectReceive')}
          open={selectorSide !== null}
          chainId={chainId}
          walletAccount={wallet?.account}
          selectedToken={selectorSide === 'pay' ? tokenIn : tokenOut}
          tokens={tokens}
          onClose={() => setSelectorSide(null)}
          onSelect={selectToken}
          onImportToken={importToken}
          onManage={() => {
            setManageReturnSide(selectorSide);
            setSelectorSide(null);
            setManageOpen(true);
          }}
        />
      ) : null}
      {ManageTokensDialog ? (
        <ManageTokensDialog
          open={manageOpen}
          tokens={customTokens}
          onClose={() => {
            setManageOpen(false);
            setManageReturnSide(null);
          }}
          onBack={
            manageReturnSide
              ? () => {
                  setManageOpen(false);
                  setSelectorSide(manageReturnSide);
                  setManageReturnSide(null);
                }
              : undefined
          }
          onRemove={removeToken}
          onClear={clearTokens}
        />
      ) : null}
      {SwapSettingsDialog ? (
        <SwapSettingsDialog
          open={settingsOpen}
          themeMode={props.themeMode ?? 'light'}
          slippageBps={slippageBps}
          gasOptions={gasSettings.gasOptions}
          selectedGasSpeed={gasSettings.selectedGasSpeed}
          gasLoading={gasSettings.gasLoading}
          gasSavingEnabled={batchSettings.gasSavingEnabled}
          gasSavingDisabled={batchSettings.gasSavingDisabled}
          gasSavingUnsupported={batchSettings.gasSavingDisabled && !batchSettings.gasSavingChecking}
          fastSwapEnabled={fastSwapSettings.fastSwapEnabled}
          onClose={() => setSettingsOpen(false)}
          onThemeChange={props.onThemeChange ?? (() => undefined)}
          onSlippage={updateSlippageBps}
          onGasSpeedChange={gasSettings.onGasSpeedChange}
          onGasSavingChange={batchSettings.onGasSavingChange}
          onFastSwapChange={updateFastSwapEnabled}
        />
      ) : null}
      {SwapChartDialog ? (
        <SwapChartDialog
          open={chartOpen}
          chainId={chainId}
          preview={preview}
          tokenIn={tokenIn}
          tokenOut={tokenOut}
          onClose={() => setChartOpen(false)}
        />
      ) : null}
      {TokenRiskDialog ? (
        <TokenRiskDialog
          open={Boolean(riskDialogSide)}
          token={riskDialogSide === 'in' ? tokenIn : tokenOut}
          risk={riskDialogSide === 'in' ? tokenInRisk : tokenOutRisk}
          loading={riskDialogSide === 'in' ? tokenInRiskLoading : tokenOutRiskLoading}
          onClose={() => setRiskDialogSide(undefined)}
        />
      ) : null}
      {RouteFiAdvancedRouteDialog && routeDetailsRoute ? (
        <RouteFiAdvancedRouteDialog
          open={routeDetailsOpen}
          route={routeDetailsRoute}
          tokens={tokens}
          tokenIn={tokenIn}
          tokenOut={tokenOut}
          onClose={() => setRouteDetailsOpen(false)}
        />
      ) : null}
    </>
  );
}
