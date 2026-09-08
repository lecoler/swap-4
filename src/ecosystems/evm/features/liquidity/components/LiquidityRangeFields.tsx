import type { ComponentChildren } from 'preact';

import { SelectControl } from '../../../../../shared/components/SelectControl';

import { formatDisplayNumber } from '../../../../../shared/format/number';
import { t } from '../../../../../shared/i18n';
import type { Token } from '../../../domains/trading/types';

import type { LiquidityV3AddMode } from '../types';
import type { V3RangeMode } from '../v3-simple-add-flow';
import { V3SimpleRangeSelector } from './V3SimpleRangeSelector';
import type { V3ManualRangeSource } from '../math/v3-range';

interface V3IncreasePositionSummary {
  feeLabel?: string;
  tickLower?: number;
  tickUpper?: number;
}

export interface LiquidityRangeFieldsProps {
  canBuildClRangeAction?: boolean;
  initialPriceTokens?: { token0: Token; token1: Token; };
  initialPriceInput?: string;
  onInitialPriceInput: (value: string) => void;
  canUseMarketInitialPrice?: boolean;
  onUseMarketInitialPrice?: () => void;
  canBuildV3Action?: boolean;
  v3AddMode?: LiquidityV3AddMode;
  onV3AddMode?: (mode: LiquidityV3AddMode) => void;
  selectedPositionId?: string;
  v3PositionIds?: string[];
  onSelectedPositionId?: (value: string) => void;
  v3IncreasePositionSummary?: V3IncreasePositionSummary;
  v3RangeMode?: V3RangeMode;
  v3RecommendedRangePercent?: number;
  v3RecommendedRangePercents?: readonly number[];
  v3CustomRangePercentInput?: string;
  v3RecommendedDisabled?: boolean;
  v3RangeCurrentPrice?: number;
  v3RangeCurrentPriceLabel?: string;
  priceRangeLabel?: string;
  initialPriceInverted?: boolean;
  v3RangeControlsDisabled?: boolean;
  v3RangeError?: string;
  v3ManualRangeSource?: V3ManualRangeSource;
  priceLowerInput?: string;
  priceUpperInput?: string;
  tickLowerInput?: string;
  tickUpperInput?: string;
  onV3RangeMode?: (mode: V3RangeMode, recommendedRangePercent?: number) => void;
  onV3CustomRangePercentInput?: (value: string) => void;
  onInitialPriceDirectionToggle?: () => void;
  onPriceLowerInput: (value: string) => void;
  onPriceUpperInput: (value: string) => void;
  onTickLowerInput: (value: string) => void;
  onTickUpperInput: (value: string) => void;
  autoBudgetInput?: string;
  onAutoBudgetInput?: (value: string) => void;
  canUseAutoBudget?: boolean;
  children?: ComponentChildren;
}

export function LiquidityRangeFields(props: LiquidityRangeFieldsProps) {
  const useV3InitialRatioCopy = Boolean(props.initialPriceTokens && props.canBuildV3Action);
  const initialPriceDisplayTokens =
    props.initialPriceTokens && useV3InitialRatioCopy && props.initialPriceInverted
      ? { token0: props.initialPriceTokens.token1, token1: props.initialPriceTokens.token0 }
      : props.initialPriceTokens;
  const initialPriceLabel = initialPriceDisplayTokens
    ? useV3InitialRatioCopy
      ? `${t('Initial Price')}（1 ${initialPriceDisplayTokens.token0.symbol} = ? ${initialPriceDisplayTokens.token1.symbol}）`
      : t('Starting Price (1 {{token0}} = ? {{token1}})', {
        token0: initialPriceDisplayTokens.token0.symbol,
        token1: initialPriceDisplayTokens.token1.symbol,
      })
    : '';
  const autoBudgetHasValue = Boolean(props.autoBudgetInput?.trim());
  const autoBudgetDisabled = !props.canUseAutoBudget || !props.onAutoBudgetInput;
  const showAutoBudgetModule = Boolean(props.canUseAutoBudget && props.onAutoBudgetInput);
  const showV3AddModeSwitch = Boolean(props.canBuildV3Action && props.v3PositionIds?.length);
  const isV3IncreaseMode = Boolean(props.canBuildV3Action && props.v3AddMode === 'increase');
  return props.canBuildClRangeAction ? (
    <>
      {props.initialPriceTokens && !useV3InitialRatioCopy ? (
        <div class={`liquidity-initial-price-field${useV3InitialRatioCopy ? ' simple-initial-ratio' : ''}`}>
          <label class="liquidity-percent-field">
            <span>{initialPriceLabel}</span>
            <input
              value={props.initialPriceInput}
              aria-label={initialPriceLabel}
              inputMode="decimal"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellcheck={false}
              onInput={(event) => props.onInitialPriceInput(event.currentTarget.value)}
            />
          </label>
          <button
            class={`liquidity-market-price-button${useV3InitialRatioCopy ? ' mini' : ''}`}
            type="button"
            disabled={!props.canUseMarketInitialPrice || !props.onUseMarketInitialPrice}
            onClick={() => props.onUseMarketInitialPrice?.()}
          >
            {t('Use Market')}
          </button>
        </div>
      ) : null}
      {props.canBuildClRangeAction ? (
        <>
          {props.canBuildV3Action ? (
            <>
              {showV3AddModeSwitch ? (
                <div class="v3-add-mode-switch" role="group" aria-label={t('V3 add mode')}>
                  <button
                    type="button"
                    class={props.v3AddMode !== 'increase' ? 'active' : ''}
                    aria-pressed={props.v3AddMode !== 'increase'}
                    onClick={() => props.onV3AddMode?.('mint')}
                  >
                    {t('New position')}
                  </button>
                  <button
                    type="button"
                    class={props.v3AddMode === 'increase' ? 'active' : ''}
                    aria-pressed={props.v3AddMode === 'increase'}
                    onClick={() => props.onV3AddMode?.('increase')}
                  >
                    {t('Add to existing')}
                  </button>
                </div>
              ) : null}
              <div class="liquidity-simple-add-layout">
                <div class="liquidity-simple-range-column">
                  {isV3IncreaseMode ? (
                    // 追加已有 V3 仓位时，价格区间由 NFT 固定，前端只展示不允许编辑。
                    <section class="v3-increase-position-card w-stack">
                      <div class="v3-simple-section-heading">
                        <div class="v3-simple-section-title">
                          <span>{t('Add to position')}</span>
                          <strong>{props.selectedPositionId ? `#${props.selectedPositionId}` : '--'}</strong>
                        </div>
                      </div>
                      {props.v3PositionIds?.length ? (
                        <SelectControl
                          ariaLabel={t('Position')}
                          value={props.selectedPositionId ?? ''}
                          onChange={(value) => props.onSelectedPositionId?.(value)}
                          options={props.v3PositionIds.map((id) => ({ value: id, label: `#${id}` }))}
                        />
                      ) : null}
                      <div class="v3-increase-position-grid">
                        <span>{t('Fee Tier')}</span>
                        <strong>{props.v3IncreasePositionSummary?.feeLabel ?? '--'}</strong>
                        <span>{t('Lower Grid')}</span>
                        <strong>{props.v3IncreasePositionSummary?.tickLower ?? '--'}</strong>
                        <span>{t('Upper Grid')}</span>
                        <strong>{props.v3IncreasePositionSummary?.tickUpper ?? '--'}</strong>
                      </div>
                    </section>
                  ) : (
                    <V3SimpleRangeSelector
                      mode={props.v3RangeMode ?? 'full'}
                      recommendedRangePercent={props.v3RecommendedRangePercent ?? 50}
                      recommendedRangePercents={props.v3RecommendedRangePercents}
                      customRangePercentInput={props.v3CustomRangePercentInput}
                      recommendedDisabled={props.v3RecommendedDisabled}
                      currentPriceText={formatRangePrice(props.v3RangeCurrentPrice)}
                      currentPriceLabel={props.v3RangeCurrentPriceLabel}
                      rangeLabel={props.priceRangeLabel ?? t('Price Range')}
                      initialPriceLabel={props.initialPriceTokens ? initialPriceLabel : undefined}
                      initialPriceNotice={useV3InitialRatioCopy ? t('This V3 pool has not been created yet.') : undefined}
                      initialPriceInput={props.initialPriceInput}
                      initialPriceBaseSymbol={initialPriceDisplayTokens?.token0.symbol}
                      initialPriceQuoteSymbol={initialPriceDisplayTokens?.token1.symbol}
                      initialPriceInverted={props.initialPriceInverted}
                      canUseMarketInitialPrice={props.canUseMarketInitialPrice}
                      rangeControlsDisabled={props.v3RangeControlsDisabled}
                      error={props.v3RangeError}
                      manualSource={props.v3ManualRangeSource}
                      priceLowerInput={props.priceLowerInput}
                      priceUpperInput={props.priceUpperInput}
                      tickLowerInput={props.tickLowerInput}
                      tickUpperInput={props.tickUpperInput}
                      onMode={(mode, recommendedRangePercent) => props.onV3RangeMode?.(mode, recommendedRangePercent)}
                      onCustomRangePercentInput={(value) => props.onV3CustomRangePercentInput?.(value)}
                      onInitialPriceInput={(value) => props.onInitialPriceInput(value)}
                      onInitialPriceDirectionToggle={useV3InitialRatioCopy ? props.onInitialPriceDirectionToggle : undefined}
                      onUseMarketInitialPrice={props.onUseMarketInitialPrice}
                      onPriceLowerInput={props.onPriceLowerInput}
                      onPriceUpperInput={props.onPriceUpperInput}
                      onTickLowerInput={props.onTickLowerInput}
                      onTickUpperInput={props.onTickUpperInput}
                    />
                  )}
                </div>
                <div class="liquidity-simple-deposit-column">
                  <span class="liquidity-simple-deposit-title">{t('Enter Amount')}</span>
                  {showAutoBudgetModule ? (
                    <label class="liquidity-auto-budget-field liquidity-total-budget-field">
                      <span>{t('Total deposit')}</span>
                      <div class={`liquidity-budget-input-shell${autoBudgetHasValue ? '' : ' empty'}${autoBudgetDisabled ? ' disabled' : ''}`}>
                        {/* 美元单位固定作为输入框前缀，标题只保留业务含义。 */}
                        <span class="liquidity-budget-prefix">$</span>
                        <input
                          value={props.autoBudgetInput}
                          inputMode="decimal"
                          disabled={autoBudgetDisabled}
                          placeholder="0"
                          aria-label={t('Total deposit')}
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="off"
                          spellcheck={false}
                          onInput={(event) => props.onAutoBudgetInput?.(event.currentTarget.value)}
                        />
                      </div>
                    </label>
                  ) : null}
                  {props.children}
                </div>
              </div>
            </>
          ) : (
            <>
              <p class="liquidity-action-hint w-hint">{t('Full range is used by default. You can enter a price range or a custom tick range aligned to tickSpacing.')}</p>
              <div class="liquidity-action-grid">
                <label>
                  <span>{t('Lower Tick')}</span>
                  <input
                    value={props.tickLowerInput}
                    inputMode="numeric"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellcheck={false}
                    onInput={(event) => props.onTickLowerInput(event.currentTarget.value)}
                  />
                </label>
                <label>
                  <span>{t('Upper Tick')}</span>
                  <input
                    value={props.tickUpperInput}
                    inputMode="numeric"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellcheck={false}
                    onInput={(event) => props.onTickUpperInput(event.currentTarget.value)}
                  />
                </label>
              </div>
            </>
          )}
        </>
      ) : null}
    </>
  ) : null;
}

function formatRangePrice(value: number | undefined): string {
  if (!value || !Number.isFinite(value)) return '--';
  return formatDisplayNumber(value) ?? '--';
}
