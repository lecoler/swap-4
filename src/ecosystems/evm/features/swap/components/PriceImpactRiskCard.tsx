import { formatUsdAmount } from '../../../../../shared/format/number';
import { t } from '../../../../../shared/i18n';
import type { ValuationResult } from '../../../domains/market/usd-valuation';
import {
  formatPriceImpactMagnitudeBps,
  getPriceImpactRiskCardTone,
} from '../../../domains/market/price-impact';
import './price-impact-risk-card.css';

function formatValidUsdAmount(value: number | undefined): string | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  const text = formatUsdAmount(value);
  return text === '--' ? undefined : text;
}

export function PriceImpactRiskCard(props: { valuation?: ValuationResult }) {
  const priceImpactBps = props.valuation?.estimatedImpactBps;
  const tone = getPriceImpactRiskCardTone(priceImpactBps);
  if (!tone) return null;

  const impact = formatPriceImpactMagnitudeBps(priceImpactBps);

  const shortfall = formatValidUsdAmount(props.valuation?.estimatedValueShortfallUsd);
  const amountIn = formatValidUsdAmount(props.valuation?.amountInUsd);
  const amountOut = formatValidUsdAmount(props.valuation?.amountOutUsd);
  const title = tone === 'danger'
    ? t('Extremely high price impact ({{impact}})', { impact })
    : t('High price impact ({{impact}})', { impact });

  return (
    <aside
      class={`price-impact-risk-card price-impact-risk-card-${tone}`}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <div class="price-impact-risk-card-title">
        <svg class="price-impact-risk-card-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3 22 21H2L12 3Zm0 5v6m0 3.5v.1" />
        </svg>
        <strong>{title}</strong>
      </div>
      {shortfall ? (
        <p class="price-impact-risk-card-loss">
          <span>{t('Estimated value shortfall')}</span>{' '}
          <strong>{shortfall}</strong>
        </p>
      ) : (
        <p class="price-impact-risk-card-loss">
          {t('Estimated received value is significantly lower than paid value.')}
        </p>
      )}
      {amountIn && amountOut ? (
        <p class="price-impact-risk-card-comparison">
          {t('Paid value {{input}}, estimated received value {{output}}', {
            input: amountIn,
            output: amountOut,
          })}
        </p>
      ) : null}
    </aside>
  );
}
