import { getChain, ZERO_ADDRESS } from '../../../config/chains';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import {
  commonTokenTaxResult,
  isHandlerTaxExcludedToken,
  type HandlerTaxResult,
} from '../../../domains/handler/handler-tax';
import type { InternalPoolKind, InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import { getFlapContracts } from '../../../domains/quotes/internal/flap-contracts';
import { getFourMemeContracts } from '../../../domains/quotes/internal/fourmeme-contracts';
import { getOpenFourContracts } from '../../../domains/quotes/internal/openfour-contracts';
import type { QuoteResult, QuoteSide as SourceQuoteSide } from '../../../domains/quotes/quote-source';
import type { RouteFiOnchainRawQuote, RouteFiOnchainRoute } from '../../../domains/routefi/onchain/types';
import type { Address, PreviewQuote, Token } from '../../../domains/routefi/types';
import type { TokenRiskSummary } from '../../../domains/risk/token-risk';
import { getCommonTokens, isCommonToken, resolveDefaultTokenPair } from '../../../domains/tokens/common-tokens';
import { buildTokenRegistry } from '../../../domains/tokens/token-registry';
import { getCustomTokens } from '../../../domains/tokens/custom-tokens';
import { getWrappedNative, type NativeWrapPair } from '../../../domains/tokens/wrapped-native';
import { decimalToUnits, limitDecimalPlaces, unitsToDecimal } from '../../../shared/amount';
import { t } from '../../../shared/i18n';
import { requestDelayedRefreshIdleCallback } from '../../../shared/scheduler/global-refresh-scheduler';
import { FIRST_SCREEN_IDLE_MIN_DELAY_MS } from '../../../shared/scheduler/idle-timing';
import type { EditedSide } from '../core/quote-mode';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import { setCachedAllowance } from '../tx/allowance-readiness';
import type { SwapStatus } from '../tx/swap-machine';
import {
  BPS_DENOMINATOR,
  ROUTEFI_DISPLAY_OFFSET_BPS,
  SEED_QUOTE_FALLBACK_DELAY_MS,
  SEED_QUOTE_IDLE_TIMEOUT_MS,
} from './swap-page-constants';
import type { SwapAsyncContext } from './swap-page-types';

export function scheduleSelectionOrchestratorIdle(callback: () => void): () => void {
  // 选币总事件在首屏稳定后的 idle 阶段执行，避免链上读取抢占初始渲染。
  return requestDelayedRefreshIdleCallback(
    callback,
    SEED_QUOTE_IDLE_TIMEOUT_MS,
    SEED_QUOTE_FALLBACK_DELAY_MS,
    FIRST_SCREEN_IDLE_MIN_DELAY_MS,
    'selection-orchestrator',
  );
}

export function unavailableHandlerTaxResult(): HandlerTaxResult {
  return {
    status: 'unavailable',
    buyTaxBps: null,
    sellTaxBps: null,
    transferTaxBps: null,
    failedStage: 0,
    statusBits: 0,
  };
}

export function nativeTokenRisk(): TokenRiskSummary {
  return {
    severity: 'low',
    flags: [t('risk.nativeToken')],
    trusted: true,
    raw: null,
    items: [],
  };
}

export function fallbackTokens(chainId: number): Token[] {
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

export function initialTokenList(chainId: number): Token[] {
  // 普通兑换已迁移到 CA 询价，无 backend loader 时不要把旧 Java token list 缓存带回页面。
  return buildTokenRegistry(chainId, fallbackTokens(chainId), getCustomTokens(chainId)).tokens;
}

export function getRouteFiRouteFromQuoteResult(result?: QuoteResult): RouteFiOnchainRoute | undefined {
  if (result?.sourceId !== 'routefi') return undefined;
  const raw = result.raw as Partial<RouteFiOnchainRawQuote> | undefined;
  return raw?.quote?.route?.legs?.length ? raw.quote.route : undefined;
}

function roundUpDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

export function routeFiDisplayAmount(value: string | undefined, quoteSource: string | undefined, side: 'pay' | 'receive'): string | undefined {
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

export function previewOutput(preview: PreviewQuote | undefined, tokenOut: Token | undefined): string {
  const value = preview?.expectedAmountOut ?? preview?.requestedAmountOut;
  const displayValue = routeFiDisplayAmount(value, preview?.source, 'receive');
  return displayValue && tokenOut ? limitDecimalPlaces(unitsToDecimal(displayValue, tokenOut.decimals), tokenOut.decimals) : '';
}

export function previewInput(preview: PreviewQuote | undefined, tokenIn: Token | undefined): string {
  const value = preview?.requiredAmountIn ?? preview?.maxAmountIn;
  const displayValue = routeFiDisplayAmount(value, preview?.source, 'pay');
  return displayValue && tokenIn ? limitDecimalPlaces(unitsToDecimal(displayValue, tokenIn.decimals), tokenIn.decimals) : '';
}

export function safeDecimalToUnits(value: string, decimals: number): string | undefined {
  if (!value || Number(value) <= 0) return undefined;
  try {
    return decimalToUnits(value, decimals);
  } catch {
    return undefined;
  }
}

export function hasPositiveDisplayAmount(value: string, token: Token | undefined): boolean {
  if (!token) return false;
  const units = safeDecimalToUnits(value, token.decimals);
  return Boolean(units && BigInt(units) > 0n);
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export function toSourceQuoteSide(side: 'EXACT_INPUT' | 'EXACT_OUTPUT'): SourceQuoteSide {
  return side === 'EXACT_INPUT' ? 'exactIn' : 'exactOut';
}

export function normalizeInternalProgressPercent(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  // 内盘来源可能返回 0-1 比例或 0-100 百分比；业务判断先统一成百分比。
  return value > 0 && value <= 1 ? value * 100 : value;
}

export function resolveQuoteReadyStatus(result: QuoteResult): SwapStatus {
  const details = result.internalDetails;
  if (!details) return 'previewReady';
  if ((normalizeInternalProgressPercent(details.progressRate) ?? 0) >= 100) return 'launched';
  if (details.kind === 'fourmeme' && details.status !== undefined && details.status !== 0) return 'tradingUnavailable';
  if (details.kind === 'openfour' && details.status !== undefined && details.status !== 0) return 'tradingUnavailable';
  if (details.kind === 'flap' && details.status !== undefined && details.status !== 1) return 'tradingUnavailable';
  return 'previewReady';
}

export function nativeWrapSubmitText(pair: NativeWrapPair | undefined, tokenIn: Token | undefined): string | undefined {
  if (!pair || !tokenIn) return undefined;
  // 产品要求 native <-> wrapped native 的主按钮固定展示英文 Swap，不再区分“包装/解包”。
  return 'Swap';
}

export function nativeWrapTxTitle(pair: NativeWrapPair): string {
  return pair.direction === 'wrap' ? t('txToast.wrapTitle') : t('txToast.unwrapTitle');
}

export function nativeWrapRouteFallback(pair: NativeWrapPair): string {
  return pair.direction === 'wrap' ? t('history.wrapFallback') : t('history.unwrapFallback');
}

export function sameTokenAddress(a: string | undefined, b: string | undefined): boolean {
  return Boolean(a && b && a.toLowerCase() === b.toLowerCase());
}

export function buildSwapAsyncContext(input: {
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

export function sameSwapAsyncContext(left: SwapAsyncContext, right: SwapAsyncContext): boolean {
  return (
    left.quoteKey === right.quoteKey &&
    left.tokenInAddress === right.tokenInAddress &&
    left.tokenOutAddress === right.tokenOutAddress &&
    left.account === right.account
  );
}

export function sameSwapTokenAccountContext(left: SwapAsyncContext, right: SwapAsyncContext): boolean {
  return (
    left.tokenInAddress === right.tokenInAddress &&
    left.tokenOutAddress === right.tokenOutAddress &&
    left.account === right.account
  );
}

export function buildKnownHandlerPoolKinds(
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

export function refreshTokenFromList(token: Token | undefined, tokens: Token[]): Token | undefined {
  if (!token) return undefined;
  return tokens.find((item) => sameTokenAddress(item.address, token.address)) ?? token;
}

export function uniqueNonCommonHandlerTokens(tokens: Array<Token | undefined>): Token[] {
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

export function uniqueHandlerTaxTokens(tokens: Array<Token | undefined>): Token[] {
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

export function missingMetadataAddresses(tokens: Array<Token | undefined>): `0x${string}`[] {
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

export function resolveDefaultOppositeToken(chainId: number, side: EditedSide, selectedToken: Token, tokens: Token[]): Token | undefined {
  const defaults = resolveDefaultTokenPair(chainId, tokens.length ? tokens : fallbackTokens(chainId));
  const preferred = side === 'pay' ? defaults.tokenOut : defaults.tokenIn;
  const fallback = side === 'pay' ? defaults.tokenIn : defaults.tokenOut;
  if (preferred && !sameTokenAddress(preferred.address, selectedToken.address)) return preferred;
  if (fallback && !sameTokenAddress(fallback.address, selectedToken.address)) return fallback;
  return undefined;
}

export function isNativeWrappedEquivalent(chainId: number, left: string | undefined, right: string | undefined): boolean {
  const wrapped = getWrappedNative(chainId);
  if (!wrapped || !left || !right) return false;
  return (
    (sameTokenAddress(left, ZERO_ADDRESS) && sameTokenAddress(right, wrapped.address)) ||
    (sameTokenAddress(left, wrapped.address) && sameTokenAddress(right, ZERO_ADDRESS))
  );
}

export function resolveDisplayedInternalRaisedAddress(chainId: number, actualRaised: string | undefined, selectedRaised?: Token): Address | undefined {
  if (!actualRaised) return undefined;
  const wrapped = getWrappedNative(chainId);
  if (wrapped && selectedRaised && sameTokenAddress(selectedRaised.address, ZERO_ADDRESS) && sameTokenAddress(actualRaised, wrapped.address)) {
    return ZERO_ADDRESS as Address;
  }
  return actualRaised.toLowerCase() as Address;
}

export function internalRaisedMatches(chainId: number, actualRaised: string | undefined, selectedRaised?: Token): boolean {
  if (!actualRaised || !selectedRaised) return false;
  return sameTokenAddress(actualRaised, selectedRaised.address) || isNativeWrappedEquivalent(chainId, actualRaised, selectedRaised.address);
}

export function isInternalSwapMode(mode: SwapMode): mode is InternalPoolKind {
  return mode === 'fourmeme' || mode === 'flap' || mode === 'openfour';
}

export function buildInternalModeInitKey(input: {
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

export function writeInternalInitAllowance(input: {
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
  const allowance = typeof input.values[id] === 'bigint' ? (input.values[id] as bigint) : 0n;
  setCachedAllowance({
    chainId: input.chainId,
    token: input.token.address,
    owner: input.owner,
    spender,
    allowance,
    status: item.success ? 'ready' : 'failed',
  });
}

export function resolveTokenTaxResult(
  token: Token,
  batchTaxPromise: Promise<Record<string, HandlerTaxResult>>,
): Promise<HandlerTaxResult> {
  if (isCommonToken(token)) return Promise.resolve(commonTokenTaxResult());
  if (isHandlerTaxExcludedToken(token)) return Promise.resolve(unavailableHandlerTaxResult());
  const address = token.address.toLowerCase();
  return batchTaxPromise.then((result) => result[address] ?? unavailableHandlerTaxResult());
}
