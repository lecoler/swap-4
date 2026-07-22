import { t } from '../i18n';
import { CopyIconButton } from './CopyIconButton';
import { ExplorerIcon } from './ExplorerIcon';
import { compactTxId, normalizeTxId } from '../tx/format';
import type { TxNotificationView, TxViewStatus } from '../tx/types';
import '../../styles/dialog-extras.css';

interface TxToastViewProps {
  notifications: TxNotificationView[];
  onDismiss: (id: string) => void;
}

const statusKey: Record<TxViewStatus, string> = {
  submitting: 'Submitting',
  submitted: 'Submitted',
  success: 'Success',
  failed: 'Failed',
};

export function TxToastView(props: TxToastViewProps) {
  if (!props.notifications.length) return null;

  return (
    <section class="tx-toast-region" aria-label={t('On-chain transaction notifications')} aria-live="polite">
      {props.notifications.map((notification) => {
        const txId = normalizeTxId(notification.txId);
        const txIdLabel = notification.txIdLabel ?? (txId ? compactTxId(txId) : undefined);
        const statusLabel = t(statusKey[notification.status]);
        const showTitle = notification.title.trim() && notification.title.trim() !== statusLabel;
        const showChain = Boolean(notification.chainLabel || notification.chainIconSrc);
        return (
          <article class={`tx-toast tx-toast-${notification.status}`} key={notification.id}>
            <div class="tx-toast-head">
              <div class="tx-toast-head-meta">
                <span class={`status-pill tx-toast-status-${notification.status}`}>{statusLabel}</span>
                {showChain ? (
                  <span class="tx-toast-chain">
                    {notification.chainIconSrc ? <img class="asset-icon" src={notification.chainIconSrc} alt="" /> : null}
                    {notification.chainLabel ? <span>{notification.chainLabel}</span> : null}
                  </span>
                ) : null}
              </div>
              <button
                class="tx-toast-close"
                type="button"
                aria-label={t('Dismiss transaction notification')}
                onClick={() => props.onDismiss(notification.id)}
              >
                x
              </button>
            </div>
            {showTitle ? <strong class="tx-toast-title">{notification.title}</strong> : null}
            {notification.description ? <p class="tx-toast-description">{notification.description}</p> : null}
            {notification.recipient ? (
              <div class="tx-toast-hash tx-recipient-line">
                <span class="tx-recipient-label" title={notification.recipient}>
                  {t('Recipient')}: {notification.recipientLabel ?? notification.recipient}
                </span>
                <CopyIconButton value={notification.recipient} ariaLabel={t('Copy recipient address')} />
              </div>
            ) : null}
            {txId ? (
              <div class="tx-toast-hash">
                {notification.explorerUrl ? (
                  <a
                    class="tx-hash-link"
                    href={notification.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t('View transaction on block explorer')}
                  >
                    <span>{txIdLabel}</span>
                    {notification.explorerIconSrc ? (
                      <img class="explorer-link-icon" src={notification.explorerIconSrc} alt="" />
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
    </section>
  );
}
