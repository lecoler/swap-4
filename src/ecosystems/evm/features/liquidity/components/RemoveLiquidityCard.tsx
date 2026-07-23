import { Button } from '../../../../../shared/components/Button';
import { ErrorBanner } from '../../../../../shared/components/ErrorBanner';
import { SelectControl } from '../../../../../shared/components/SelectControl';
import { TokenAvatar } from '../../../components/TokenAvatar';
import { t } from '../../../../../shared/i18n';
import { formatPercentValue } from '../liquidity-page-helpers';
import type { Token } from '../../../domains/routefi/types';
import { compactAddress } from '../../../domains/tokens/address-format';

interface LiquidityButtonState {
  disabled: boolean;
  label: string;
}

export interface RemoveLiquidityCardProps {
  canBuildV3Action: boolean;
  hasWallet: boolean;
  liquiditySubmitting: boolean;
  collectFeesSubmitting: boolean;
  removeLiquiditySubmitting: boolean;
  hasV3ClaimableYield: boolean;
  shouldShowRemoveReceiveCard: boolean;
  shouldShowActionStatus: boolean;
  selectedPositionId: string;
  positionIds?: string[];
  poolToken0?: Token;
  poolToken1?: Token;
  claimableYield0?: string;
  claimableYield1?: string;
  removeReceiveAmount0?: string;
  removeReceiveAmount1?: string;
  removePercent: string;
  removePercentValue: number;
  collectFeesLabel: string;
  increaseLiquidityLabel?: string;
  removeLiquidityButtonState: LiquidityButtonState;
  actionStatus: string;
  actionHash?: string;
  actionError?: string;
  onSelectedPositionId: (value: string) => void;
  onIncreaseLiquidity?: () => void;
  onRemovePercent: (value: string) => void;
  onCollectFees: () => void;
  onRemoveLiquidity: () => void;
}

export function RemoveLiquidityCard(props: RemoveLiquidityCardProps) {
  return (
    <div class="liquidity-action-card w-card-muted w-stack">
      <div class="liquidity-action-section w-stack">
        {props.canBuildV3Action && props.positionIds?.length ? (
          <div class="liquidity-position-field-row">
            <label class="liquidity-percent-field liquidity-position-field">
              <span>{t('Position')}</span>
              <SelectControl
                ariaLabel={t('Position')}
                value={props.selectedPositionId}
                onChange={props.onSelectedPositionId}
                options={props.positionIds.map((id) => ({
                  value: id,
                  label: `#${id}`,
                }))}
              />
            </label>
          </div>
        ) : null}
        {props.canBuildV3Action ? (
          <div class="liquidity-remove-receive liquidity-claimable-card">
            <div class="liquidity-claimable-header">
              <span class="liquidity-remove-receive-title">{t('Claimable Yield')}</span>
              <Button
                className="liquidity-collect-fees-button"
                variant="secondary"
                disabled={!props.hasWallet || props.liquiditySubmitting || !props.hasV3ClaimableYield}
                loading={props.collectFeesSubmitting}
                onClick={props.onCollectFees}
              >
                {props.collectFeesLabel}
              </Button>
            </div>
            {props.poolToken0 ? (
              <div class="liquidity-remove-receive-row">
                <span class="liquidity-remove-receive-token">
                  <TokenAvatar token={props.poolToken0} size="sm" className="liquidity-remove-receive-avatar" />
                  <strong>{props.poolToken0.symbol}</strong>
                </span>
                <strong class="liquidity-remove-receive-amount">{props.claimableYield0 ?? '--'}</strong>
              </div>
            ) : null}
            {props.poolToken1 ? (
              <div class="liquidity-remove-receive-row">
                <span class="liquidity-remove-receive-token">
                  <TokenAvatar token={props.poolToken1} size="sm" className="liquidity-remove-receive-avatar" />
                  <strong>{props.poolToken1.symbol}</strong>
                </span>
                <strong class="liquidity-remove-receive-amount">{props.claimableYield1 ?? '--'}</strong>
              </div>
            ) : null}
          </div>
        ) : null}
        {props.canBuildV3Action && props.positionIds?.length && props.onIncreaseLiquidity ? (
          <Button
            variant="secondary"
            block
            disabled={props.liquiditySubmitting}
            onClick={props.onIncreaseLiquidity}
          >
            {props.increaseLiquidityLabel ?? t('Add more liquidity')}
          </Button>
        ) : null}
        <div class="liquidity-remove-percent">
          <div class="liquidity-remove-percent-header">
            <span>{t('Remove Percent')}</span>
            <strong>{formatPercentValue(props.removePercent)}</strong>
          </div>
          <input
            aria-label={t('Remove Percent')}
            class="liquidity-remove-slider"
            type="range"
            min="0"
            max="100"
            step="1"
            value={props.removePercentValue}
            style={`--liquidity-remove-percent: ${props.removePercentValue}%`}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellcheck={false}
            onInput={(event) => props.onRemovePercent(event.currentTarget.value)}
          />
          <div class="liquidity-remove-shortcuts">
            {[25, 50, 75, 100].map((percent) => (
              <button
                class={props.removePercentValue === percent ? 'active' : ''}
                key={percent}
                type="button"
                onClick={() => props.onRemovePercent(String(percent))}
              >
                {percent === 100 ? 'MAX' : `${percent}%`}
              </button>
            ))}
          </div>
        </div>
        {props.shouldShowRemoveReceiveCard ? (
          <div class="liquidity-remove-receive">
            <span class="liquidity-remove-receive-title">{t('You will receive')}</span>
            {props.poolToken0 ? (
              <div class="liquidity-remove-receive-row">
                <span class="liquidity-remove-receive-token">
                  <TokenAvatar token={props.poolToken0} size="sm" className="liquidity-remove-receive-avatar" />
                  <strong>{props.poolToken0.symbol}</strong>
                </span>
                <strong class="liquidity-remove-receive-amount">{props.removeReceiveAmount0 ?? '--'}</strong>
              </div>
            ) : null}
            {props.poolToken1 ? (
              <div class="liquidity-remove-receive-row">
                <span class="liquidity-remove-receive-token">
                  <TokenAvatar token={props.poolToken1} size="sm" className="liquidity-remove-receive-avatar" />
                  <strong>{props.poolToken1.symbol}</strong>
                </span>
                <strong class="liquidity-remove-receive-amount">{props.removeReceiveAmount1 ?? '--'}</strong>
              </div>
            ) : null}
          </div>
        ) : null}
        <Button
          variant="secondary"
          block
          disabled={props.removeLiquidityButtonState.disabled || props.liquiditySubmitting}
          loading={props.removeLiquiditySubmitting}
          onClick={props.onRemoveLiquidity}
        >
          {props.removeLiquidityButtonState.label}
        </Button>
      </div>
      {/* 链上动作仍保留在卡片底部展示，组件懒加载不改变原交互位置。 */}
      {props.shouldShowActionStatus ? <p class="liquidity-action-status">{props.actionStatus}</p> : null}
      {props.actionHash ? <p class="liquidity-action-status">{compactAddress(props.actionHash)}</p> : null}
      <ErrorBanner message={props.actionError} className="liquidity-action-error" />
    </div>
  );
}
