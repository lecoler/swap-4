import { LiquidityDepositFields, type LiquidityDepositFieldsProps } from './LiquidityDepositFields';
import { LiquidityRangeFields, type LiquidityRangeFieldsProps } from './LiquidityRangeFields';

import { BrandLoader } from '../../../../../shared/components/BrandLoader';
import { Button } from '../../../../../shared/components/Button';
import { ErrorBanner } from '../../../../../shared/components/ErrorBanner';

import { SettingsIcon } from '../../../../../shared/components/SettingsIcon';

import { t } from '../../../../../shared/i18n';

import type { LiquidityDexType } from '../types';

interface AddLiquidityButtonState {
  disabled: boolean;
  label: string;
}

export interface AddLiquidityPanelProps {
  dexType?: LiquidityDexType | '';
  poolLoading?: boolean;
  poolError?: string;
  v2InitialPriceAtoB?: string;
  v2InitialPriceBtoA?: string;
  buttonState: AddLiquidityButtonState;
  liquiditySubmitting?: boolean;
  actionError?: string;
  slippageText: string;
  slippageHighRisk?: boolean;
  onSubmit: () => void;
  onEditSlippage: () => void;
  deposit: LiquidityDepositFieldsProps;
  range?: LiquidityRangeFieldsProps;
}

export function AddLiquidityPanel(props: AddLiquidityPanelProps) {
  const hasPairInput = Boolean(props.deposit.tokenA && props.deposit.tokenB && props.dexType);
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
  const amountBoxes = <LiquidityDepositFields {...props.deposit} />;

  return (
    <div class="liquidity-action-card liquidity-action-page w-card-muted w-stack">
      {hasPairInput && props.deposit.tokenA && props.deposit.tokenB ? (
        <div class="liquidity-action-section w-stack">
          {props.poolLoading ? (
            <div class="liquidity-status-line brand-loader-slot">
              <BrandLoader size={36} ariaLabel={t('Checking pair')} />
            </div>
          ) : props.poolError ? (
            <p class="liquidity-action-hint w-hint">{props.poolError}</p>
          ) : null}
          {props.range ? <LiquidityRangeFields {...props.range}>{amountBoxes}</LiquidityRangeFields> : null}
          {props.range?.canBuildV3Action ? null : amountBoxes}
          {props.deposit.tokenA && props.deposit.tokenB && props.v2InitialPriceAtoB && props.v2InitialPriceBtoA ? (
            <div class="liquidity-initial-price-preview">
              <span class="liquidity-initial-price-title">{t('Initial price')}</span>
              <div class="liquidity-initial-price-row">
                <span>{t('1 {{base}} =', { base: props.deposit.tokenA.symbol })}</span>
                <strong>{`${props.v2InitialPriceAtoB} ${props.deposit.tokenB.symbol}`}</strong>
              </div>
              <div class="liquidity-initial-price-row">
                <span>{t('1 {{base}} =', { base: props.deposit.tokenB.symbol })}</span>
                <strong>{`${props.v2InitialPriceBtoA} ${props.deposit.tokenA.symbol}`}</strong>
              </div>
            </div>
          ) : null}
          {props.range?.canBuildV3Action && props.deposit.tokenA && props.deposit.tokenB ? (
            <div class="liquidity-split-summary">
              <span>{t('Estimated use')}</span>
              <strong>{formatSplitSummary(props.deposit)}</strong>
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

function formatSplitSummary(props: Pick<LiquidityDepositFieldsProps, 'amountA' | 'amountB' | 'tokenA' | 'tokenB'>): string {
  const tokenAText = props.tokenA ? `${props.amountA || '0'} ${props.tokenA.symbol}` : '--';
  const tokenBText = props.tokenB ? `${props.amountB || '0'} ${props.tokenB.symbol}` : '--';
  return `${tokenAText} + ${tokenBText}`;
}
