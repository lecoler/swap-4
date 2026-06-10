import { AmountBox } from '../../components/AmountBox';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { LoadingInline } from '../../components/LoadingInline';
import { t } from '../../i18n';
import type { Token } from '../../routefi/types';
import { compactAddress } from '../../tokens/address-format';
import type { LiquidityDexType } from '../types';

interface AddLiquidityButtonState {
  disabled: boolean;
  label: string;
}

export type V3PriceRangePreset = 10 | 20 | 50 | 'full' | 'custom';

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
  canUseMarketInitialPrice?: boolean;
  priceRangeLabel?: string;
  priceLowerInput?: string;
  priceUpperInput?: string;
  v3RangeCurrentPrice?: number;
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
  onUseMarketInitialPrice?: () => void;
  onAutoBudgetInput?: (value: string) => void;
  onPriceLowerInput: (value: string) => void;
  onPriceUpperInput: (value: string) => void;
  onV3PriceRangePreset?: (preset: V3PriceRangePreset) => void;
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
  const v3RangePresets: V3PriceRangePreset[] = [10, 20, 50, 'full', 'custom'];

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
              {props.initialPriceTokens ? (
                <div class="liquidity-initial-price-field">
                  <label class="liquidity-percent-field">
                    <span>
                      {t('liquidity.initialPrice', {
                        token0: props.initialPriceTokens.token0.symbol,
                        token1: props.initialPriceTokens.token1.symbol,
                      })}
                    </span>
                    <input
                      value={props.initialPriceInput}
                      inputMode="decimal"
                      onInput={(event) => props.onInitialPriceInput(event.currentTarget.value)}
                    />
                  </label>
                  <button
                    class="liquidity-market-price-button"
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
                    <div class="liquidity-range-editor">
                      <div class="liquidity-range-editor-heading">
                        <strong>{t('liquidity.setPositionRange')}</strong>
                        <span>{props.priceRangeLabel}</span>
                      </div>
                      <div class="liquidity-range-summary">
                        <span>{t('liquidity.currentPrice')}</span>
                        <strong>{formatRangePrice(props.v3RangeCurrentPrice)}</strong>
                      </div>
                      <label class="liquidity-auto-budget-field">
                        <span>{t('liquidity.autoBudget')}</span>
                        <input
                          value={props.autoBudgetInput}
                          inputMode="decimal"
                          disabled={!props.canUseAutoBudget || !props.onAutoBudgetInput}
                          placeholder="0"
                          onInput={(event) => props.onAutoBudgetInput?.(event.currentTarget.value)}
                        />
                        {props.autoBudgetDisabledReason ? <em>{props.autoBudgetDisabledReason}</em> : null}
                      </label>
                      <div class="liquidity-range-presets" role="group" aria-label={t('liquidity.priceRangePresetGroup')}>
                        {v3RangePresets.map((preset) => (
                          <button
                            key={String(preset)}
                            type="button"
                            disabled={!props.onV3PriceRangePreset || (typeof preset === 'number' && !props.v3RangeCurrentPrice)}
                            onClick={() => props.onV3PriceRangePreset?.(preset)}
                          >
                            {typeof preset === 'number'
                              ? `${preset}%`
                              : preset === 'full'
                                ? t('liquidity.fullRange')
                                : t('liquidity.customRange')}
                          </button>
                        ))}
                      </div>
                      <div class="liquidity-price-card-grid">
                        <label class="liquidity-price-card">
                          <span>{t('liquidity.priceLower')}</span>
                          <input
                            value={props.priceLowerInput}
                            inputMode="decimal"
                            placeholder={t('liquidity.priceLower')}
                            onInput={(event) => props.onPriceLowerInput(event.currentTarget.value)}
                          />
                        </label>
                        <label class="liquidity-price-card">
                          <span>{t('liquidity.priceUpper')}</span>
                          <input
                            value={props.priceUpperInput}
                            inputMode="decimal"
                            placeholder={t('liquidity.priceUpper')}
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
  if (value >= 1) return value.toLocaleString(undefined, { maximumFractionDigits: 8 });
  return value.toPrecision(8);
}
