import { SwapTaxDetailsView } from '../../../shared/components/swap/SwapTaxDetailsView';
import { formatPercentFromBps } from '../../../shared/format/percent';
import type { Address, PreviewQuote, Token } from '../domains/trading/types';
import '../../../shared/components/swap/swap-trade-details.css';
import './quote-details.css';
import {
  isOnchainStandardQuoteSourceId,
  type InternalQuoteDetails,
  type QuoteResult,
} from '../domains/quotes/quote-source';
import type { HandlerTaxResult } from '../domains/handler/handler-tax';
import type { DynamicSlippageResolutionView } from '../domains/quotes/dynamic-slippage';
import type { AutoSlippageState } from '../features/swap/page/auto-slippage';
import { formatDisplayNumber, formatUsdAmount } from '../../../shared/format/number';
import { useEffect, useState } from 'preact/hooks';
import { unitsToDecimal } from '../../../shared/amount';
import { RoutePath } from './RoutePath';
import { PriceRefreshProgress } from './PriceRefreshProgress';
import { LoadingInline } from '../../../shared/components/LoadingInline';
import { t } from '../../../shared/i18n';
import { SwapTradeDetailsView, type SwapTradeDetailsRowView } from '../../../shared/components/swap';
import { computeExactInputAmountOutMin } from '../domains/quotes/exact-input-min-receive';
import { isRouteFiOnchainRawQuote } from '../domains/routefi/onchain/quote-shape';
import { resolveAdditionalTokenTaxBps } from './additional-token-tax';
import { isUnifiedV7RawQuote } from '../domains/unified/core/types';
import {
  buildTaxBreakdownView,
  resolveAutomaticTaxSource,
  resolveUnifiedTaxEvidenceSlippageBps,
} from './unified-tax-breakdown';
import { useUnifiedTransferTaxes } from './use-unified-transfer-taxes';
import { resolveGoPlusTaxFractionBps } from '../domains/risk/goplus-tax';
import type { TokenRiskSummary } from '../domains/risk/token-risk-model';
import { getChainRefreshIntervalMs } from '../config/chains';
import { formatEvmTokenBalance } from '../domains/wallet/format-token-balance';

interface QuoteDetailsProps {
  chainId?: number;
  preview?: PreviewQuote;
  tokenIn?: Token;
  tokenOut?: Token;
  tokens?: Token[];
  prices?: Record<string, number>;
  priceRefreshIntervalMs?: number;
  priceRefreshKey?: number;
  slippageBps: number;
  slippageAuto?: boolean;
  slippageAutoFailed?: boolean;
  onchainState?: readonly [
    exactInput: boolean,
    loading: boolean,
    legacyAuto?: AutoSlippageState,
    accountOutput?: DynamicSlippageResolutionView,
    account?: Address,
    tokenInRisk?: TokenRiskSummary,
    tokenOutRisk?: TokenRiskSummary,
  ];
  internalDetails?: InternalQuoteDetails;
  taxDetails?: HandlerTaxResult | null;
  taxLoading?: boolean;
  quoteResult?: QuoteResult;
  onEditSlippage?: () => void;
  onOpenRouteDetails?: () => void;
}

function parseTaxRateTextBps(value: string | undefined): number | null {
  if (!value) return null;
  const numeric = Number(value.replace('%', ''));
  return Number.isFinite(numeric) ? Math.max(0, Math.round(numeric * 100)) : null;
}

function buildInternalTaxResult(details: InternalQuoteDetails | undefined): HandlerTaxResult | undefined {
  const fallbackRateBps = parseTaxRateTextBps(details?.taxRateText);
  const directionalRates = details
    ? [details.buyTaxBps, details.sellTaxBps, details.transferTaxBps]
      .filter((value): value is number | null => value !== undefined)
    : [];
  const hasDirectionalRates = Boolean(
    directionalRates.length,
  );
  if (!hasDirectionalRates && fallbackRateBps === null) return undefined;
  if (fallbackRateBps === null && directionalRates.every((value) => value === 0)) return undefined;
  return {
    status: 'success',
    buyTaxBps: details?.buyTaxBps !== undefined ? details.buyTaxBps : fallbackRateBps,
    sellTaxBps: details?.sellTaxBps !== undefined ? details.sellTaxBps : fallbackRateBps,
    transferTaxBps: details?.transferTaxBps !== undefined ? details.transferTaxBps : 0,
    failedStage: 0,
    statusBits: 7,
  };
}

function resolveGoPlusTaxView(risk: TokenRiskSummary | undefined) {
  const source = risk?.sources?.find((candidate) => candidate.id === 'goplus');
  if (!source) return undefined;
  const buyTaxBps = resolveGoPlusTaxFractionBps(source.buyTax);
  const sellTaxBps = resolveGoPlusTaxFractionBps(source.sellTax);
  return buyTaxBps === undefined && sellTaxBps === undefined
    ? undefined
    : { buyTaxBps, sellTaxBps };
}

function formatUsdTokenPrice(price: number | null | undefined): string | undefined {
  if (typeof price !== 'number' || !Number.isFinite(price)) return undefined;
  return formatUsdAmount(price);
}

function parsePositiveDecimal(value: string | undefined, decimals: number): number | undefined {
  if (!value) return undefined;
  const numeric = Number.parseFloat(unitsToDecimal(value, decimals));
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

function formatQuoteRatePrice(
  quoteResult: QuoteResult | undefined,
  priceSide: 'in' | 'out',
  tokenIn: Token | undefined,
  tokenOut: Token | undefined,
): string | undefined {
  if (!quoteResult || !tokenIn || !tokenOut) return undefined;
  const inputAmount = parsePositiveDecimal(quoteResult.inputAmount, tokenIn.decimals);
  const outputAmount = parsePositiveDecimal(quoteResult.outputAmount, tokenOut.decimals);
  if (!inputAmount || !outputAmount) return undefined;
  const ratio = priceSide === 'out' ? inputAmount / outputAmount : outputAmount / inputAmount;
  const quoteToken = priceSide === 'out' ? tokenIn : tokenOut;
  const formatted = formatDisplayNumber(ratio, 6);
  return formatted ? `${formatted} ${quoteToken.symbol}` : undefined;
}

function normalizeProgressPercent(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  // 不同 quote source 可能返回比例或百分比；展示前统一成百分比。
  const percent = value > 0 && value <= 1 ? value * 100 : value;
  return Math.max(0, Math.min(100, percent));
}

function findToken(tokens: Token[] | undefined, address: string | undefined, tokenIn?: Token, tokenOut?: Token): Token | undefined {
  if (!address) return undefined;
  const normalized = address.toLowerCase();
  return [tokenIn, tokenOut, ...(tokens ?? [])].find((token) => token?.address.toLowerCase() === normalized);
}

function formatTokenUnits(value: string | undefined, token: Token | undefined, fallbackSymbol?: string): string | undefined {
  if (!value) return undefined;
  const decimal = unitsToDecimal(value, token?.decimals ?? 18);
  const formatted = formatEvmTokenBalance(decimal);
  if (!formatted) return undefined;
  return `${formatted} ${token?.symbol ?? fallbackSymbol ?? ''}`.trim();
}

function formatProtectedTokenUnits(value: string, token: Token): string {
  return `${formatEvmTokenBalance(unitsToDecimal(value, token.decimals), { rounding: 'truncate' }) ?? '0'} ${token.symbol}`;
}

function hasOnchainRouteDetails(quoteResult: QuoteResult | undefined, preview: PreviewQuote | undefined): boolean {
  return isOnchainStandardQuoteSourceId(quoteResult?.sourceId)
    && Array.isArray(preview?.route?.legs)
    && preview.route.legs.length > 0;
}

export function QuoteDetails(props: QuoteDetailsProps) {
  const { tokenIn, tokenOut } = props;
  let { preview } = props;
  if (
    preview
    && props.quoteResult?.sourceId === 'routefi'
    && isRouteFiOnchainRawQuote(props.quoteResult.raw)
    && props.quoteResult.raw.params.amountIn > 0n
    && props.quoteResult.raw.params.amountOut === 0n
  ) {
    try {
      preview = {
        ...preview,
        amountOutMin: computeExactInputAmountOutMin(
          props.quoteResult.raw.quote.amountOut,
          props.slippageBps,
        ).toString(),
      };
    } catch {
      // Keep the source preview when the raw quote is malformed.
    }
  }
  const [priceSide, setPriceSide] = useState<'in' | 'out'>('out');
  const minReceived =
    preview?.amountOutMin && tokenOut
      ? formatProtectedTokenUnits(preview.amountOutMin, tokenOut)
      : '--';
  const maxSpent =
    preview?.maxAmountIn && tokenIn
      ? formatProtectedTokenUnits(preview.maxAmountIn, tokenIn)
      : '--';
  const fixedSpent =
    preview?.requiredAmountIn && tokenIn
      ? formatProtectedTokenUnits(preview.requiredAmountIn, tokenIn)
      : '--';
  const onchain = Boolean(props.onchainState);
  const quoteSide = preview?.quoteSide ?? (props.onchainState?.[0] === false ? 'EXACT_OUTPUT' : 'EXACT_INPUT');
  const onchainLoading = Boolean(props.onchainState?.[1]);
  const compensatedExactOutput = quoteSide === 'EXACT_OUTPUT'
    && Boolean(preview?.requiredAmountIn);
  const limitValue = quoteSide === 'EXACT_OUTPUT'
    ? compensatedExactOutput ? fixedSpent : maxSpent
    : minReceived;
  const limitRow = preview || onchain
    ? {
        label: quoteSide === 'EXACT_OUTPUT'
          ? compensatedExactOutput ? t('Fixed payment') : t('Maximum paid')
          : t('Minimum received'),
        value: limitValue !== '--'
          ? limitValue
          : onchainLoading
            ? <LoadingInline />
            : '--',
      }
    : undefined;
  const showHandlerTax = Boolean(onchain || props.taxLoading || props.taxDetails);
  const internalTaxResult = !showHandlerTax ? buildInternalTaxResult(props.internalDetails) : undefined;
  const unifiedRaw = isUnifiedV7RawQuote(props.quoteResult?.raw) ? props.quoteResult.raw : undefined;
  const unifiedTaxEligible = Boolean(
    props.chainId === 56
    && tokenIn
    && tokenOut
    && (unifiedRaw
      ? unifiedRaw.mode !== 'internal'
      : preview?.source === 'unified-single-plan-v7' && !props.internalDetails),
  );
  const additionalTokenTaxBps = props.onchainState?.[2] && props.onchainState[3]
    ? resolveAdditionalTokenTaxBps({
        legacyAuto: props.onchainState[2],
        accountOutput: props.onchainState[3],
      })
    : undefined;
  const pairIdentity = `${props.chainId ?? ''}:${quoteSide}:${tokenIn?.address.toLowerCase() ?? ''}:${tokenOut?.address.toLowerCase() ?? ''}`;
  const [lastAdditionalTokenTax, setLastAdditionalTokenTax] = useState<{
    pairIdentity: string;
    bps: number;
  }>();
  const visibleAdditionalTokenTaxBps = additionalTokenTaxBps
    ?? (lastAdditionalTokenTax?.pairIdentity === pairIdentity ? lastAdditionalTokenTax.bps : undefined);
  const additionalTokenTaxLoading = visibleAdditionalTokenTaxBps === undefined
    && props.onchainState?.[3]?.status === 'pending';
  const showAdditionalTokenTax = visibleAdditionalTokenTaxBps !== undefined
    || additionalTokenTaxLoading
    || Boolean(props.chainId === 56 && onchain && quoteSide === 'EXACT_INPUT');
  const taxScopeIdentity = [
    pairIdentity,
    props.onchainState?.[4]?.toLowerCase() ?? '',
    unifiedRaw?.profileRevision ?? '',
    unifiedRaw?.abiAdapterRevision ?? '',
    unifiedRaw?.mode ?? '',
  ].join(':');
  const [taxBreakdownState, setTaxBreakdownState] = useState({
    identity: taxScopeIdentity,
    expanded: false,
  });
  const taxBreakdownExpanded = taxBreakdownState.identity === taxScopeIdentity
    && taxBreakdownState.expanded;
  const transferTaxes = useUnifiedTransferTaxes({
    enabled: unifiedTaxEligible && taxBreakdownExpanded,
    chainId: props.chainId,
    account: props.onchainState?.[4],
    raw: unifiedRaw,
    tokenIn,
    tokenOut,
  });
  const unifiedTaxBreakdown = buildTaxBreakdownView({
    taxEvidenceSlippageBps: resolveUnifiedTaxEvidenceSlippageBps({
      legacySlippageBps: props.onchainState?.[2]?.slippageBps,
      legacyAvailable: props.onchainState?.[2]?.available,
      accountOutput: props.onchainState?.[3],
    }),
    pathTaxBps: props.taxDetails?.trustedBuyTaxBps
      ?? props.taxDetails?.buyTaxBps
      ?? undefined,
    additionalTokenTaxBps: visibleAdditionalTokenTaxBps,
    tokenInGoPlus: resolveGoPlusTaxView(props.onchainState?.[5]),
    tokenOutGoPlus: resolveGoPlusTaxView(props.onchainState?.[6]),
    tokenInTransfer: transferTaxes.tokenIn,
    tokenOutTransfer: transferTaxes.tokenOut,
  });
  const simulatorTaxBps = props.taxDetails?.freshness === 'stale'
    ? undefined
    : props.taxDetails?.trustedBuyTaxBps ?? props.taxDetails?.buyTaxBps ?? undefined;
  const unifiedAutomaticTaxSource = resolveAutomaticTaxSource({
    autoActive: Boolean(props.slippageAuto || props.slippageAutoFailed),
    legacyAvailable: props.onchainState?.[2]?.available,
    accountOutput: props.onchainState?.[3],
    simulatorAvailable: props.taxDetails?.status === 'success' && simulatorTaxBps !== undefined,
  });
  const unifiedPathTaxLabel = `${tokenIn?.symbol ?? 'A'} → ${tokenOut?.symbol ?? 'B'}`;
  const hasTradeDetails = Boolean(preview || props.internalDetails);
  const hasExpandedDetails = Boolean(
    onchain
    || hasTradeDetails
    || showHandlerTax
    || internalTaxResult
    || showAdditionalTokenTax,
  );
  const routePathHasProtocolBadges = Boolean(preview?.route?.protocols?.length && preview?.route?.path?.length);
  const isNativeWrapQuote = props.quoteResult?.sourceId === 'native-wrap' || preview?.source === 'native-wrap';
  const routePathProtocols = routePathHasProtocolBadges ? preview?.route?.protocols : undefined;
  const priceToken = priceSide === 'in' ? tokenIn : tokenOut;
  const priceRefreshIntervalMs = props.priceRefreshIntervalMs
    ?? (props.chainId !== undefined ? getChainRefreshIntervalMs(props.chainId) : undefined);
  const usdPriceText = priceToken ? formatUsdTokenPrice(props.prices?.[priceToken.address.toLowerCase()]) : undefined;
  const priceText =
    usdPriceText ?? formatQuoteRatePrice(props.quoteResult, priceSide, tokenIn, tokenOut) ?? '--';
  const priceValue = priceText === '--' && onchainLoading ? <LoadingInline /> : priceText;
  const progressPercent = normalizeProgressPercent(props.internalDetails?.progressRate);
  const availableToken = findToken(props.tokens, props.internalDetails?.availableTokenAddress, tokenIn, tokenOut);
  const raisedToken = findToken(props.tokens, props.internalDetails?.raisedTokenAddress, tokenIn, tokenOut);
  const availableText = formatTokenUnits(
    props.internalDetails?.availableAmount,
    availableToken,
    props.internalDetails?.availableSymbol,
  );
  const raisedText = formatTokenUnits(props.internalDetails?.raisedAmount, raisedToken, props.internalDetails?.raisedSymbol);
  const saleRaisedText = formatTokenUnits(
    props.internalDetails?.saleRaisedAmount,
    raisedToken,
    props.internalDetails?.raisedSymbol,
  );
  const showRouteDetails = Boolean(props.onOpenRouteDetails && hasOnchainRouteDetails(props.quoteResult, preview));
  const hasRoutePath = Boolean(preview?.route?.path?.length);
  const detailRows: SwapTradeDetailsRowView[] = [];
  if (availableText) {
    detailRows.push({ id: 'available-for-sale', label: t('Available for sale'), value: availableText });
  }
  if (raisedText) {
    detailRows.push({
      id: 'raised-amount',
      label: t('Raised amount'),
      value: saleRaisedText ? `${raisedText} / ${saleRaisedText}` : raisedText,
    });
  }
  if (limitRow) {
    detailRows.push({ id: 'quote-limit', label: limitRow.label, value: limitRow.value });
  }
  const taxRows = <SwapTaxDetailsView
    internalTaxResult={internalTaxResult}
    showHandlerTax={showHandlerTax}
    showAdditionalTokenTax={showAdditionalTokenTax}
    totalTaxVisible={unifiedTaxEligible}
    breakdown={unifiedTaxBreakdown}
    source={unifiedAutomaticTaxSource}
    tokenInSymbol={tokenIn?.symbol}
    tokenOutSymbol={tokenOut?.symbol}
    pathLabel={unifiedPathTaxLabel}
    taxBreakdownExpanded={taxBreakdownExpanded}
    onToggle={() => setTaxBreakdownState({ identity: taxScopeIdentity, expanded: !taxBreakdownExpanded })}
    taxLoading={props.taxLoading}
    taxDetails={props.taxDetails}
    additionalTaxBps={visibleAdditionalTokenTaxBps}
    additionalTokenTaxLoading={additionalTokenTaxLoading}
    onchain={onchain}
    onchainLoading={onchainLoading}
  />;

  useEffect(() => {
    setPriceSide('out');
  }, [tokenIn?.address, tokenOut?.address]);

  useEffect(() => {
    if (additionalTokenTaxBps === undefined) return;
    setLastAdditionalTokenTax((current) => (
      current?.pairIdentity === pairIdentity && current.bps === additionalTokenTaxBps
        ? current
        : { pairIdentity, bps: additionalTokenTaxBps }
    ));
  }, [additionalTokenTaxBps, pairIdentity]);

  return (
    <SwapTradeDetailsView
      priceText={priceToken ? <>1 {priceToken.symbol} = {priceValue}</> : onchainLoading ? <LoadingInline /> : '--'}
      priceRefresh={
        priceRefreshIntervalMs && priceToken ? (
          <PriceRefreshProgress key={props.priceRefreshKey ?? 0} intervalMs={priceRefreshIntervalMs} />
        ) : undefined
      }
      slippageText={formatPercentFromBps(props.slippageBps)}
      showSlippage={!isNativeWrapQuote}
      slippageAuto={props.slippageAuto}
      slippageAutoFailed={props.slippageAutoFailed}
      expanded={hasExpandedDetails}
      taxRows={taxRows}
      progress={
        progressPercent !== undefined
          ? { label: t('Progress'), text: `${formatDisplayNumber(progressPercent, 2)}%`, percent: progressPercent }
          : undefined
      }
      rows={detailRows}
      route={
        onchain || hasTradeDetails
          ? {
              label: t('Swap path'),
              content: hasRoutePath || !onchain
                ? (
                    <RoutePath
                      chainId={props.chainId}
                      path={preview?.route?.path}
                      protocols={routePathProtocols}
                      tokenIn={tokenIn}
                      tokenOut={tokenOut}
                      tokens={props.tokens}
                    />
                  )
                : onchainLoading
                  ? <LoadingInline />
                  : '--',
              onOpenDetails: showRouteDetails ? props.onOpenRouteDetails : undefined,
            }
          : undefined
      }
      onSwitchPrice={() => setPriceSide((side) => (side === 'out' ? 'in' : 'out'))}
      onEditSlippage={isNativeWrapQuote ? undefined : props.onEditSlippage}
    />
  );
}
