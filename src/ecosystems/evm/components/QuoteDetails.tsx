import type { PreviewQuote, Token } from '../domains/routefi/types';
import type { InternalQuoteDetails, QuoteResult } from '../domains/quotes/quote-source';
import type { HandlerTaxResult } from '../domains/handler/handler-tax';
import { formatDisplayNumber, formatUsdAmount } from '../../../shared/format/number';
import { useEffect, useState } from 'preact/hooks';
import { unitsToDecimal, trimDecimal } from '../../../shared/amount';
import { ProtocolSummary } from './ProtocolSummary';
import { RoutePath } from './RoutePath';
import { PriceRefreshProgress } from './PriceRefreshProgress';
import { LoadingInline } from './LoadingInline';
import { Tooltip } from './Tooltip';
import { HelpCircleIcon } from './HelpCircleIcon';
import { t } from '../../../shared/i18n';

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

function buildInternalTaxResult(value: string | undefined): HandlerTaxResult | undefined {
  const rateBps = parseTaxRateTextBps(value);
  if (rateBps === null) return undefined;
  return {
    status: 'success',
    buyTaxBps: rateBps,
    sellTaxBps: rateBps,
    transferTaxBps: 0,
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

function TaxPills(props: { result?: HandlerTaxResult | null; loading?: boolean }) {
  if (props.loading && !props.result) return <LoadingInline label={t('Checking tax')} />;
  if (!props.result) return null;
  return (
    <span class={`tax-pill-row${props.result.status === 'failed' ? ' tax-pill-row-failed' : ''}`}>
      {props.loading ? <LoadingInline label={t('Checking tax')} /> : null}
      <TaxPill kind="buy" label={t('Buy')} value={formatOptionalTaxBps(props.result.buyTaxBps)} />
      <TaxPill kind="sell" label={t('Sell')} value={formatOptionalTaxBps(props.result.sellTaxBps)} />
      <TaxPill kind="transfer" label={t('Transfer')} value={formatOptionalTaxBps(props.result.transferTaxBps)} />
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

function RouteDetailsIcon() {
  return (
    <svg class="route-details-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="6" />
      <path d="m16 16 4 4" />
    </svg>
  );
}

export function QuoteDetails(props: QuoteDetailsProps) {
  const { preview, tokenIn, tokenOut } = props;
  const [priceSide, setPriceSide] = useState<'in' | 'out'>('out');
  const minReceived =
    preview?.amountOutMin && tokenOut
      ? `${trimDecimal(unitsToDecimal(preview.amountOutMin, tokenOut.decimals))} ${tokenOut.symbol}`
      : '--';
  const maxSpent =
    preview?.maxAmountIn && tokenIn
      ? `${trimDecimal(unitsToDecimal(preview.maxAmountIn, tokenIn.decimals))} ${tokenIn.symbol}`
      : '--';
  const limitRow = preview
    ? preview.quoteSide === 'EXACT_OUTPUT'
      ? { label: t('Maximum paid'), value: maxSpent }
      : { label: t('Minimum received'), value: minReceived }
    : undefined;
  const showHandlerTax = Boolean(props.taxLoading || props.taxDetails);
  const internalTaxResult = !showHandlerTax ? buildInternalTaxResult(props.internalDetails?.taxRateText) : undefined;
  const hasTradeDetails = Boolean(preview || props.internalDetails);
  const hasExpandedDetails = hasTradeDetails || showHandlerTax || Boolean(internalTaxResult);
  // 路径本身能承载每跳协议时，隐藏独立 DEX 类型行，避免重复信息。
  const routePathHasProtocolBadges = Boolean(preview?.route?.protocols?.length && preview?.route?.path?.length);
  const isNativeWrapQuote = props.quoteResult?.sourceId === 'native-wrap' || preview?.source === 'native-wrap';
  const showProtocolSummary = hasExpandedDetails && !routePathHasProtocolBadges && !isNativeWrapQuote;
  const routePathProtocols = routePathHasProtocolBadges ? preview?.route?.protocols : undefined;
  const priceToken = priceSide === 'in' ? tokenIn : tokenOut;
  const usdPriceText = priceToken ? formatUsdTokenPrice(props.prices?.[priceToken.address.toLowerCase()]) : undefined;
  const priceText =
    usdPriceText ?? formatQuoteRatePrice(props.quoteResult, priceSide, tokenIn, tokenOut) ?? '--';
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

  useEffect(() => {
    setPriceSide('out');
  }, [tokenIn?.address, tokenOut?.address]);

  return (
    <section class="quote-details">
      <div class="detail-list">
        <div class="detail-row">
          <span>{t('Price')}</span>
          <strong class="detail-price-value">
            <button
              class="detail-price-button"
              type="button"
              aria-label={t('Switch price token')}
              onClick={() => setPriceSide((side) => (side === 'out' ? 'in' : 'out'))}
            >
              <span>{priceToken ? `1 ${priceToken.symbol} = ${priceText}` : '--'}</span>
            </button>
            {props.priceRefreshIntervalMs && priceToken ? (
              <PriceRefreshProgress key={props.priceRefreshKey ?? 0} intervalMs={props.priceRefreshIntervalMs} />
            ) : null}
          </strong>
        </div>
        <div class="detail-row">
          <span>{t('Slippage')}</span>
          <strong class="detail-value">
            {formatPercentFromBps(props.slippageBps)}
            {props.slippageAuto ? <span class="detail-auto-mode">{t('(Auto)')}</span> : null}
            {props.onEditSlippage ? (
              <button class="detail-edit-button" type="button" aria-label={t('Edit max slippage')} onClick={props.onEditSlippage}>
                <svg class="detail-edit-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z" />
                  <path d="M14 7l3 3" />
                </svg>
              </button>
            ) : null}
          </strong>
        </div>
        <div class={`quote-details-extra${hasExpandedDetails ? ' expanded' : ''}`} aria-hidden={!hasExpandedDetails}>
          <div class="quote-details-extra-inner">
            {showProtocolSummary ? (
              <ProtocolSummary preview={preview} quoteResult={props.quoteResult} />
            ) : null}
            {internalTaxResult ? (
              <div class="detail-row">
                <span>{t('Tax')}</span>
                <strong class="detail-value handler-tax-value">
                  <TaxPills result={internalTaxResult} />
                </strong>
              </div>
            ) : null}
            {showHandlerTax ? (
              <div class="detail-row">
                <HandlerTaxRateLabel />
                <strong class={`detail-value handler-tax-value${props.taxDetails?.status === 'failed' ? ' handler-tax-failed' : ''}`}>
                  <TaxPills result={props.taxDetails} loading={props.taxLoading} />
                </strong>
              </div>
            ) : null}
            {progressPercent !== undefined ? (
              <div class="internal-progress-row">
                <div class="detail-row">
                  <span>{t('Progress')}</span>
                  <strong>{formatDisplayNumber(progressPercent, 2)}%</strong>
                </div>
                <div class="internal-progress-track" aria-hidden="true">
                  <span style={{ width: `${progressPercent}%` }} />
                </div>
              </div>
            ) : null}
            {availableText ? (
              <div class="detail-row">
                <span>{t('Available for sale')}</span>
                <strong>{availableText}</strong>
              </div>
            ) : null}
            {raisedText ? (
              <div class="detail-row">
                <span>{t('Raised amount')}</span>
                <strong>{saleRaisedText ? `${raisedText} / ${saleRaisedText}` : raisedText}</strong>
              </div>
            ) : null}
            {limitRow ? (
              <div class="detail-row">
                <span>{limitRow.label}</span>
                <strong>{limitRow.value}</strong>
              </div>
            ) : null}
            {hasTradeDetails ? (
              <div class="detail-row">
                <span>{t('Swap path')}</span>
                <strong class="detail-route-value">
                  <RoutePath
                    chainId={props.chainId}
                    path={preview?.route?.path}
                    protocols={routePathProtocols}
                    tokenIn={tokenIn}
                    tokenOut={tokenOut}
                    tokens={props.tokens}
                  />
                  {showRouteDetails ? (
                    <button
                      class="route-details-button"
                      type="button"
                      aria-label={t('Details')}
                      title={t('Details')}
                      onClick={props.onOpenRouteDetails}
                    >
                      <RouteDetailsIcon />
                    </button>
                  ) : null}
                </strong>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
