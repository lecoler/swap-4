import { ZERO_ADDRESS } from '../../../config/chains';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type { InternalPoolKind, InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import type { QuoteResult, QuoteSide as SourceQuoteSide } from '../../../domains/quotes/quote-source';
import type { RouteFiOnchainRawQuote, RouteFiOnchainRoute } from '../../../domains/routefi/onchain/types';
import type { Address, Token } from '../../../domains/routefi/types';
import type { TokenRiskSummary } from '../../../domains/risk/token-risk';
import { isCommonToken } from '../../../domains/tokens/common-tokens';
import { getWrappedNative, type NativeWrapPair } from '../../../domains/tokens/wrapped-native';
import { t } from '../../../shared/i18n';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import type { SwapStatus } from '../tx/swap-machine';
import { sameTokenAddress } from './swap-address-helpers';
import type { SwapAsyncContext } from './swap-page-types';

export { sameTokenAddress } from './swap-address-helpers';

export function nativeTokenRisk(): TokenRiskSummary {
  return {
    severity: 'low',
    flags: [t('Native token, no ERC20 contract risk.')],
    trusted: true,
    raw: null,
    items: [],
  };
}

export function getRouteFiRouteFromQuoteResult(result?: QuoteResult): RouteFiOnchainRoute | undefined {
  if (result?.sourceId !== 'routefi') return undefined;
  const raw = result.raw as Partial<RouteFiOnchainRawQuote> | undefined;
  return raw?.quote?.route?.legs?.length ? raw.quote.route : undefined;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export function toSourceQuoteSide(side: 'EXACT_INPUT' | 'EXACT_OUTPUT'): SourceQuoteSide {
  return side === 'EXACT_INPUT' ? 'exactIn' : 'exactOut';
}

function normalizeInternalProgressPercent(value: number | undefined): number | undefined {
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
  return pair.direction === 'wrap' ? t('Wrap Transaction') : t('Unwrap Transaction');
}

export function nativeWrapRouteFallback(pair: NativeWrapPair): string {
  return pair.direction === 'wrap' ? t('Wrap') : t('Unwrap');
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
  return uniqueNonCommonHandlerTokens(tokens);
}

function isNativeWrappedEquivalent(chainId: number, left: string | undefined, right: string | undefined): boolean {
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
