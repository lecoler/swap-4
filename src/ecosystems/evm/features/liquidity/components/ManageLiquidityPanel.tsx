import type { ComponentType } from 'preact';
import { BrandLoader } from '../../../../../shared/components/BrandLoader';
import { Button } from '../../../../../shared/components/Button';
import { LoadingInline } from '../../../../../shared/components/LoadingInline';
import type { Token } from '../../../domains/trading/types';
import { t } from '../../../../../shared/i18n';
import type { LiquidityDexConfig } from '../types';
import type { RemoveLiquidityCardProps } from './RemoveLiquidityCard';

interface SelectedDexOption {
  iconAlt?: string;
  iconSrc?: string;
  label?: string;
}

export interface ManageLiquidityPanelProps {
  canQueryPair: boolean;
  poolLoading: boolean;
  hasQueryState: boolean;
  poolError?: string;
  poolStatus?: string;
  selectedConfig?: LiquidityDexConfig;
  selectedDexOption?: SelectedDexOption;
  hasWallet: boolean;
  isInitialPositionLoading: boolean;
  isRefreshingPosition: boolean;
  positionError?: string;
  hasPosition: boolean;
  formattedLpBalance?: string;
  formattedShare?: string;
  withdrawable0?: string;
  withdrawable1?: string;
  poolToken0?: Token;
  poolToken1?: Token;
  showAddLiquidityShortcut: boolean;
  showRemoveLiquidityCard: boolean;
  RemoveLiquidityCard?: ComponentType<RemoveLiquidityCardProps> | null;
  removeLiquidityCardProps?: RemoveLiquidityCardProps;
  onQueryPair: () => void;
  onAddLiquidityShortcut: () => void;
}

export function ManageLiquidityPanel(props: ManageLiquidityPanelProps) {
  return (
    <>
      <Button
        className="liquidity-query-button"
        variant="primary"
        block
        disabled={!props.canQueryPair || props.poolLoading}
        loading={props.poolLoading}
        onClick={props.onQueryPair}
      >
        {props.poolLoading ? t('Checking pair') : t('Check')}
      </Button>

      <div class="liquidity-result-card w-card-muted">
        {props.selectedConfig ? (
          <>
            <div class="liquidity-current-dex-row w-row-between">
              <span class="detail-label">{t('Selected DEX')}</span>
              <strong class="liquidity-current-dex-value w-row">
                {props.selectedDexOption?.iconSrc ? (
                  <img class="select-control-icon" src={props.selectedDexOption.iconSrc} alt={props.selectedDexOption.iconAlt ?? ''} />
                ) : null}
                <span>{props.selectedDexOption?.label ?? props.selectedConfig.label}</span>
              </strong>
            </div>
            {!props.hasQueryState ? (
              <p>{props.selectedConfig.enabled ? t('Select token A and token B to check the pair.') : props.selectedConfig.disabledReason}</p>
            ) : props.poolLoading ? (
              <div class="liquidity-status-line brand-loader-slot">
                <BrandLoader size={44} ariaLabel={t('Checking pair')} />
              </div>
            ) : props.poolError ? (
              <p>{props.poolError}</p>
            ) : props.hasWallet && props.poolStatus === 'exists' ? (
              <div class="liquidity-position-summary w-card w-stack">
                {props.isInitialPositionLoading ? (
                  <div class="liquidity-status-line brand-loader-slot">
                    <BrandLoader size={44} ariaLabel={t('Reading position')} />
                  </div>
                ) : props.positionError ? (
                  <p>{props.positionError}</p>
                ) : props.hasPosition ? (
                  <>
                    <span class="w-row-between">
                      <span>{t('LP Balance')}</span>
                      <strong>{props.formattedLpBalance ?? '--'}</strong>
                    </span>
                    <span class="w-row-between">
                      <span>{t('Pool Share')}</span>
                      <strong>{props.formattedShare ?? '0'}%</strong>
                    </span>
                    {props.withdrawable0 ? (
                      <span class="w-row-between">
                        <span>{t('Withdrawable {{symbol}}', { symbol: props.poolToken0?.symbol ?? 'A' })}</span>
                        <strong>{props.withdrawable0}</strong>
                      </span>
                    ) : null}
                    {props.withdrawable1 ? (
                      <span class="w-row-between">
                        <span>{t('Withdrawable {{symbol}}', { symbol: props.poolToken1?.symbol ?? 'B' })}</span>
                        <strong>{props.withdrawable1}</strong>
                      </span>
                    ) : null}
                    {props.isRefreshingPosition ? (
                      <p class="liquidity-status-line w-row">
                        <LoadingInline label={t('Reading position')} />
                        <span>{t('Reading position')}</span>
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p>{t('This wallet has no position in the selected pair.')}</p>
                )}
              </div>
            ) : props.hasWallet ? (
              <p>{t('This wallet has no position in the selected pair.')}</p>
            ) : (
              <p>{t('Connect wallet to view your liquidity position.')}</p>
            )}
          </>
        ) : (
          <p>{t('No liquidity config is available on the current network.')}</p>
        )}
      </div>
      {props.showAddLiquidityShortcut ? (
        <div class="liquidity-action-card w-card-muted w-stack">
          <div class="liquidity-action-section w-stack">
            <Button variant="primary" block onClick={props.onAddLiquidityShortcut}>
              {t('Add Liquidity')}
            </Button>
          </div>
        </div>
      ) : null}
      {props.showRemoveLiquidityCard ? (
        props.RemoveLiquidityCard && props.removeLiquidityCardProps ? (
          <props.RemoveLiquidityCard {...props.removeLiquidityCardProps} />
        ) : (
          <div class="liquidity-action-card w-card-muted w-stack">
            <div class="liquidity-status-line brand-loader-slot">
              <BrandLoader size={44} ariaLabel={t('Loading')} />
            </div>
          </div>
        )
      ) : null}
    </>
  );
}
