import { t } from '../../../shared/i18n';
import { V3_RANGE_PRESET_PERCENTS, type V3RangeMode } from '../v3-simple-add-flow';

interface V3SimpleRangeSelectorProps {
  mode: V3RangeMode;
  recommendedRangePercent: number;
  currentPriceText: string;
  currentPriceLabel?: string;
  rangeLabel: string;
  recommendedRangePercents?: readonly number[];
  customRangePercentInput?: string;
  initialPriceLabel?: string;
  initialPriceNotice?: string;
  initialPriceInput?: string;
  initialPriceBaseSymbol?: string;
  initialPriceQuoteSymbol?: string;
  initialPriceInverted?: boolean;
  canUseMarketInitialPrice?: boolean;
  priceLowerInput?: string;
  priceUpperInput?: string;
  tickLowerInput?: string;
  tickUpperInput?: string;
  recommendedDisabled?: boolean;
  rangeControlsDisabled?: boolean;
  onMode: (mode: V3RangeMode, recommendedRangePercent?: number) => void;
  onCustomRangePercentInput?: (value: string) => void;
  onInitialPriceInput?: (value: string) => void;
  onInitialPriceDirectionToggle?: () => void;
  onUseMarketInitialPrice?: () => void;
  onPriceLowerInput: (value: string) => void;
  onPriceUpperInput: (value: string) => void;
  onTickLowerInput: (value: string) => void;
  onTickUpperInput: (value: string) => void;
}

export function V3SimpleRangeSelector(props: V3SimpleRangeSelectorProps) {
  const recommendedRangePercents = props.recommendedRangePercents?.length ? props.recommendedRangePercents : V3_RANGE_PRESET_PERCENTS;
  const isPresetRecommended = recommendedRangePercents.some((percent) => percent === props.recommendedRangePercent);
  const isCustomRecommended = props.mode === 'recommended' && !isPresetRecommended;
  const showInitialPriceInput = Boolean(props.initialPriceLabel && props.onInitialPriceInput);
  const sectionTitle = showInitialPriceInput ? t('liquidity.initialPriceReference') : t('liquidity.simpleRangeTitle');
  const initialPriceBaseSymbol = props.initialPriceBaseSymbol ?? '';
  const initialPriceQuoteSymbol = props.initialPriceQuoteSymbol ?? '';
  const recommendedEntryDisabled = Boolean(props.recommendedDisabled || props.rangeControlsDisabled);
  const showMarketPriceButton = showInitialPriceInput && (props.canUseMarketInitialPrice !== undefined || Boolean(props.onUseMarketInitialPrice));

  return (
    <section class="v3-simple-range">
      {props.initialPriceNotice ? <p class="v3-simple-range-notice">{props.initialPriceNotice}</p> : null}
      <div class="v3-simple-section-heading">
        <div class="v3-simple-section-title">
          <strong>{sectionTitle}</strong>
          {showInitialPriceInput && props.onInitialPriceDirectionToggle ? (
            <button
              class="v3-simple-price-direction-button"
              type="button"
              aria-label={t('liquidity.toggleQuoteDenominator')}
              aria-pressed={props.initialPriceInverted}
              onClick={() => props.onInitialPriceDirectionToggle?.()}
            >
              {/* 汇率分母只切换显示方向，底层仍保持协议 token0/token1 顺序。 */}
              <span aria-hidden="true">⇄</span>
            </button>
          ) : null}
        </div>
        {showMarketPriceButton ? (
          <button
            class="liquidity-market-price-button"
            type="button"
            disabled={!props.canUseMarketInitialPrice || !props.onUseMarketInitialPrice}
            onClick={() => props.onUseMarketInitialPrice?.()}
          >
            {t('liquidity.useMarketPrice')}
          </button>
        ) : null}
      </div>
      {showInitialPriceInput ? (
        <div class="v3-simple-initial-price">
          {/* 初始价格以固定兑换比例展示，避免用户把它误解为价格范围输入。 */}
          <label class="v3-simple-initial-price-row">
            <span>{`1 ${initialPriceBaseSymbol} =`}</span>
            <input
              value={props.initialPriceInput}
              inputMode="decimal"
              aria-label={props.initialPriceLabel}
              onInput={(event) => props.onInitialPriceInput?.(event.currentTarget.value)}
            />
            <span>{initialPriceQuoteSymbol}</span>
          </label>
        </div>
      ) : (
        <div class="v3-simple-current-price">
          <span>{props.currentPriceLabel ?? t('liquidity.currentPrice')}</span>
          <strong>{props.currentPriceText}</strong>
        </div>
      )}
      <span class="v3-simple-range-subtitle">{t('liquidity.priceRangeSubtitle')}</span>
      <div class="v3-simple-range-modes" role="group" aria-label={t('liquidity.simpleRangeTitle')}>
        {recommendedRangePercents.map((percent) => (
          <button
            key={percent}
            type="button"
            class={props.mode === 'recommended' && props.recommendedRangePercent === percent ? 'active' : ''}
            disabled={recommendedEntryDisabled}
            onClick={() => props.onMode('recommended', percent)}
          >
            {percent}%
          </button>
        ))}
        <button
          type="button"
          class={props.mode === 'full' ? 'active' : ''}
          disabled={props.rangeControlsDisabled}
          onClick={() => props.onMode('full')}
        >
          {t('liquidity.fullRange')}
        </button>
        <label class={`v3-simple-range-custom${isCustomRecommended ? ' active' : ''}${recommendedEntryDisabled ? ' disabled' : ''}`}>
          <span>{t('liquidity.rangeCustomPercent')}</span>
          <input
            value={props.customRangePercentInput}
            inputMode="decimal"
            aria-label={t('liquidity.rangeCustomPercentInput')}
            disabled={recommendedEntryDisabled}
            onInput={(event) => props.onCustomRangePercentInput?.(event.currentTarget.value)}
          />
          <span>%</span>
        </label>
        <button
          type="button"
          class={props.mode === 'manual' ? 'active' : ''}
          disabled={props.rangeControlsDisabled}
          onClick={() => props.onMode('manual')}
        >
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
