import { AmountBox } from '../../components/AmountBox';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { LoadingInline } from '../../components/LoadingInline';
import { formatDisplayNumber } from '../../format/number';
import { t } from '../../i18n';
import type { Token } from '../../routefi/types';
import { compactAddress } from '../../tokens/address-format';
import type { LiquidityDexType } from '../types';
import type { V3RangeMode } from '../v3-simple-add-flow';
import { V3SimpleRangeSelector } from './V3SimpleRangeSelector';

interface AddLiquidityButtonState {
  disabled: boolean;
  label: string;
}

interface AddLiquidityPanelProps {
  tokenA?: Token;
  tokenB?: Token;
  dexType?: LiquidityDexType | '';
  poolLoading?: boolean;
  poolError?: string;
  canBuildClRangeAction?: boolean;
  canBuildBinAction?: boolean;
  canBuildV3Action?: boolean;
  canBuildV4ClAction?: boolean;
  v4PoolNeedsInitialization?: boolean;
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
  autoBudgetInput?: string;
  canUseAutoBudget?: boolean;
  autoBudgetDisabledReason?: string;
  tickLowerInput?: string;
  tickUpperInput?: string;
  binCountXInput?: string;
  binCountYInput?: string;
  binInitialActiveIdInput?: string;
  binIdSlippageInput?: string;
  amountA: string;
  amountB: string;
  tokenABalance?: string;
  tokenBBalance?: string;
  amountAUsd?: number;
  amountBUsd?: number;
  v2InitialPriceAtoB?: string;
  v2InitialPriceBtoA?: string;
  buttonState: AddLiquidityButtonState;
  liquiditySubmitting?: boolean;
  shouldShowActionStatus?: boolean;
  actionStatus?: string;
  actionHash?: string;
  actionError?: string;
  onAmountA: (value: string) => void;
  onAmountB: (value: string) => void;
  onSelectTokenA: () => void;
  onSelectTokenB: () => void;
  onQuickTokenA: (percent: number) => void;
  onQuickTokenB: (percent: number) => void;
  onInitialPriceInput: (value: string) => void;
  onInitialPriceDirectionToggle?: () => void;
  onUseMarketInitialPrice?: () => void;
  onAutoBudgetInput?: (value: string) => void;
  onPriceLowerInput: (value: string) => void;
  onPriceUpperInput: (value: string) => void;
  onV3RangeMode?: (mode: V3RangeMode, recommendedRangePercent?: number) => void;
  onV3CustomRangePercentInput?: (value: string) => void;
  onTickLowerInput: (value: string) => void;
  onTickUpperInput: (value: string) => void;
  onBinCountXInput: (value: string) => void;
  onBinCountYInput: (value: string) => void;
  onBinInitialActiveIdInput: (value: string) => void;
  onBinIdSlippageInput: (value: string) => void;
  onSubmit: () => void;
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
      ? `${t('liquidity.initialRatioTitle')}（1 ${initialPriceDisplayTokens.token0.symbol} = ? ${initialPriceDisplayTokens.token1.symbol}）`
      : t('liquidity.initialPrice', {
          token0: initialPriceDisplayTokens.token0.symbol,
          token1: initialPriceDisplayTokens.token1.symbol,
        })
    : '';
  const autoBudgetHasValue = Boolean(props.autoBudgetInput?.trim());
  const autoBudgetDisabled = !props.canUseAutoBudget || !props.onAutoBudgetInput;
  const showAutoBudgetModule = Boolean(props.canUseAutoBudget && props.onAutoBudgetInput);
  const amountBoxes = props.tokenA && props.tokenB ? (
    <div class="liquidity-amount-stack">
      <AmountBox
        label={props.tokenA.symbol}
        amount={props.amountA}
        token={props.tokenA}
        balance={props.tokenABalance}
        usd={props.amountAUsd}
        onAmount={props.onAmountA}
        onToken={props.onSelectTokenA}
        onQuick={props.onQuickTokenA}
      />
      <AmountBox
        label={props.tokenB.symbol}
        amount={props.amountB}
        token={props.tokenB}
        balance={props.tokenBBalance}
        usd={props.amountBUsd}
        onAmount={props.onAmountB}
        onToken={props.onSelectTokenB}
        onQuick={props.onQuickTokenB}
      />
    </div>
  ) : null;

  return (
    <div class="liquidity-action-card liquidity-action-page">
      {hasPairInput && props.tokenA && props.tokenB ? (
        <div class="liquidity-action-section">
          {props.poolLoading ? (
            <p class="liquidity-status-line">
              <LoadingInline label={t('liquidity.checkingPair')} />
              <span>{t('liquidity.checkingPair')}</span>
            </p>
          ) : props.poolError ? (
            <p class="liquidity-action-hint">{props.poolError}</p>
          ) : null}
          {props.canBuildClRangeAction || props.canBuildBinAction ? (
            <>
              {props.initialPriceTokens && !useV3InitialRatioCopy ? (
                <div class={`liquidity-initial-price-field${useV3InitialRatioCopy ? ' simple-initial-ratio' : ''}`}>
                  <label class="liquidity-percent-field">
                    <span>{initialPriceLabel}</span>
                    <input
                      value={props.initialPriceInput}
                      aria-label={initialPriceLabel}
                      inputMode="decimal"
                      onInput={(event) => props.onInitialPriceInput(event.currentTarget.value)}
                    />
                  </label>
                  <button
                    class={`liquidity-market-price-button${useV3InitialRatioCopy ? ' mini' : ''}`}
                    type="button"
                    disabled={!props.canUseMarketInitialPrice || !props.onUseMarketInitialPrice}
                    onClick={() => props.onUseMarketInitialPrice?.()}
                  >
                    {t('liquidity.useMarketPrice')}
                  </button>
                </div>
              ) : null}
              {props.canBuildClRangeAction ? (
                <>
                  {props.canBuildV3Action ? (
                    <div class="liquidity-simple-add-layout">
                      <div class="liquidity-simple-range-column">
                        <V3SimpleRangeSelector
                          mode={props.v3RangeMode ?? 'full'}
                          recommendedRangePercent={props.v3RecommendedRangePercent ?? 50}
                          recommendedRangePercents={props.v3RecommendedRangePercents}
                          customRangePercentInput={props.v3CustomRangePercentInput}
                          recommendedDisabled={props.v3RecommendedDisabled}
                          currentPriceText={formatRangePrice(props.v3RangeCurrentPrice)}
                          currentPriceLabel={props.v3RangeCurrentPriceLabel}
                          rangeLabel={props.priceRangeLabel ?? t('liquidity.v3PriceRange')}
                          initialPriceLabel={props.initialPriceTokens ? initialPriceLabel : undefined}
                          initialPriceNotice={useV3InitialRatioCopy ? t('liquidity.v3PoolMissingShort') : undefined}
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
                      </div>
                      <div class="liquidity-simple-deposit-column">
                        <span class="liquidity-simple-deposit-title">{t('liquidity.amountSectionTitle')}</span>
                        {showAutoBudgetModule ? (
                          <label class="liquidity-auto-budget-field liquidity-total-budget-field">
                            <span>{t('liquidity.totalBudgetUsd')}</span>
                            <div class={`liquidity-budget-input-shell${autoBudgetHasValue ? '' : ' empty'}${autoBudgetDisabled ? ' disabled' : ''}`}>
                              {/* 美元单位固定作为输入框前缀，标题只保留业务含义。 */}
                              <span class="liquidity-budget-prefix">$</span>
                              <input
                                value={props.autoBudgetInput}
                                inputMode="decimal"
                                disabled={autoBudgetDisabled}
                                placeholder="0"
                                aria-label={t('liquidity.totalBudgetUsd')}
                                onInput={(event) => props.onAutoBudgetInput?.(event.currentTarget.value)}
                              />
                            </div>
                          </label>
                        ) : null}
                        {amountBoxes}
                      </div>
                    </div>
                  ) : (
                    <>
                      <p class="liquidity-action-hint">{props.canBuildV4ClAction ? t('liquidity.v4ClTickRangeHint') : t('liquidity.v3TickRangeHint')}</p>
                      <div class="liquidity-action-grid">
                        <label>
                          <span>{t('liquidity.tickLower')}</span>
                          <input
                            value={props.tickLowerInput}
                            inputMode="numeric"
                            onInput={(event) => props.onTickLowerInput(event.currentTarget.value)}
                          />
                        </label>
                        <label>
                          <span>{t('liquidity.tickUpper')}</span>
                          <input
                            value={props.tickUpperInput}
                            inputMode="numeric"
                            onInput={(event) => props.onTickUpperInput(event.currentTarget.value)}
                          />
                        </label>
                      </div>
                    </>
                  )}
                </>
              ) : null}
              {props.canBuildBinAction ? (
                <>
                  <p class="liquidity-action-hint">{t('liquidity.v4BinRangeHint')}</p>
                  <div class="liquidity-action-grid">
                    <label>
                      <span>{t('liquidity.binCountX')}</span>
                      <input value={props.binCountXInput} inputMode="numeric" onInput={(event) => props.onBinCountXInput(event.currentTarget.value)} />
                    </label>
                    <label>
                      <span>{t('liquidity.binCountY')}</span>
                      <input value={props.binCountYInput} inputMode="numeric" onInput={(event) => props.onBinCountYInput(event.currentTarget.value)} />
                    </label>
                  </div>
                  {props.v4PoolNeedsInitialization ? (
                    <label class="liquidity-percent-field">
                      <span>{t('liquidity.binInitialActiveId')}</span>
                      <input
                        value={props.binInitialActiveIdInput}
                        inputMode="numeric"
                        onInput={(event) => props.onBinInitialActiveIdInput(event.currentTarget.value)}
                      />
                    </label>
                  ) : null}
                  <label class="liquidity-percent-field">
                    <span>{t('liquidity.binIdSlippage')}</span>
                    <input value={props.binIdSlippageInput} inputMode="numeric" onInput={(event) => props.onBinIdSlippageInput(event.currentTarget.value)} />
                  </label>
                </>
              ) : null}
            </>
          ) : null}
          {props.canBuildV3Action ? null : amountBoxes}
          {props.tokenA && props.tokenB && props.v2InitialPriceAtoB && props.v2InitialPriceBtoA ? (
            <div class="liquidity-initial-price-preview">
              <span class="liquidity-initial-price-title">{t('liquidity.initialPricePreviewTitle')}</span>
              <div class="liquidity-initial-price-row">
                <span>{t('liquidity.initialPricePreviewLine', { base: props.tokenA.symbol })}</span>
                <strong>{`${props.v2InitialPriceAtoB} ${props.tokenB.symbol}`}</strong>
              </div>
              <div class="liquidity-initial-price-row">
                <span>{t('liquidity.initialPricePreviewLine', { base: props.tokenB.symbol })}</span>
                <strong>{`${props.v2InitialPriceBtoA} ${props.tokenA.symbol}`}</strong>
              </div>
            </div>
          ) : null}
          {props.canBuildV3Action && props.tokenA && props.tokenB ? (
            <div class="liquidity-split-summary">
              <span>{t('liquidity.estimatedTokenSplit')}</span>
              <strong>{formatSplitSummary(props)}</strong>
            </div>
          ) : null}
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
        <div class="liquidity-action-section">
          <p>{t('liquidity.queryMissingInput')}</p>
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
      {props.shouldShowActionStatus ? <p class="liquidity-action-status">{props.actionStatus}</p> : null}
      {props.actionHash ? <p class="liquidity-action-status">{compactAddress(props.actionHash)}</p> : null}
      {/* 添加面板保留统一错误出口，交易错误和输入拦截都通过同一位置展示。 */}
      <ErrorBanner message={props.actionError} />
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
