import type { PreviewQuote, Token } from '../domains/routefi/types';
import '../../../styles/dialog-extras.css';
import type { InternalQuoteDetails, QuoteResult } from '../domains/quotes/quote-source';
import type { HandlerTaxResult } from '../domains/handler/handler-tax';
import type { AccountAwareOutputResolution } from '../domains/routefi/onchain/account-aware-output';
import type { AutoSlippageState } from '../features/swap/page/auto-slippage';
import { formatDisplayNumber, formatUsdAmount } from '../../../shared/format/number';
import { useEffect, useState } from 'preact/hooks';
import { unitsToDecimal, trimDecimal } from '../../../shared/amount';
import { RoutePath } from './RoutePath';
import { PriceRefreshProgress } from './PriceRefreshProgress';
import { LoadingInline } from '../../../shared/components/LoadingInline';
import { Tooltip } from '../../../shared/components/Tooltip';
import { HelpCircleIcon } from '../../../shared/components/HelpCircleIcon';
import { t } from '../../../shared/i18n';
import { SwapTradeDetailsView, type SwapTradeDetailsRowView } from '../../../shared/components/swap';
import { computeExactInputAmountOutMin } from '../domains/quotes/exact-input-min-receive';
import { isRouteFiOnchainRawQuote } from '../domains/routefi/onchain/quote-shape';
import { resolveAdditionalTokenTaxBps } from './additional-token-tax';
import { isUnifiedSwapRuntime } from '../domains/unified/core/chain-engine';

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
  slippageAutoLoading?: boolean;
  routeFiState?: readonly [
    exactInput: boolean,
    loading: boolean,
    legacyAuto?: AutoSlippageState,
    accountOutput?: AccountAwareOutputResolution,
  ];
  internalDetails?: InternalQuoteDetails;
  taxDetails?: HandlerTaxResult | null;
  taxLoading?: boolean;
  quoteResult?: QuoteResult;
  onEditSlippage?: () => void;
  onOpenRouteDetails?: () => void;
}

function formatPercentFromBps(bps: number): string {
  const value = bps / 100;
  return `${Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`;
}

function formatOptionalTaxBps(bps: number | null): string {
  return bps === null ? '--' : formatPercentFromBps(bps);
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

function TaxPill(props: { kind: 'buy' | 'sell' | 'transfer'; label: string; value: string }) {
  return (
    <span class={`tax-pill tax-pill-${props.kind}`}>
      <span>{props.label}</span>
      <strong>{props.value}</strong>
    </span>
  );
}

function TaxPills(props: {
  result?: HandlerTaxResult | null;
  loading?: boolean;
  showEmpty?: boolean;
  pairLabel?: string;
  hideTransfer?: boolean;
}) {
  if (!props.result && !props.showEmpty) return props.loading ? <LoadingInline label={t('Checking tax')} /> : null;
  const emptyValue = '-';
  if (props.pairLabel) {
    return (
      <span class={`tax-pill-row${props.result?.status === 'failed' ? ' tax-pill-row-failed' : ''}`}>
        <TaxPill
          kind="buy"
          label={props.pairLabel}
          value={props.result ? formatOptionalTaxBps(props.result.buyTaxBps) : emptyValue}
        />
        {props.loading ? <LoadingInline label={t('Checking tax')} /> : null}
      </span>
    );
  }
  return (
    <span class={`tax-pill-row${props.result?.status === 'failed' ? ' tax-pill-row-failed' : ''}`}>
      <TaxPill kind="buy" label={t('Buy')} value={props.result ? formatOptionalTaxBps(props.result.buyTaxBps) : emptyValue} />
      <TaxPill kind="sell" label={t('Sell')} value={props.result ? formatOptionalTaxBps(props.result.sellTaxBps) : emptyValue} />
      {!props.hideTransfer ? (
        <TaxPill kind="transfer" label={t('Transfer')} value={props.result ? formatOptionalTaxBps(props.result.transferTaxBps) : emptyValue} />
      ) : null}
      {props.loading ? <LoadingInline label={t('Checking tax')} /> : null}
    </span>
  );
}

function HandlerTaxRateLabel() {
  return (
    <span class="detail-label-with-help">
      <span>{t('Tax')}</span>
      <Tooltip
        className="tax-rate-help"
        label={t('Tax rate info')}
        content={
          <>
            <span class="tooltip-line">{t('Calculated by simulated trades')}</span>
            <span class="tooltip-line">{t('For reference only')}</span>
          </>
        }
      >
        <HelpCircleIcon />
      </Tooltip>
    </span>
  );
}

function AdditionalTokenTaxLabel() {
  return (
    <span class="detail-label-with-help">
      <span>{t('Additional token transaction tax')}</span>
      <Tooltip
        className="additional-token-tax-help"
        label={t('Additional token transaction tax info')}
        content={t('Charged by this token project. It may vary based on profit, holding period, trade amount, or trade scenario. The actual rate may change dynamically; refer to the token project documentation.')}
      >
        <HelpCircleIcon />
      </Tooltip>
    </span>
  );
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
  const formatted = formatDisplayNumber(decimal, 6);
  if (!formatted) return undefined;
  return `${formatted} ${token?.symbol ?? fallbackSymbol ?? ''}`.trim();
}

function hasRouteFiRouteDetails(quoteResult: QuoteResult | undefined, preview: PreviewQuote | undefined): boolean {
  return quoteResult?.sourceId === 'routefi' && Array.isArray(preview?.route?.legs) && preview.route.legs.length > 0;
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
      ? `${trimDecimal(unitsToDecimal(preview.amountOutMin, tokenOut.decimals))} ${tokenOut.symbol}`
      : '--';
  const maxSpent =
    preview?.maxAmountIn && tokenIn
      ? `${trimDecimal(unitsToDecimal(preview.maxAmountIn, tokenIn.decimals))} ${tokenIn.symbol}`
      : '--';
  const fixedSpent =
    preview?.requiredAmountIn && tokenIn
      ? `${trimDecimal(unitsToDecimal(preview.requiredAmountIn, tokenIn.decimals))} ${tokenIn.symbol}`
      : '--';
  const routeFi = Boolean(props.routeFiState);
  const quoteSide = preview?.quoteSide ?? (props.routeFiState?.[0] === false ? 'EXACT_OUTPUT' : 'EXACT_INPUT');
  const routeFiLoading = Boolean(props.routeFiState?.[1]);
  const compensatedExactOutput = quoteSide === 'EXACT_OUTPUT'
    && Boolean(preview?.requiredAmountIn);
  const limitValue = quoteSide === 'EXACT_OUTPUT'
    ? compensatedExactOutput ? fixedSpent : maxSpent
    : minReceived;
  const limitRow = preview || routeFi
    ? {
        label: quoteSide === 'EXACT_OUTPUT'
          ? compensatedExactOutput ? t('Fixed payment') : t('Maximum paid')
          : t('Minimum received'),
        value: limitValue !== '--'
          ? limitValue
          : routeFiLoading
            ? <LoadingInline />
            : '--',
      }
    : undefined;
  const showHandlerTax = Boolean(routeFi || props.taxLoading || props.taxDetails);
  const internalTaxResult = !showHandlerTax ? buildInternalTaxResult(props.internalDetails) : undefined;
  const unifiedV7Quote = (props.quoteResult?.raw as { kind?: string } | undefined)?.kind === 'unified-single-plan-v7'
    || preview?.source === 'unified-single-plan-v7'
    || (props.chainId !== undefined && isUnifiedSwapRuntime(props.chainId));
  const additionalTokenTaxBps = props.routeFiState?.[2] && props.routeFiState[3]
    ? resolveAdditionalTokenTaxBps({
        legacyAuto: props.routeFiState[2],
        accountOutput: props.routeFiState[3],
      })
    : undefined;
  const pairIdentity = `${props.chainId ?? ''}:${tokenIn?.address.toLowerCase() ?? ''}:${tokenOut?.address.toLowerCase() ?? ''}`;
  const [lastAdditionalTokenTax, setLastAdditionalTokenTax] = useState<{
    pairIdentity: string;
    bps: number;
  }>();
  const visibleAdditionalTokenTaxBps = additionalTokenTaxBps
    ?? (lastAdditionalTokenTax?.pairIdentity === pairIdentity ? lastAdditionalTokenTax.bps : undefined);
  const additionalTokenTaxLoading = visibleAdditionalTokenTaxBps === undefined
    && props.routeFiState?.[3]?.status === 'pending';
  const showAdditionalTokenTax = visibleAdditionalTokenTaxBps !== undefined
    || additionalTokenTaxLoading
    || Boolean(props.chainId === 56 && routeFi && quoteSide === 'EXACT_INPUT');
  const hasTradeDetails = Boolean(preview || props.internalDetails);
  const hasExpandedDetails = Boolean(
    routeFi
    || hasTradeDetails
    || showHandlerTax
    || internalTaxResult
    || showAdditionalTokenTax,
  );
  const routePathHasProtocolBadges = Boolean(preview?.route?.protocols?.length && preview?.route?.path?.length);
  const isNativeWrapQuote = props.quoteResult?.sourceId === 'native-wrap' || preview?.source === 'native-wrap';
  const routePathProtocols = routePathHasProtocolBadges ? preview?.route?.protocols : undefined;
  const priceToken = priceSide === 'in' ? tokenIn : tokenOut;
  const usdPriceText = priceToken ? formatUsdTokenPrice(props.prices?.[priceToken.address.toLowerCase()]) : undefined;
  const priceText =
    usdPriceText ?? formatQuoteRatePrice(props.quoteResult, priceSide, tokenIn, tokenOut) ?? '--';
  const priceValue = priceText === '--' && routeFiLoading ? <LoadingInline /> : priceText;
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
  const showRouteDetails = Boolean(props.onOpenRouteDetails && hasRouteFiRouteDetails(props.quoteResult, preview));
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
  const taxRows =
    internalTaxResult || showHandlerTax || showAdditionalTokenTax ? (
      <>
        {internalTaxResult ? (
          <div class="detail-row">
            <span>{t('Tax')}</span>
            <strong class="detail-value handler-tax-value">
              <TaxPills result={internalTaxResult} hideTransfer />
            </strong>
          </div>
        ) : null}
        {showHandlerTax ? (
          <div class="detail-row">
            <HandlerTaxRateLabel />
            <strong class={`detail-value handler-tax-value${props.taxDetails?.status === 'failed' ? ' handler-tax-failed' : ''}`}>
              <TaxPills
                result={props.taxDetails}
                loading={Boolean(props.taxLoading || (routeFiLoading && !props.taxDetails))}
                showEmpty={routeFi}
                pairLabel={unifiedV7Quote && tokenIn && tokenOut
                  ? `${tokenIn.symbol}→${tokenOut.symbol}`
                  : undefined}
              />
            </strong>
          </div>
        ) : null}
        {showAdditionalTokenTax ? (
          <div class="detail-row">
            <AdditionalTokenTaxLabel />
            <strong class="detail-value additional-token-tax-value">
              {visibleAdditionalTokenTaxBps !== undefined
                ? formatPercentFromBps(visibleAdditionalTokenTaxBps)
                : additionalTokenTaxLoading
                  ? <LoadingInline label={t('Checking tax')} />
                  : '--'}
            </strong>
          </div>
        ) : null}
      </>
    ) : undefined;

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
      priceText={priceToken ? <>1 {priceToken.symbol} = {priceValue}</> : routeFiLoading ? <LoadingInline /> : '--'}
      priceRefresh={
        props.priceRefreshIntervalMs && priceToken ? (
          <PriceRefreshProgress key={props.priceRefreshKey ?? 0} intervalMs={props.priceRefreshIntervalMs} />
        ) : undefined
      }
      slippageText={formatPercentFromBps(props.slippageBps)}
      showSlippage={!isNativeWrapQuote}
      slippageAuto={props.slippageAuto}
      slippageAutoFailed={props.slippageAutoFailed}
      slippageAutoLoading={props.slippageAutoLoading}
      expanded={hasExpandedDetails}
      taxRows={taxRows}
      progress={
        progressPercent !== undefined
          ? { label: t('Progress'), text: `${formatDisplayNumber(progressPercent, 2)}%`, percent: progressPercent }
          : undefined
      }
      rows={detailRows}
      route={
        routeFi || hasTradeDetails
          ? {
              label: t('Swap path'),
              content: hasRoutePath || !routeFi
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
                : routeFiLoading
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
