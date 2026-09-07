import { SwapTaxDetailsView } from '../../../shared/components/swap/SwapTaxDetailsView';
import { formatPercentFromBps } from '../../../shared/format/percent';
import type { Address, PreviewQuote, Token } from '../domains/trading/types';
import '../../../shared/components/swap/swap-trade-details.css';
import './quote-details.css';
import {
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
import { resolveAdditionalTokenTaxBps } from './additional-token-tax';
import {
  buildTaxBreakdownView,
  resolveAutomaticTaxSource,
  resolveTotalTaxBps,
} from './trade-tax-breakdown';
import { useTradeTransferTaxes } from './use-trade-transfer-taxes';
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
  tradeState?: {
    exactInput: boolean;
    loading: boolean;
    baseTax?: AutoSlippageState;
    accountOutput?: DynamicSlippageResolutionView;
    account?: Address;
    tokenInRisk?: TokenRiskSummary;
    tokenOutRisk?: TokenRiskSummary;
  };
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
  return quoteResult?.presentation?.market === 'ordinary'
    && Array.isArray(preview?.route?.legs)
    && preview.route.legs.length > 0;
}

export function QuoteDetails(props: QuoteDetailsProps) {
  const { tokenIn, tokenOut } = props;
  let { preview } = props;
  if (
    preview
    && props.quoteResult?.presentation?.slippageOutputBasis !== undefined
  ) {
    try {
      preview = {
        ...preview,
        amountOutMin: computeExactInputAmountOutMin(
          BigInt(props.quoteResult.presentation.slippageOutputBasis),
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
  const onchain = Boolean(props.tradeState);
  const quoteSide = preview?.quoteSide ?? (props.tradeState?.exactInput === false ? 'EXACT_OUTPUT' : 'EXACT_INPUT');
  const onchainLoading = Boolean(props.tradeState?.loading);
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
  const presentation = props.quoteResult?.presentation;
  const totalTaxEligible = Boolean(tokenIn && tokenOut
    && presentation?.market !== 'internal' && presentation?.market !== 'wrap'
    && !props.internalDetails && (onchain || preview));
  const additionalTokenTaxBps = props.tradeState?.baseTax && props.tradeState.accountOutput
    ? resolveAdditionalTokenTaxBps({
        legacyAuto: props.tradeState.baseTax,
        accountOutput: props.tradeState.accountOutput,
      })
    : undefined;
  const pairIdentity = [props.chainId, quoteSide, tokenIn?.address.toLowerCase(), tokenOut?.address.toLowerCase(), props.tradeState?.account?.toLowerCase(), props.quoteResult?.inputAmount, props.quoteResult?.outputAmount, props.quoteResult?.routeTokens.join(':')].join(':');
  const [lastAdditionalTokenTax, setLastAdditionalTokenTax] = useState<{
    pairIdentity: string;
    bps: number;
  }>();
  const visibleAdditionalTokenTaxBps = additionalTokenTaxBps
    ?? (lastAdditionalTokenTax?.pairIdentity === pairIdentity ? lastAdditionalTokenTax.bps : undefined);
  const additionalTokenTaxLoading = visibleAdditionalTokenTaxBps === undefined
    && props.tradeState?.accountOutput?.status === 'pending';
  const showAdditionalTokenTax = visibleAdditionalTokenTaxBps !== undefined
    || additionalTokenTaxLoading
    || totalTaxEligible;
  const taxScopeIdentity = [
    pairIdentity,
    props.tradeState?.account?.toLowerCase() ?? '',
    presentation?.revision ?? '',
  ].join(':');
  // 展开是用户的界面选择；报价金额、路线和测税状态刷新只使数据失效。
  const taxViewIdentity = [
    props.chainId,
    tokenIn?.address.toLowerCase(),
    tokenOut?.address.toLowerCase(),
    props.tradeState?.account?.toLowerCase(),
  ].join(':');
  const [taxBreakdownState, setTaxBreakdownState] = useState({
    identity: taxViewIdentity,
    expanded: false,
  });
  const taxBreakdownExpanded = taxBreakdownState.identity === taxViewIdentity
    && taxBreakdownState.expanded;
  useEffect(() => {
    setTaxBreakdownState((current) => current.identity === taxViewIdentity
      ? current
      : { identity: taxViewIdentity, expanded: false });
  }, [taxViewIdentity]);
  const transferTaxes = useTradeTransferTaxes({
    enabled: totalTaxEligible && taxBreakdownExpanded,
    chainId: props.chainId,
    account: props.tradeState?.account,
    presentation,
    scopeIdentity: taxScopeIdentity,
    tokenIn,
    tokenOut,
  });
  const taxBreakdown = buildTaxBreakdownView({
    totalTaxBps: resolveTotalTaxBps({
      baseEvidence: props.tradeState?.baseTax?.evidence
        ?? (props.taxDetails?.freshness !== 'stale' && props.taxDetails?.buyTaxBps != null
          ? { bps: props.taxDetails.buyTaxBps, source: 'path-simulation' }
          : undefined),
      accountOutput: props.tradeState?.accountOutput,
    }),
    pathTaxBps: props.taxDetails?.trustedBuyTaxBps
      ?? props.taxDetails?.buyTaxBps
      ?? undefined,
    additionalTokenTaxBps: visibleAdditionalTokenTaxBps,
    tokenInGoPlus: resolveGoPlusTaxView(props.tradeState?.tokenInRisk),
    tokenOutGoPlus: resolveGoPlusTaxView(props.tradeState?.tokenOutRisk),
    tokenInTransfer: transferTaxes.tokenIn,
    tokenOutTransfer: transferTaxes.tokenOut,
  });
  const simulatorTaxBps = props.taxDetails?.freshness === 'stale'
    ? undefined
    : props.taxDetails?.trustedBuyTaxBps ?? props.taxDetails?.buyTaxBps ?? undefined;
  const automaticTaxSource = resolveAutomaticTaxSource({
    autoActive: Boolean(props.slippageAuto || props.slippageAutoFailed),
    legacyAvailable: props.tradeState?.baseTax?.available,
    accountOutput: props.tradeState?.accountOutput,
    simulatorAvailable: props.taxDetails?.status === 'success' && simulatorTaxBps !== undefined,
  });
  const pathTaxLabel = `${tokenIn?.symbol ?? 'A'} → ${tokenOut?.symbol ?? 'B'}`;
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
    totalTaxVisible={totalTaxEligible}
    breakdown={taxBreakdown}
    source={automaticTaxSource}
    tokenInSymbol={tokenIn?.symbol}
    tokenOutSymbol={tokenOut?.symbol}
    pathLabel={pathTaxLabel}
    taxBreakdownExpanded={taxBreakdownExpanded}
    onToggle={() => setTaxBreakdownState({ identity: taxViewIdentity, expanded: !taxBreakdownExpanded })}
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
