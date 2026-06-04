import type { PreviewQuote, Token } from '../routefi/types';
import { formatUsdAmount } from '../format/number';
import { useEffect, useState } from 'preact/hooks';
import { unitsToDecimal, trimDecimal } from '../swap/amount';
import { ProtocolSummary } from './ProtocolSummary';
import { RoutePath } from './RoutePath';
import { PriceRefreshProgress } from './PriceRefreshProgress';
import { t } from '../i18n';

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
  onEditSlippage?: () => void;
}

function formatPercentFromBps(bps: number): string {
  const value = bps / 100;
  return `${Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`;
}

function formatUsdTokenPrice(price: number | undefined): string {
  return formatUsdAmount(price);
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
      ? { label: t('swap.maxPayAmount'), value: maxSpent }
      : { label: t('swap.minReceiveAmount'), value: minReceived }
    : undefined;
  const hasExpandedDetails = Boolean(preview);
  const priceToken = priceSide === 'in' ? tokenIn : tokenOut;
  const priceText = priceToken ? formatUsdTokenPrice(props.prices?.[priceToken.address.toLowerCase()]) : '--';

  useEffect(() => {
    setPriceSide('out');
  }, [tokenIn?.address, tokenOut?.address]);

  return (
    <section class="quote-details">
      <div class="detail-list">
        <div class="detail-row">
          <span>{t('swap.price')}</span>
          <strong class="detail-price-value">
            <button
              class="detail-price-button"
              type="button"
              aria-label={t('swap.switchPriceToken')}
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
          <span>{t('swap.slippage')}</span>
          <strong class="detail-value">
            {formatPercentFromBps(props.slippageBps)}
            {props.onEditSlippage ? (
              <button class="detail-edit-button" type="button" aria-label={t('settings.editSlippage')} onClick={props.onEditSlippage}>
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
            {hasExpandedDetails ? <ProtocolSummary preview={preview} /> : null}
            {limitRow ? (
              <div class="detail-row">
                <span>{limitRow.label}</span>
                <strong>{limitRow.value}</strong>
              </div>
            ) : null}
            {hasExpandedDetails ? (
              <div class="detail-row">
                <span>{t('swap.swapPath')}</span>
                <strong>
                  <RoutePath
                    chainId={props.chainId}
                    path={preview?.route?.path}
                    tokenIn={tokenIn}
                    tokenOut={tokenOut}
                    tokens={props.tokens}
                  />
                </strong>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
