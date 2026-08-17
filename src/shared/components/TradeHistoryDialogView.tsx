import { t } from '../i18n';
import { BaseDialog } from './BaseDialog';
import { CopyIconButton } from './CopyIconButton';
import { ExplorerIcon } from './ExplorerIcon';
import { compactTxId, formatTradeTime, normalizeTxId } from '../tx/format';
import type { TradeHistoryRecordView, TradeHistoryViewStatus } from '../tx/types';
import { formatUsdAmount } from '../format/number';
import '../../styles/dialog-extras.css';

interface TradeHistoryDialogViewProps {
  open: boolean;
  records: TradeHistoryRecordView[];
  onClose: () => void;
  onClear: () => void;
}

const statusKey: Record<TradeHistoryViewStatus, string> = {
  submitted: 'Submitted',
  success: 'Success',
  failed: 'Failed',
};

function hasSwapAmounts(record: TradeHistoryRecordView): boolean {
  return Boolean(record.tokenInSymbol && record.tokenOutSymbol);
}

function executionPriceLabel(record: TradeHistoryRecordView): string | undefined {
  if (
    record.status !== 'success'
    || !record.executionPriceTokenSymbol
    || (record.executionPriceSide !== 'buy' && record.executionPriceSide !== 'sell')
    || typeof record.executionPriceUsd !== 'number'
    || !Number.isFinite(record.executionPriceUsd)
    || record.executionPriceUsd <= 0
  ) return undefined;
  const sideLabel = record.executionPriceSide === 'buy' ? t('Buy price') : t('Sell price');
  return `${record.executionPriceTokenSymbol} ${sideLabel} ${formatUsdAmount(record.executionPriceUsd)}`;
}

export function TradeHistoryDialogView(props: TradeHistoryDialogViewProps) {
  return (
    <BaseDialog
      open={props.open}
      title={t('History')}
      closeLabel={t('Close history')}
      panelClassName="trade-history-dialog"
      mobileHeight="tall"
      onClose={props.onClose}
      headerActions={
        props.records.length ? (
          <button
            class="button ghost dialog-title-action"
            type="button"
            aria-label={t('Clear history')}
            onClick={props.onClear}
          >
            {t('Clear')}
          </button>
        ) : null
      }
    >
      {props.records.length ? (
        <div class="trade-history-list">
          {props.records.map((record) => {
            const txId = normalizeTxId(record.txId);
            const txIdLabel = record.txIdLabel ?? (txId ? compactTxId(txId) : undefined);
            const priceLabel = executionPriceLabel(record);
            return (
              <article class="trade-history-row" key={record.id}>
                <div class="trade-history-row-head">
                  <span class={`status-pill trade-status-${record.status}`}>{t(statusKey[record.status])}</span>
                  <span class="muted">{formatTradeTime(record.createdAt)}</span>
                </div>
                {hasSwapAmounts(record) ? (
                  <div class="trade-history-amounts">
                    <strong>{`${record.amountIn || '--'} ${record.tokenInSymbol}`}</strong>
                    <span>→</span>
                    <strong>{`${record.amountOut || '--'} ${record.tokenOutSymbol}`}</strong>
                  </div>
                ) : (
                  <div class="trade-history-amounts trade-history-action-summary">
                    <strong>{record.title ?? t('On-chain transaction')}</strong>
                    {record.description}
                  </div>
                )}
                <div class="trade-history-meta">
                  <span>
                    {record.chainIconSrc ? <img class="asset-icon" src={record.chainIconSrc} alt="" /> : null}
                    {record.chainLabel}
                  </span>
                  <span class="trade-history-trade-meta">
                    {priceLabel ? (
                      <span class={`trade-history-execution-price trade-history-execution-price-${record.executionPriceSide}`}>
                        {priceLabel}
                      </span>
                    ) : null}
                    <span class="trade-history-route-meta">
                      {record.routeContent ?? record.routeLabel ?? record.title ?? t('Swap')}
                    </span>
                  </span>
                </div>
                {record.recipient ? (
                  <div class="trade-history-hash tx-recipient-line">
                    <span class="tx-recipient-label" title={record.recipient}>
                      {t('Recipient')}: {record.recipientLabel ?? record.recipient}
                    </span>
                    <CopyIconButton value={record.recipient} ariaLabel={t('Copy recipient address')} />
                  </div>
                ) : null}
                {txId ? (
                  <div class="trade-history-hash">
                    {record.explorerUrl ? (
                      <a
                        class="tx-hash-link"
                        href={record.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={t('View transaction on block explorer')}
                      >
                        <span>{txIdLabel}</span>
                        {record.explorerIconSrc ? (
                          <img class="explorer-link-icon" src={record.explorerIconSrc} alt="" />
                        ) : (
                          <ExplorerIcon />
                        )}
                      </a>
                    ) : (
                      <span>{txIdLabel}</span>
                    )}
                    <CopyIconButton value={txId} ariaLabel={t('Copy transaction hash')} />
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : (
        <div class="trade-history-empty">
          <span class="trade-history-empty-icon" aria-hidden="true" />
          <strong>{t('No history yet')}</strong>
        </div>
      )}
    </BaseDialog>
  );
}
