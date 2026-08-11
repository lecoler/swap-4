import type { ComponentChildren } from 'preact';
import { t } from '../../i18n';
import { BaseDialog } from '../BaseDialog';
import { BrandLoader } from '../BrandLoader';
import { CopyIconButton } from '../CopyIconButton';
import { HelpCircleIcon } from '../HelpCircleIcon';
import { Tooltip } from '../Tooltip';
import { RiskIndicatorView, type SwapRiskLevel } from './RiskIndicatorView';

const GOPLUS_ICON_SRC = '/assets/risk/goplus.png';
const HONEYPOT_ICON_SRC = '/assets/risk/honeypot.webp';
const RUGCHECK_ICON_SRC = '/assets/risk/rugcheck.webp';
const JUPSHIELD_ICON_SRC = '/assets/risk/jupshield.png';

export interface TokenRiskItemView {
  id: string;
  rowKey?: string;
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

export interface TokenRiskFixedRowView {
  id: string;
  label: string;
  description?: string;
}

export interface TokenRiskComparisonDialogViewProps {
  open: boolean;
  token?: TokenRiskDialogTokenView;
  level?: SwapRiskLevel;
  label?: string;
  loading?: boolean;
  nativeMessage?: string;
  sources: TokenRiskSourceView[];
  fixedRows?: TokenRiskFixedRowView[];
  onClose: () => void;
  onRefresh?: () => void;
}

interface RiskMatrixRow {
  id: string;
  label: string;
  description?: string;
  level: TokenRiskItemView['level'];
  values: Record<string, string>;
}

function sourceShortLabel(label: string): string {
  if (/tokenSolanaSecurity2/i.test(label)) return 'T2';
  return label.slice(0, 2).toUpperCase();
}

function sourceIconSrc(label: string): string | undefined {
  if (/goplus/i.test(label)) return GOPLUS_ICON_SRC;
  if (/honeypot/i.test(label)) return HONEYPOT_ICON_SRC;
  if (/rugcheck/i.test(label)) return RUGCHECK_ICON_SRC;
  if (/jupshield|jup shield|jupiter/i.test(label)) return JUPSHIELD_ICON_SRC;
  return undefined;
}

function RiskSourceBadge(props: { source: TokenRiskSourceView }) {
  const iconSrc = sourceIconSrc(props.source.sourceLabel);
  return (
    <span class={`risk-check-source-badge risk-check-source-badge-${props.source.id}`}>
      {iconSrc ? (
        <img class="risk-check-source-icon" src={iconSrc} alt="" aria-hidden="true" />
      ) : (
        sourceShortLabel(props.source.sourceLabel)
      )}
    </span>
  );
}

function rankRiskLevel(level: TokenRiskItemView['level']): number {
  if (level === 'danger') return 3;
  if (level === 'warn') return 2;
  return 1;
}

function mergeRiskLevel(left: TokenRiskItemView['level'], right: TokenRiskItemView['level']): TokenRiskItemView['level'] {
  return rankRiskLevel(left) >= rankRiskLevel(right) ? left : right;
}

function riskItemKey(item: TokenRiskItemView): string {
  return (item.rowKey ?? item.label).trim().toLowerCase();
}

function hasRiskDataValue(value: string | undefined): boolean {
  const normalized = (value ?? '').trim();
  return normalized !== '' && normalized !== '-' && normalized !== '--';
}

function addMetricRow(
  rows: RiskMatrixRow[],
  sources: TokenRiskSourceView[],
  id: string,
  label: string,
  valueForSource: (source: TokenRiskSourceView) => string | undefined,
) {
  if (!sources.some((source) => hasRiskDataValue(valueForSource(source)))) return;
  rows.push({
    id,
    label,
    level: 'safe',
    values: Object.fromEntries(sources.map((source) => [source.id, valueForSource(source) ?? t('-')])),
  });
}

function hasTaxValue(source: TokenRiskSourceView): boolean {
  return Boolean(source.buyTax || source.sellTax);
}

function RiskTaxHeaderLabel(props: { label: string }) {
  return (
    <span class="risk-tax-header-label">
      {props.label}
      <Tooltip
        className="risk-tax-help"
        label={t('Tax rate info')}
        content={
          <>
            <span class="tooltip-line">{t('Calculated by simulated trades')}</span>
            <span class="tooltip-line">{t('For reference only')}</span>
          </>
        }
      >
        <HelpCircleIcon />
      </Tooltip>
    </span>
  );
}

function RiskTaxSection(props: { sources: TokenRiskSourceView[] }) {
  const taxSources = props.sources.filter(hasTaxValue);
  if (!taxSources.length) return null;
  return (
    <section class="risk-tax-section">
      <div class="risk-tax-table" role="table">
        <div class="risk-tax-row risk-tax-head" role="row">
          <span role="columnheader">{t('Risk source')}</span>
          <RiskTaxHeaderLabel label={t('Buy tax')} />
          <RiskTaxHeaderLabel label={t('Sell tax')} />
        </div>
        {taxSources.map((source) => (
          <div key={source.id} class="risk-tax-row risk-tax-body-row" role="row">
            <span class="risk-tax-source" role="cell">
              <RiskSourceBadge source={source} />
              <strong>{source.sourceLabel}</strong>
            </span>
            <strong class="risk-tax-value" role="cell">{source.buyTax ?? t('-')}</strong>
            <strong class="risk-tax-value" role="cell">{source.sellTax ?? t('-')}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function buildRiskMatrixRows(sources: TokenRiskSourceView[], fixedRows?: TokenRiskFixedRowView[]): RiskMatrixRow[] {
  if (fixedRows?.length) {
    const sourceItems = new Map<string, Map<string, TokenRiskItemView>>();
    for (const source of sources) {
      const items = new Map<string, TokenRiskItemView>();
      for (const item of source.risks) items.set(riskItemKey(item), item);
      sourceItems.set(source.id, items);
    }
    const rows: RiskMatrixRow[] = [];
    for (const row of fixedRows) {
      let level: TokenRiskItemView['level'] = 'safe';
      let description = row.description;
      const values: Record<string, string> = {};
      let hasData = false;
      for (const source of sources) {
        const item = sourceItems.get(source.id)?.get(row.id.toLowerCase());
        if (item && hasRiskDataValue(item.value)) {
          level = mergeRiskLevel(level, item.level);
          description ??= item.description;
          values[source.id] = item.value || t('-');
          hasData = true;
        } else {
          values[source.id] = t('-');
        }
      }
      if (hasData) rows.push({ id: row.id, label: row.label, description, level, values });
    }
    return rows;
  }

  const rows: RiskMatrixRow[] = [];
  const riskRows = new Map<string, RiskMatrixRow>();

  addMetricRow(rows, sources, 'holders', t('Holders'), (source) => source.totalHolders);
  addMetricRow(rows, sources, 'transferFee', t('Transfer fee'), (source) => source.transferFee?.current);
  addMetricRow(rows, sources, 'nextFee', t('Next fee'), (source) =>
    source.transferFee?.showNext ? `${source.transferFee.next} @ ${source.transferFee.nextBlock}` : undefined,
  );

  for (const source of sources) {
    for (const item of source.risks) {
      if (!hasRiskDataValue(item.value)) continue;
      const key = riskItemKey(item);
      const existing = riskRows.get(key);
      if (existing) {
        existing.level = mergeRiskLevel(existing.level, item.level);
        existing.values[source.id] = item.value || t('-');
        continue;
      }
      riskRows.set(key, {
        id: key,
        label: item.label,
        description: item.description,
        level: item.level,
        values: { [source.id]: item.value || t('-') },
      });
    }
  }

  rows.push(...riskRows.values());
  return rows.map((row) => ({
    ...row,
    values: Object.fromEntries(sources.map((source) => [source.id, row.values[source.id] ?? t('-')])),
  }));
}

function RiskComparisonMatrix(props: { sources: TokenRiskSourceView[]; fixedRows?: TokenRiskFixedRowView[]; loading?: boolean }) {
  const rows = buildRiskMatrixRows(props.sources, props.fixedRows);
  const sourceErrors = props.sources.filter((source) => source.error);
  if (!props.sources.length || !rows.length) {
    return (
      <>
        <div class="empty-state">
          {props.loading ? (
            <BrandLoader size={64} ariaLabel={t('Checking')} />
          ) : t('No third-party risk data')}
        </div>
        {sourceErrors.length ? <RiskSourceErrors sources={sourceErrors} /> : null}
      </>
    );
  }
  return (
    <>
      <div class="risk-check-matrix" style={`--risk-source-count: ${props.sources.length}`} role="table">
        <div class="risk-check-matrix-row risk-check-matrix-head" role="row">
          <span class="risk-check-matrix-label" role="columnheader">{t('Checks')}</span>
          {props.sources.map((source) => (
            <span key={source.id} class="risk-check-source-head" role="columnheader" title={source.sourceLabel} aria-label={source.sourceLabel}>
              {source.status === 'loading' ? (
                <RiskIndicatorView level="loading" label={source.label} loading />
              ) : (
                <RiskSourceBadge source={source} />
              )}
            </span>
          ))}
        </div>
        {rows.map((row) => (
          <div key={row.id} class={`risk-check-matrix-row risk-check-matrix-row-${row.level}`} role="row">
            <div class="risk-check-matrix-check" role="cell">
              <span class="risk-check-icon" aria-hidden="true" />
              <span class="risk-check-label">{row.label}</span>
              {row.description ? (
                <Tooltip className="risk-check-help" label={t('{{label}} help', { label: row.label })} content={row.description}>
                  <HelpCircleIcon />
                </Tooltip>
              ) : null}
            </div>
            {props.sources.map((source) => (
              <strong key={source.id} class="risk-check-matrix-value" role="cell">{row.values[source.id]}</strong>
            ))}
          </div>
        ))}
      </div>
      {sourceErrors.length ? (
        <RiskSourceErrors sources={sourceErrors} />
      ) : null}
    </>
  );
}

function RiskSourceErrors(props: { sources: TokenRiskSourceView[] }) {
  return (
    <div class="risk-source-errors">
      {props.sources.map((source) => (
        <div key={source.id}>{source.sourceLabel}: {source.error}</div>
      ))}
    </div>
  );
}

export function TokenRiskComparisonDialogView(props: TokenRiskComparisonDialogViewProps) {
  const badgeLabel = props.level === 'low' || props.level === 'medium' || props.level === 'high'
    ? t('Risk warning')
    : props.label ?? t('Unchecked');
  return (
    <BaseDialog
      open={props.open}
      title={t('Risk Check')}
      closeLabel={t('Close risk check')}
      panelClassName="token-risk-dialog"
      mobileHeight="tall"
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
          {badgeLabel}
        </span>
      </div>

      {props.nativeMessage ? (
        <div class="empty-state">{props.nativeMessage}</div>
      ) : (
        <>
          <RiskTaxSection sources={props.sources} />
          <section class="risk-check-section">
            <RiskComparisonMatrix sources={props.sources} fixedRows={props.fixedRows} loading={props.loading} />
          </section>
        </>
      )}
    </BaseDialog>
  );
}
