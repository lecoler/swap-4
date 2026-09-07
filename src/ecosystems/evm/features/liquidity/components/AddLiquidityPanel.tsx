import { AmountBox } from '../../../components/AmountBox';
import { BrandLoader } from '../../../../../shared/components/BrandLoader';
import { Button } from '../../../../../shared/components/Button';
import { ErrorBanner } from '../../../../../shared/components/ErrorBanner';
import { SelectControl } from '../../../../../shared/components/SelectControl';
import { SettingsIcon } from '../../../../../shared/components/SettingsIcon';
import { formatDisplayNumber } from '../../../../../shared/format/number';
import { t } from '../../../../../shared/i18n';
import type { Token } from '../../../domains/trading/types';
import type { TokenBalanceActionView } from '../../../../../shared/components/swap/types';
import type { LiquidityDexType, LiquidityV3AddMode } from '../types';
import type { V3RangeMode } from '../v3-simple-add-flow';
import { V3SimpleRangeSelector } from './V3SimpleRangeSelector';

interface AddLiquidityButtonState {
  disabled: boolean;
  label: string;
}

interface V3IncreasePositionSummary {
  feeLabel?: string;
  tickLower?: number;
  tickUpper?: number;
}

interface AddLiquidityPanelProps {
  tokenA?: Token;
  tokenB?: Token;
  dexType?: LiquidityDexType | '';
  poolLoading?: boolean;
  poolError?: string;
  canBuildClRangeAction?: boolean;
  canBuildV3Action?: boolean;
  initialPriceTokens?: { token0: Token; token1: Token };
  initialPriceInput?: string;
  initialPriceInverted?: boolean;
  canUseMarketInitialPrice?: boolean;
  priceRangeLabel?: string;
  priceLowerInput?: string;
  priceUpperInput?: string;
  v3RangeCurrentPrice?: number;
  v3RangeCurrentPriceLabel?: string;
  v3RangeMode?: V3RangeMode;
  v3RecommendedRangePercent?: number;
  v3RecommendedRangePercents?: readonly number[];
  v3CustomRangePercentInput?: string;
  v3RecommendedDisabled?: boolean;
  v3RangeControlsDisabled?: boolean;
  v3AddMode?: LiquidityV3AddMode;
  v3PositionIds?: string[];
  selectedPositionId?: string;
  v3IncreasePositionSummary?: V3IncreasePositionSummary;
  autoBudgetInput?: string;
  canUseAutoBudget?: boolean;
  autoBudgetDisabledReason?: string;
  tickLowerInput?: string;
  tickUpperInput?: string;
  amountA: string;
  amountB: string;
  tokenABalance?: string;
  tokenBBalance?: string;
  tokenABalanceAction?: TokenBalanceActionView;
  tokenBBalanceAction?: TokenBalanceActionView;
  amountAUsd?: number;
  amountBUsd?: number;
  v2InitialPriceAtoB?: string;
  v2InitialPriceBtoA?: string;
  tokenSelectionDisabled?: boolean;
  buttonState: AddLiquidityButtonState;
  liquiditySubmitting?: boolean;
  actionError?: string;
  slippageText: string;
  slippageHighRisk?: boolean;
  onAmountA: (value: string) => void;
  onAmountB: (value: string) => void;
  onAmountAInputIssue?: (invalid: boolean) => void;
  onAmountBInputIssue?: (invalid: boolean) => void;
  onSelectTokenA: () => void;
  onSelectTokenB: () => void;
  onQuickTokenA: (percent: number) => void;
  onQuickTokenB: (percent: number) => void;
  onInitialPriceInput: (value: string) => void;
  onInitialPriceDirectionToggle?: () => void;
  onUseMarketInitialPrice?: () => void;
  onAutoBudgetInput?: (value: string) => void;
  onV3AddMode?: (mode: LiquidityV3AddMode) => void;
  onSelectedPositionId?: (value: string) => void;
  onPriceLowerInput: (value: string) => void;
  onPriceUpperInput: (value: string) => void;
  onV3RangeMode?: (mode: V3RangeMode, recommendedRangePercent?: number) => void;
  onV3CustomRangePercentInput?: (value: string) => void;
  onTickLowerInput: (value: string) => void;
  onTickUpperInput: (value: string) => void;
  onSubmit: () => void;
  onEditSlippage: () => void;
}

export function AddLiquidityPanel(props: AddLiquidityPanelProps) {
  const hasPairInput = Boolean(props.tokenA && props.tokenB && props.dexType);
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
  const slippageEntry = (
    <button
      class={`liquidity-slippage-entry${props.slippageHighRisk ? ' high-risk' : ''}`}
      type="button"
      aria-label={`${t('Edit max slippage')}: ${props.slippageText}`}
      onClick={props.onEditSlippage}
    >
      <span>{t('Max slippage')}</span>
      <span class="liquidity-slippage-entry-value">
        <strong>{props.slippageText}</strong>
        <SettingsIcon />
      </span>
    </button>
  );
  const amountBoxes = props.tokenA && props.tokenB ? (
    <div class="liquidity-amount-stack w-stack">
      <AmountBox
        label={props.tokenA.symbol}
        name="liquidity-token-a-amount"
        amount={props.amountA}
        token={props.tokenA}
        balance={props.tokenABalance}
        balanceAction={props.tokenABalanceAction}
        usd={props.amountAUsd}
        tokenSelectionDisabled={props.tokenSelectionDisabled}
        onAmount={props.onAmountA}
        onIssue={props.onAmountAInputIssue}
        onToken={props.onSelectTokenA}
        onQuick={props.onQuickTokenA}
      />
      <AmountBox
        label={props.tokenB.symbol}
        name="liquidity-token-b-amount"
        amount={props.amountB}
        token={props.tokenB}
        balance={props.tokenBBalance}
        balanceAction={props.tokenBBalanceAction}
        usd={props.amountBUsd}
        tokenSelectionDisabled={props.tokenSelectionDisabled}
        onAmount={props.onAmountB}
        onIssue={props.onAmountBInputIssue}
        onToken={props.onSelectTokenB}
        onQuick={props.onQuickTokenB}
      />
    </div>
  ) : null;

  return (
    <div class="liquidity-action-card liquidity-action-page w-card-muted w-stack">
      {hasPairInput && props.tokenA && props.tokenB ? (
        <div class="liquidity-action-section w-stack">
          {props.poolLoading ? (
            <div class="liquidity-status-line brand-loader-slot">
              <BrandLoader size={36} ariaLabel={t('Checking pair')} />
            </div>
          ) : props.poolError ? (
            <p class="liquidity-action-hint w-hint">{props.poolError}</p>
          ) : null}
          {props.canBuildClRangeAction ? (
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
                          {amountBoxes}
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
          ) : null}
          {props.canBuildV3Action ? null : amountBoxes}
          {props.tokenA && props.tokenB && props.v2InitialPriceAtoB && props.v2InitialPriceBtoA ? (
            <div class="liquidity-initial-price-preview">
              <span class="liquidity-initial-price-title">{t('Initial price')}</span>
              <div class="liquidity-initial-price-row">
                <span>{t('1 {{base}} =', { base: props.tokenA.symbol })}</span>
                <strong>{`${props.v2InitialPriceAtoB} ${props.tokenB.symbol}`}</strong>
              </div>
              <div class="liquidity-initial-price-row">
                <span>{t('1 {{base}} =', { base: props.tokenB.symbol })}</span>
                <strong>{`${props.v2InitialPriceBtoA} ${props.tokenA.symbol}`}</strong>
              </div>
            </div>
          ) : null}
          {props.canBuildV3Action && props.tokenA && props.tokenB ? (
            <div class="liquidity-split-summary">
              <span>{t('Estimated use')}</span>
              <strong>{formatSplitSummary(props)}</strong>
            </div>
          ) : null}
          {slippageEntry}
          <Button
            variant="primary"
            block
            disabled={props.buttonState.disabled}
            loading={props.liquiditySubmitting}
            onClick={props.onSubmit}
          >
            {props.buttonState.label}
          </Button>
        </div>
      ) : (
        <div class="liquidity-action-section w-stack">
          <p>{t('Select a DEX type and two tokens first.')}</p>
          {slippageEntry}
          <Button
            variant="primary"
            block
            disabled={props.buttonState.disabled}
            loading={props.liquiditySubmitting}
            onClick={props.onSubmit}
          >
            {props.buttonState.label}
          </Button>
        </div>
      )}
      {/* 添加面板保留统一错误出口，交易错误和输入拦截都通过同一位置展示。 */}
      <ErrorBanner message={props.actionError} className="liquidity-action-error" />
    </div>
  );
}

function formatRangePrice(value: number | undefined): string {
  if (!value || !Number.isFinite(value)) return '--';
  return formatDisplayNumber(value) ?? '--';
}

function formatSplitSummary(props: Pick<AddLiquidityPanelProps, 'amountA' | 'amountB' | 'tokenA' | 'tokenB'>): string {
  const tokenAText = props.tokenA ? `${props.amountA || '0'} ${props.tokenA.symbol}` : '--';
  const tokenBText = props.tokenB ? `${props.amountB || '0'} ${props.tokenB.symbol}` : '--';
  return `${tokenAText} + ${tokenBText}`;
}
