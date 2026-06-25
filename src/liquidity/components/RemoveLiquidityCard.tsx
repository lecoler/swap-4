import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { SelectControl } from '../../components/SelectControl';
import { TokenAvatar } from '../../components/TokenAvatar';
import { t } from '../../i18n';
import { formatPercentValue } from '../liquidity-page-helpers';
import type { Token } from '../../routefi/types';
import { compactAddress } from '../../tokens/address-format';

interface LiquidityButtonState {
  disabled: boolean;
  label: string;
}

interface RemoveLiquidityCardProps {
  canBuildV3Action: boolean;
  canBuildV4ClAction: boolean;
  canBuildBinAction: boolean;
  hasWallet: boolean;
  liquiditySubmitting: boolean;
  collectFeesSubmitting: boolean;
  removeLiquiditySubmitting: boolean;
  hasV3ClaimableYield: boolean;
  shouldShowRemoveReceiveCard: boolean;
  shouldShowActionStatus: boolean;
  selectedPositionId: string;
  binTokenIdsInput: string;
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
  removeLiquidityButtonState: LiquidityButtonState;
  actionStatus: string;
  actionHash?: string;
  actionError?: string;
  onSelectedPositionId: (value: string) => void;
  onBinTokenIdsInput: (value: string) => void;
  onRemovePercent: (value: string) => void;
  onCollectFees: () => void;
  onRemoveLiquidity: () => void;
}

export function RemoveLiquidityCard(props: RemoveLiquidityCardProps) {
  return (
    <div class="liquidity-action-card">
      <div class="liquidity-action-section">
        {props.canBuildV4ClAction ? (
          <>
            <label class="liquidity-percent-field">
              <span>{t('liquidity.positionId')}</span>
              <input
                value={props.selectedPositionId}
                inputMode="text"
                placeholder={t('liquidity.positionId')}
                onInput={(event) => props.onSelectedPositionId(event.currentTarget.value)}
              />
            </label>
            <p class="liquidity-action-hint">{t('liquidity.v4ClPositionIdHint')}</p>
          </>
        ) : props.canBuildBinAction ? (
          <>
            <label class="liquidity-percent-field">
              <span>{t('liquidity.binTokenIds')}</span>
              <input
                value={props.binTokenIdsInput}
                inputMode="numeric"
                placeholder="8388607,8388608"
                onInput={(event) => props.onBinTokenIdsInput(event.currentTarget.value)}
              />
            </label>
            <p class="liquidity-action-hint">{t('liquidity.binTokenIdsHint')}</p>
          </>
        ) : props.canBuildV3Action && props.positionIds?.length ? (
          <div class="liquidity-position-field-row">
            <label class="liquidity-percent-field liquidity-position-field">
              <span>{t('liquidity.position')}</span>
              <SelectControl
                ariaLabel={t('liquidity.position')}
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
              <span class="liquidity-remove-receive-title">{t('liquidity.claimableYieldTitle')}</span>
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
        <div class="liquidity-remove-percent">
          <div class="liquidity-remove-percent-header">
            <span>{t('liquidity.removePercent')}</span>
            <strong>{formatPercentValue(props.removePercent)}</strong>
          </div>
          <input
            aria-label={t('liquidity.removePercent')}
            class="liquidity-remove-slider"
            type="range"
            min="0"
            max="100"
            step="1"
            value={props.removePercentValue}
            style={`--liquidity-remove-percent: ${props.removePercentValue}%`}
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
            <span class="liquidity-remove-receive-title">{t('liquidity.removeReceiveTitle')}</span>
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
        {props.canBuildV4ClAction ? (
          <Button
            variant="secondary"
            disabled={!props.hasWallet || props.liquiditySubmitting}
            loading={props.collectFeesSubmitting}
            onClick={props.onCollectFees}
          >
            {props.collectFeesLabel}
          </Button>
        ) : null}
      </div>
      {/* 链上动作仍保留在卡片底部展示，组件懒加载不改变原交互位置。 */}
      {props.shouldShowActionStatus ? <p class="liquidity-action-status">{props.actionStatus}</p> : null}
      {props.actionHash ? <p class="liquidity-action-status">{compactAddress(props.actionHash)}</p> : null}
      <ErrorBanner message={props.actionError} />
    </div>
  );
}
