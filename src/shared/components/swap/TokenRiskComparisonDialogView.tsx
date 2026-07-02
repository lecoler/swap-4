import type { ComponentChildren } from 'preact';
import { t } from '../../i18n';
import { BaseDialog } from '../BaseDialog';
import { CopyIconButton } from '../CopyIconButton';
import { HelpCircleIcon } from '../HelpCircleIcon';
import { Tooltip } from '../Tooltip';
import { RiskIndicatorView, type SwapRiskLevel } from './RiskIndicatorView';

export interface TokenRiskItemView {
  id: string;
  level: 'danger' | 'warn' | 'safe';
  label: string;
  value: string;
  description?: string;
}

export interface TokenRiskSourceView {
  id: string;
  sourceLabel: string;
  level: SwapRiskLevel;
  label: string;
  status: 'success' | 'error' | 'loading';
  risks: TokenRiskItemView[];
  buyTax?: string;
  sellTax?: string;
  totalHolders?: string;
  transferFee?: {
    current: string;
    next: string;
    nextBlock: string;
    showNext: boolean;
  };
  error?: string;
}

export interface TokenRiskDialogTokenView {
  symbol: string;
  address: string;
  compactAddress: string;
  avatar?: ComponentChildren;
}

export interface TokenRiskComparisonDialogViewProps {
  open: boolean;
  token?: TokenRiskDialogTokenView;
  level?: SwapRiskLevel;
  label?: string;
  loading?: boolean;
  nativeMessage?: string;
  sources: TokenRiskSourceView[];
  onClose: () => void;
  onRefresh?: () => void;
}

function RiskItemRow({ item }: { item: TokenRiskItemView }) {
  return (
    <div class={`risk-check-row risk-check-row-${item.level === 'danger' ? 'danger' : item.level === 'warn' ? 'warn' : 'safe'}`}>
      <span class="risk-check-icon" aria-hidden="true" />
      <div class="risk-check-copy">
        <div class="risk-check-title">
          <span class="risk-check-label">{item.label}</span>
          {item.description ? (
            <Tooltip className="risk-check-help" label={t('{{label}} help', { label: item.label })} content={item.description}>
              <HelpCircleIcon />
            </Tooltip>
          ) : null}
        </div>
      </div>
      <strong>{item.value}</strong>
    </div>
  );
}

function RiskSourceCard({ source }: { source: TokenRiskSourceView }) {
  return (
    <section class="risk-check-section risk-source-card">
      <div class="risk-source-card-head">
        <h3>{source.sourceLabel}</h3>
        <RiskIndicatorView level={source.level} label={source.label} loading={source.status === 'loading'} />
      </div>
      {source.error ? <div class="empty-state">{source.error}</div> : null}
      {source.buyTax || source.sellTax ? (
        <div class="risk-tax-table">
          <span>{t('Provider')}</span>
          <span>{t('Buy tax')}</span>
          <span>{t('Sell tax')}</span>
          <strong>{source.sourceLabel}</strong>
          <strong>{source.buyTax ?? '--'}</strong>
          <strong>{source.sellTax ?? '--'}</strong>
        </div>
      ) : null}
      {source.totalHolders ? (
        <div class="detail-row">
          <span>{t('Holders')}</span>
          <strong>{source.totalHolders}</strong>
        </div>
      ) : null}
      {source.transferFee ? (
        <div class="risk-tax-table risk-transfer-fee-table">
          <span>{t('Provider')}</span>
          <span>{t('Transfer fee')}</span>
          <span>{t('Next fee')}</span>
          <strong>{source.sourceLabel}</strong>
          <strong>{source.transferFee.current}</strong>
          <strong>{source.transferFee.showNext ? `${source.transferFee.next} @ ${source.transferFee.nextBlock}` : '--'}</strong>
        </div>
      ) : null}
      {source.risks.length ? (
        <div class="risk-check-list">
          {source.risks.map((item) => (
            <RiskItemRow key={item.id} item={item} />
          ))}
        </div>
      ) : source.status === 'success' && !source.buyTax && !source.sellTax && !source.transferFee ? (
        <div class="empty-state">{t('No third-party risk data')}</div>
      ) : null}
    </section>
  );
}

export function TokenRiskComparisonDialogView(props: TokenRiskComparisonDialogViewProps) {
  return (
    <BaseDialog
      open={props.open}
      title={t('Risk Check')}
      closeLabel={t('Close risk check')}
      panelClassName="token-risk-dialog"
      onClose={props.onClose}
      headerActions={
        props.onRefresh ? (
          <button class="button ghost dialog-title-action" type="button" onClick={props.onRefresh}>
            {t('Refresh')}
          </button>
        ) : null
      }
    >
      <div class="risk-reference-note">{t('Some contract parameters may change, so these results are for reference only.')}</div>

      <div class="risk-token-head">
        {props.token?.avatar}
        <div class="risk-token-copy">
          <strong>{props.token?.symbol ?? '--'}</strong>
          {props.token ? (
            <span class="risk-token-address">
              {props.token.compactAddress}
              <CopyIconButton value={props.token.address} ariaLabel={t('Copy contract address')} />
            </span>
          ) : null}
        </div>
        <span class={`risk-dialog-badge risk-dialog-badge-${props.level ?? 'unknown'}`}>
          {props.label ?? t('Unchecked')}
        </span>
      </div>

      {props.nativeMessage ? (
        <div class="empty-state">{props.nativeMessage}</div>
      ) : (
        <>
          <section class="risk-tax-section">
            <h3>{t('Tax')}</h3>
            {props.sources.some((source) => source.buyTax || source.sellTax) ? (
              <div class="risk-tax-table">
                <span>{t('Provider')}</span>
                <span>{t('Buy tax')}</span>
                <span>{t('Sell tax')}</span>
                {props.sources
                  .filter((source) => source.buyTax || source.sellTax)
                  .map((source) => (
                    <>
                      <strong>{source.sourceLabel}</strong>
                      <strong>{source.buyTax ?? '--'}</strong>
                      <strong>{source.sellTax ?? '--'}</strong>
                    </>
                  ))}
              </div>
            ) : (
              <div class="empty-state">{t('No third-party risk data')}</div>
            )}
          </section>

          <section class="risk-check-section">
            <h3>{t('Checks')}</h3>
            {props.sources.length ? (
              <div class="risk-source-grid">
                {props.sources.map((source) => (
                  <RiskSourceCard key={source.id} source={{ ...source, buyTax: undefined, sellTax: undefined }} />
                ))}
              </div>
            ) : (
              <div class="empty-state">{props.loading ? t('Checking') : t('No third-party risk data')}</div>
            )}
          </section>
        </>
      )}
    </BaseDialog>
  );
}
