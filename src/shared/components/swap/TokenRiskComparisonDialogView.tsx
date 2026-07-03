import type { ComponentChildren } from 'preact';
import { t } from '../../i18n';
import { BaseDialog } from '../BaseDialog';
import { CopyIconButton } from '../CopyIconButton';
import { HelpCircleIcon } from '../HelpCircleIcon';
import { Tooltip } from '../Tooltip';
import { RiskIndicatorView, type SwapRiskLevel } from './RiskIndicatorView';

const GOPLUS_ICON_SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFAAAABQCAMAAAC5zwKfAAAAt1BMVEUA5nj///8A5nUA5XIQ6IH3/vsL534F5noB5nkh6Yme9sv7//3P+ubB+d8I53yS9MWU9cZQ7qMu6pDt/fU87Jg165Tx/vjX++ps8LEZ6YUA6npi76xg76ta76go6o0A6HhD7JoU6IP0/vng/O/K+uNW7qYA7nzq/fTn/PLk/PHH+uG4+Nmy99av99Sn9tCN9MJx8bTT++i7+NuE87518bVI7Z4A5G29+dya9cp/8rtK7aAA8X548bjMdOtiAAACsklEQVRYw+2Y2XKqQBCGpxsQRgUji4IaxC0a9ySa7eT9n+vMDJAg5alimVOVCz+rFC/8/Hu6basgCQaRh5CNiVQeJDgG48y1pFhGUvBA1tENcvXKqVp+L2RaDfa4cePGfwZRrm9CaWBI9CmHft9UJQpfNwAwkXd+yusWQGsoCpY9eCWHUFj2OZoDtLpRREvFIN7oo/PevODujBhuWloLWESt91E8ohL4u/ZKgxzaSEF7DSkHLKqzfNOBK8wmiHTfW/JvcpzVEQv6vN1VHbS4waKebbKwkW0XbDTeP8FVtJMVN0t0WUUs6HMf00Dz/d0PnaNtZeawVXQO0W6D4MmnaiOL9XMmL/P2Ri3oozvg9HxVJ//EYn5SDOsUx/Mk/fbRE/1t28mBG3qWCkL1AIxHN/ZNws/RcDhiDDndCgHDFR8P3+DXjfMWLphjaaE+AsYzReZTXyDHsbxQ3QPDF+4D5JhX2IBBn0+Mq7CA3dxm0EyPlIfyvdQXFZvCsjZj3rYfFCsIPWCYKrLxWfGsi0lD5bAxVpBUwBU9sVjAhcPHEVO4TYKwz2LVw/4u2eYlT7+M7N9JvaasxYp4aies389Iao3NYprb1stdUF6oNn8Gu9OCnLJd3mjci0MMeXXWi5Y3bkoLkYr1f9KF3d32plqCiNsblT7HhtgIzmfyQTVa3McclsB4U0pHtEXEvpu+T1GGvEmzBimL5WvC+GlhLvuSC0MsHTHYA2d6CnXMQh0upFhhaa9BMD+6YaCm0HeNB9cr/U/NIMZ5a3ZSnsXcNBVSxbhow3UcF0klI/16hCu0hlWXD1puZwl5pr5OKoOq5+9mkKG3j7ivhlIPQi/qpkR2gKQmF5ufX9+4caM+Y/LLGSTPsjDG8T1xQ5bwT/L6IMs3/i59IC9fGtKo3Q/j8m7x752/v2PrMO27n9vnAAAAAElFTkSuQmCC';

const RUGCHECK_ICON_SRC = 'https://rugcheck.xyz/favicon.jpg';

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
  if (/rugcheck/i.test(label)) return RUGCHECK_ICON_SRC;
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

function addMetricRow(
  rows: RiskMatrixRow[],
  sources: TokenRiskSourceView[],
  id: string,
  label: string,
  valueForSource: (source: TokenRiskSourceView) => string | undefined,
) {
  if (!sources.some((source) => valueForSource(source))) return;
  rows.push({
    id,
    label,
    level: 'safe',
    values: Object.fromEntries(sources.map((source) => [source.id, valueForSource(source) ?? t('-')])),
  });
}

function buildRiskMatrixRows(sources: TokenRiskSourceView[], fixedRows?: TokenRiskFixedRowView[]): RiskMatrixRow[] {
  if (fixedRows?.length) {
    const sourceItems = new Map<string, Map<string, TokenRiskItemView>>();
    for (const source of sources) {
      const items = new Map<string, TokenRiskItemView>();
      for (const item of source.risks) items.set(riskItemKey(item), item);
      sourceItems.set(source.id, items);
    }
    return fixedRows.map((row) => {
      let level: TokenRiskItemView['level'] = 'safe';
      let description = row.description;
      const values: Record<string, string> = {};
      for (const source of sources) {
        const item = sourceItems.get(source.id)?.get(row.id.toLowerCase());
        if (item) {
          level = mergeRiskLevel(level, item.level);
          description ??= item.description;
          values[source.id] = item.value || t('-');
        } else {
          values[source.id] = t('-');
        }
      }
      return { id: row.id, label: row.label, description, level, values };
    });
  }

  const rows: RiskMatrixRow[] = [];
  const riskRows = new Map<string, RiskMatrixRow>();

  addMetricRow(rows, sources, 'buyTax', t('Buy tax'), (source) => source.buyTax);
  addMetricRow(rows, sources, 'sellTax', t('Sell tax'), (source) => source.sellTax);
  addMetricRow(rows, sources, 'holders', t('Holders'), (source) => source.totalHolders);
  addMetricRow(rows, sources, 'transferFee', t('Transfer fee'), (source) => source.transferFee?.current);
  addMetricRow(rows, sources, 'nextFee', t('Next fee'), (source) =>
    source.transferFee?.showNext ? `${source.transferFee.next} @ ${source.transferFee.nextBlock}` : undefined,
  );

  for (const source of sources) {
    for (const item of source.risks) {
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
        <div class="empty-state">{props.loading ? t('Checking') : t('No third-party risk data')}</div>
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
        <section class="risk-check-section">
          <RiskComparisonMatrix sources={props.sources} fixedRows={props.fixedRows} loading={props.loading} />
        </section>
      )}
    </BaseDialog>
  );
}
