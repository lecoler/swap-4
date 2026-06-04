import { useState } from 'preact/hooks';
import { t } from '../i18n';
import type { TokenRiskItem, TokenRiskSummary } from '../risk/token-risk';
import type { Token } from '../routefi/types';
import { compactAddress } from '../tokens/address-format';
import { ZERO_ADDRESS } from '../config/chains';
import { BaseDialog } from './BaseDialog';
import { CopyIconButton } from './CopyIconButton';
import { TokenAvatar } from './TokenAvatar';

interface TokenRiskDialogProps {
  open: boolean;
  token?: Token;
  risk?: TokenRiskSummary;
  loading?: boolean;
  onClose: () => void;
  onRefresh?: () => void;
}

function formatTax(value: string | undefined): string {
  if (!value || value === '-') return '--';
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return value;
  const percent = numeric <= 1 ? numeric * 100 : numeric;
  return `${percent.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
}

function riskValue(value: string): string {
  if (value === 'yes') return t('risk.value.yes');
  if (value === 'no') return t('risk.value.no');
  if (!value || value === '-') return t('risk.value.unknown');
  return value;
}

function RiskItemRow({ item, active, onToggle }: { item: TokenRiskItem; active: boolean; onToggle: () => void }) {
  const label = t(item.labelKey);
  const description = t(item.descriptionKey);
  return (
    <div class={`risk-check-row risk-check-row-${item.status}`}>
      <span class="risk-check-icon" aria-hidden="true" />
      <div class="risk-check-copy">
        <button class="risk-check-label" type="button" aria-expanded={active} onClick={onToggle}>
          {label}
        </button>
        {active ? <p class="risk-check-description">{description}</p> : null}
      </div>
      <strong>{riskValue(item.value)}</strong>
    </div>
  );
}

export function TokenRiskDialog(props: TokenRiskDialogProps) {
  const [activeTip, setActiveTip] = useState<string>();
  const isNative = props.token?.address.toLowerCase() === ZERO_ADDRESS;
  const items = props.risk?.items ?? [];

  return (
    <BaseDialog
      open={props.open}
      title={t('risk.dialogTitle')}
      closeLabel={t('risk.close')}
      panelClassName="token-risk-dialog"
      onClose={props.onClose}
      headerActions={
        props.onRefresh ? (
          <button class="button ghost dialog-title-action" type="button" onClick={props.onRefresh}>
            {t('risk.refresh')}
          </button>
        ) : null
      }
    >
      <div class="risk-reference-note">{t('risk.referenceNotice')}</div>

      <div class="risk-token-head">
        {props.token ? <TokenAvatar token={props.token} size="md" /> : null}
        <div class="risk-token-copy">
          <strong>{props.token?.symbol ?? '--'}</strong>
          {props.token ? (
            <span class="risk-token-address">
              {compactAddress(props.token.address)}
              <CopyIconButton value={props.token.address} ariaLabel={t('tokenSelector.copyAddress')} />
            </span>
          ) : null}
        </div>
        <span class={`risk-dialog-badge risk-dialog-badge-${props.risk?.severity ?? 'unknown'}`}>
          {props.loading ? t('risk.indicator.loading') : t(`risk.indicator.${props.risk?.severity ?? 'unknown'}`)}
        </span>
      </div>

      {isNative ? (
        <div class="empty-state">{t('risk.nativeToken')}</div>
      ) : (
        <>
          <section class="risk-tax-section">
            <h3>{t('risk.taxTitle')}</h3>
            <div class="risk-tax-table">
              <span>{t('risk.provider')}</span>
              <span>{t('risk.buyTax')}</span>
              <span>{t('risk.sellTax')}</span>
              <strong>{t('risk.source')}</strong>
              <strong>{formatTax(props.risk?.buyTax)}</strong>
              <strong>{formatTax(props.risk?.sellTax)}</strong>
            </div>
          </section>

          <section class="risk-check-section">
            <h3>{t('risk.itemsTitle')}</h3>
            {items.length ? (
              <div class="risk-check-list">
                {items.map((item) => (
                  <RiskItemRow
                    key={item.key}
                    item={item}
                    active={activeTip === item.key}
                    onToggle={() => setActiveTip(activeTip === item.key ? undefined : item.key)}
                  />
                ))}
              </div>
            ) : (
              <div class="empty-state">{props.loading ? t('risk.indicator.loading') : t('risk.noData')}</div>
            )}
          </section>
        </>
      )}
    </BaseDialog>
  );
}
