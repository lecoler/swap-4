import { getBlockExplorerTxUrl } from '../config/chains';
import { t } from '../shared/i18n';
import { compactAddress } from '../domains/tokens/address-format';
import { useTxNotifications } from '../domains/tx/use-tx-notifications';
import type { TxNotificationStatus } from '../domains/tx/tx-notifications';
import { CopyIconButton } from './CopyIconButton';
import { DexProtocolIconGroup } from './DexProtocolIcon';
import { ExplorerIcon } from './ExplorerIcon';

const statusKey: Record<TxNotificationStatus, string> = {
  submitting: 'txToast.submitting',
  submitted: 'txToast.submitted',
  success: 'txToast.success',
  failed: 'txToast.failed',
};

export function TxToast() {
  const { notifications, dismiss } = useTxNotifications();
  if (!notifications.length) return null;

  return (
    <section class="tx-toast-region" aria-label={t('txToast.regionLabel')} aria-live="polite">
      {notifications.map((notification) => {
        const explorerUrl = notification.txHash ? getBlockExplorerTxUrl(notification.chainId, notification.txHash) : undefined;
        return (
          <article class={`tx-toast tx-toast-${notification.status}`} key={notification.id}>
            <div class="tx-toast-head">
              <span class={`status-pill tx-toast-status-${notification.status}`}>{t(statusKey[notification.status])}</span>
              <button
                class="tx-toast-close"
                type="button"
                aria-label={t('txToast.dismiss')}
                onClick={() => dismiss(notification.id)}
              >
                ×
              </button>
            </div>
            <strong class="tx-toast-title">{notification.title}</strong>
            {notification.description ? (
              <p class="tx-toast-description">
                <DexProtocolIconGroup label={notification.description} />
              </p>
            ) : null}
            {notification.txHash ? (
              <div class="tx-toast-hash">
                {explorerUrl ? (
                  <a
                    class="tx-hash-link"
                    href={explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t('common.viewTxOnExplorer')}
                  >
                    <span>{compactAddress(notification.txHash)}</span>
                    <ExplorerIcon />
                  </a>
                ) : (
                  <span>{compactAddress(notification.txHash)}</span>
                )}
                <CopyIconButton value={notification.txHash} ariaLabel={t('txToast.copyHash')} />
              </div>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}
