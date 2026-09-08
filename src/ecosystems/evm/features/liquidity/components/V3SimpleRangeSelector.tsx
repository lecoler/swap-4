import { t } from '../../../../../shared/i18n';
import { V3_RANGE_PRESET_PERCENTS, type V3RangeMode } from '../v3-simple-add-flow';
import type { V3ManualRangeSource } from '../math/v3-range';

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
  error?: string;
  manualSource?: V3ManualRangeSource;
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
  const sectionTitle = showInitialPriceInput ? t('Initial Price') : t('Set Price Range');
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
              aria-label={t('Switch quote denominator')}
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
            {t('Use Market')}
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
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellcheck={false}
              onInput={(event) => props.onInitialPriceInput?.(event.currentTarget.value)}
            />
            <span>{initialPriceQuoteSymbol}</span>
          </label>
        </div>
      ) : (
        <div class="v3-simple-current-price">
          <span>{props.currentPriceLabel ?? t('Current Price')}</span>
          <strong>{props.currentPriceText}</strong>
        </div>
      )}
      <span class="v3-simple-range-subtitle">{t('Price Range')}</span>
      <div class="v3-simple-range-modes" role="group" aria-label={t('Set Price Range')}>
        {recommendedRangePercents.map((percent) => (
          <button
            key={percent}
            type="button"
            class={props.mode === 'recommended' && props.recommendedRangePercent === percent ? 'active' : ''}
            disabled={recommendedEntryDisabled}
            aria-pressed={props.mode === 'recommended' && props.recommendedRangePercent === percent}
            onClick={() => props.onMode('recommended', percent)}
          >
            {percent}%
          </button>
        ))}
        <button
          type="button"
          class={props.mode === 'full' ? 'active' : ''}
          disabled={props.rangeControlsDisabled}
          aria-pressed={props.mode === 'full'}
          onClick={() => props.onMode('full')}
        >
          {t('Full Range')}
        </button>
        <label
          class={`v3-simple-range-custom${isCustomRecommended ? ' active' : ''}${recommendedEntryDisabled ? ' disabled' : ''}`}
          data-active={isCustomRecommended ? 'true' : 'false'}
        >
          <span>{t('Custom')}</span>
          <input
            value={props.customRangePercentInput}
            inputMode="decimal"
            aria-label={t('Custom percentage')}
            disabled={recommendedEntryDisabled}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellcheck={false}
            onInput={(event) => props.onCustomRangePercentInput?.(event.currentTarget.value)}
          />
          <span>%</span>
        </label>
        <button
          type="button"
          class={props.mode === 'manual' ? 'active' : ''}
          disabled={props.rangeControlsDisabled}
          aria-pressed={props.mode === 'manual'}
          onClick={() => props.onMode('manual')}
        >
          {t('Manual')}
        </button>
      </div>
      <p class="v3-simple-range-hint">
        {props.mode === 'recommended'
          ? t('The app sets a range {{percent}}% around the current price.', { percent: props.recommendedRangePercent })
          : props.mode === 'full'
            ? t('Full range is simpler, but capital efficiency is lower.')
            : t('Manual range is for users familiar with V3 concentrated liquidity.')}
      </p>
      {props.error ? <p id="v3-range-error" class="error" role="alert">{props.error}</p> : null}

      {props.mode === 'manual' ? (
        <>
          <div class="liquidity-price-card-grid">
            <label class="liquidity-price-card">
              <span>{t('Min Price')}</span>
              <input
                value={props.priceLowerInput}
                inputMode="decimal"
                aria-label={t('Min Price')}
                disabled={props.rangeControlsDisabled}
                aria-invalid={Boolean(props.error && props.manualSource !== 'ticks')}
                aria-describedby={props.error ? 'v3-range-error' : undefined}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellcheck={false}
                onInput={(event) => props.onPriceLowerInput(event.currentTarget.value)}
              />
            </label>
            <label class="liquidity-price-card">
              <span>{t('Max Price')}</span>
              <input
                value={props.priceUpperInput}
                inputMode="decimal"
                aria-label={t('Max Price')}
                disabled={props.rangeControlsDisabled}
                aria-invalid={Boolean(props.error && props.manualSource !== 'ticks')}
                aria-describedby={props.error ? 'v3-range-error' : undefined}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellcheck={false}
                onInput={(event) => props.onPriceUpperInput(event.currentTarget.value)}
              />
            </label>
          </div>
          <details class="liquidity-advanced-range">
            <summary>{t('Protocol Price Ticks')}</summary>
            <p>{t('Ticks are V3 protocol price grid numbers. The app converts your price inputs automatically, so most users do not need to edit them.')}</p>
            <div class="liquidity-action-grid">
              <label>
                <span>{t('Lower Grid')}</span>
                <input
                  value={props.tickLowerInput}
                  disabled={props.rangeControlsDisabled}
                  aria-invalid={Boolean(props.error && props.manualSource === 'ticks')}
                  aria-describedby={props.error ? 'v3-range-error' : undefined}
                  inputMode="numeric"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellcheck={false}
                  onInput={(event) => props.onTickLowerInput(event.currentTarget.value)}
                />
              </label>
              <label>
                <span>{t('Upper Grid')}</span>
                <input
                  value={props.tickUpperInput}
                  disabled={props.rangeControlsDisabled}
                  aria-invalid={Boolean(props.error && props.manualSource === 'ticks')}
                  aria-describedby={props.error ? 'v3-range-error' : undefined}
                  inputMode="numeric"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellcheck={false}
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
