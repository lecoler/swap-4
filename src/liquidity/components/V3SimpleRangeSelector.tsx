import { t } from '../../i18n';
import type { V3RangeMode } from '../v3-simple-add-flow';

interface V3SimpleRangeSelectorProps {
  mode: V3RangeMode;
  recommendedRangePercent: number;
  currentPriceText: string;
  currentPriceLabel?: string;
  rangeLabel: string;
  priceLowerInput?: string;
  priceUpperInput?: string;
  tickLowerInput?: string;
  tickUpperInput?: string;
  recommendedDisabled?: boolean;
  onMode: (mode: V3RangeMode) => void;
  onPriceLowerInput: (value: string) => void;
  onPriceUpperInput: (value: string) => void;
  onTickLowerInput: (value: string) => void;
  onTickUpperInput: (value: string) => void;
}

export function V3SimpleRangeSelector(props: V3SimpleRangeSelectorProps) {
  return (
    <section class="v3-simple-range">
      <div class="v3-simple-section-heading">
        <strong>{t('liquidity.simpleRangeTitle')}</strong>
        <span>{props.rangeLabel}</span>
      </div>
      <div class="v3-simple-current-price">
        <span>{props.currentPriceLabel ?? t('liquidity.currentPrice')}</span>
        <strong>{props.currentPriceText}</strong>
      </div>
      <div class="v3-simple-range-modes" role="group" aria-label={t('liquidity.simpleRangeTitle')}>
        <button
          type="button"
          class={props.mode === 'recommended' ? 'active' : ''}
          disabled={props.recommendedDisabled}
          onClick={() => props.onMode('recommended')}
        >
          {t('liquidity.rangeRecommended')}
        </button>
        <button type="button" class={props.mode === 'full' ? 'active' : ''} onClick={() => props.onMode('full')}>
          {t('liquidity.fullRange')}
        </button>
        <button type="button" class={props.mode === 'manual' ? 'active' : ''} onClick={() => props.onMode('manual')}>
          {t('liquidity.rangeManual')}
        </button>
      </div>
      <p class="v3-simple-range-hint">
        {props.mode === 'recommended'
          ? t('liquidity.rangeRecommendedHint', { percent: props.recommendedRangePercent })
          : props.mode === 'full'
            ? t('liquidity.rangeFullHint')
            : t('liquidity.rangeManualHint')}
      </p>

      {props.mode === 'manual' ? (
        <>
          <div class="liquidity-price-card-grid">
            <label class="liquidity-price-card">
              <span>{t('liquidity.priceLower')}</span>
              <input
                value={props.priceLowerInput}
                inputMode="decimal"
                aria-label={t('liquidity.priceLower')}
                onInput={(event) => props.onPriceLowerInput(event.currentTarget.value)}
              />
            </label>
            <label class="liquidity-price-card">
              <span>{t('liquidity.priceUpper')}</span>
              <input
                value={props.priceUpperInput}
                inputMode="decimal"
                aria-label={t('liquidity.priceUpper')}
                onInput={(event) => props.onPriceUpperInput(event.currentTarget.value)}
              />
            </label>
          </div>
          <details class="liquidity-advanced-range">
            <summary>{t('liquidity.protocolPriceTicks')}</summary>
            <p>{t('liquidity.protocolPriceTicksHint')}</p>
            <div class="liquidity-action-grid">
              <label>
                <span>{t('liquidity.protocolTickLower')}</span>
                <input
                  value={props.tickLowerInput}
                  inputMode="numeric"
                  onInput={(event) => props.onTickLowerInput(event.currentTarget.value)}
                />
              </label>
              <label>
                <span>{t('liquidity.protocolTickUpper')}</span>
                <input
                  value={props.tickUpperInput}
                  inputMode="numeric"
                  onInput={(event) => props.onTickUpperInput(event.currentTarget.value)}
                />
              </label>
            </div>
          </details>
        </>
      ) : null}
    </section>
  );
}
