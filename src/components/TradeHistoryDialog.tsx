import { getChainAsset } from '../assets/asset-manifest';
import { getBlockExplorerTxUrl, getChain } from '../config/chains';
import type { TradeRecord, TradeStatus } from '../domains/history/trade-history';
import { t } from '../shared/i18n';
import { compactAddress } from '../domains/tokens/address-format';
import { BaseDialog } from './BaseDialog';
import { CopyIconButton } from './CopyIconButton';
import { DexProtocolIconGroup } from './DexProtocolIcon';
import { ExplorerIcon } from './ExplorerIcon';

interface TradeHistoryDialogProps {
  open: boolean;
  records: TradeRecord[];
  onClose: () => void;
  onClear: () => void;
}

const statusKey: Record<TradeStatus, string> = {
  submitted: 'history.submitted',
  success: 'history.success',
  failed: 'history.failed',
};

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
}

function hasSwapAmounts(record: TradeRecord): boolean {
  return Boolean(record.tokenInSymbol && record.tokenOutSymbol);
}

export function TradeHistoryDialog(props: TradeHistoryDialogProps) {
  return (
    <BaseDialog
      open={props.open}
      title={t('history.title')}
      closeLabel={t('history.close')}
      panelClassName="trade-history-dialog"
      onClose={props.onClose}
      headerActions={
        props.records.length ? (
          <button
            class="button ghost dialog-title-action"
            type="button"
            aria-label={t('history.clearAria')}
            onClick={props.onClear}
          >
            {t('history.clear')}
          </button>
        ) : null
      }
    >
      {props.records.length ? (
        <div class="trade-history-list">
          {props.records.map((record) => {
            const chain = getChain(record.chainId);
            const chainAsset = getChainAsset(record.chainId);
            const explorerUrl = record.txHash ? getBlockExplorerTxUrl(record.chainId, record.txHash) : undefined;
            return (
              <article class="trade-history-row" key={record.id}>
                <div class="trade-history-row-head">
                  <span class={`status-pill trade-status-${record.status}`}>{t(statusKey[record.status])}</span>
                  <span class="muted">{formatTime(record.createdAt)}</span>
                </div>
                {hasSwapAmounts(record) ? (
                  <div class="trade-history-amounts">
                    <strong>{`${record.amountIn || '--'} ${record.tokenInSymbol}`}</strong>
                    <span>→</span>
                    <strong>{`${record.amountOut || '--'} ${record.tokenOutSymbol}`}</strong>
                  </div>
                ) : (
                  <div class="trade-history-amounts trade-history-action-summary">
                    <strong>{record.title ?? t('history.actionFallback')}</strong>
                    {record.description ? <DexProtocolIconGroup label={record.description} /> : null}
                  </div>
                )}
                <div class="trade-history-meta">
                  <span>
                    <img class="asset-icon" src={chainAsset.src} alt="" />
                    {chain.name}
                  </span>
                  <span class="trade-history-route-meta">
                    <DexProtocolIconGroup label={record.routeLabel ?? record.title ?? t('history.routeFallback')} />
                  </span>
                </div>
                {record.txHash ? (
                  <div class="trade-history-hash">
                    {explorerUrl ? (
                      <a
                        class="tx-hash-link"
                        href={explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={t('common.viewTxOnExplorer')}
                      >
                        <span>{compactAddress(record.txHash)}</span>
                        <ExplorerIcon />
                      </a>
                    ) : (
                      <span>{compactAddress(record.txHash)}</span>
                    )}
                    <CopyIconButton value={record.txHash} ariaLabel={t('history.copyHash')} />
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : (
        <div class="trade-history-empty">
          <span class="trade-history-empty-icon" aria-hidden="true" />
          <strong>{t('history.empty')}</strong>
        </div>
      )}
    </BaseDialog>
  );
}
