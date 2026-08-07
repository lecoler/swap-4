import { useCallback, useEffect, useRef } from 'preact/hooks';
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

export const TX_TOAST_AUTO_DISMISS_MS = 5_000;

const statusKey: Record<TxViewStatus, string> = {
  submitting: 'Submitting',
  submitted: 'Submitted',
  success: 'Success',
  failed: 'Failed',
};

type PauseReason = 'pointer' | 'focus';

function TxToastItem(props: {
  notification: TxNotificationView;
  onDismiss: (id: string) => void;
}) {
  const { notification } = props;
  const dismissRef = useRef(props.onDismiss);
  const notificationIdRef = useRef(notification.id);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  const startedAtRef = useRef(0);
  const remainingMsRef = useRef(TX_TOAST_AUTO_DISMISS_MS);
  const pauseReasonsRef = useRef(new Set<PauseReason>());
  const dismissedRef = useRef(false);

  dismissRef.current = props.onDismiss;
  notificationIdRef.current = notification.id;

  const clearTimer = useCallback(() => {
    if (timerRef.current === undefined) return;
    clearTimeout(timerRef.current);
    timerRef.current = undefined;
  }, []);

  const dismiss = useCallback(() => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    clearTimer();
    dismissRef.current(notificationIdRef.current);
  }, [clearTimer]);

  const scheduleDismiss = useCallback(() => {
    clearTimer();
    if (pauseReasonsRef.current.size > 0 || dismissedRef.current) return;
    startedAtRef.current = Date.now();
    timerRef.current = setTimeout(dismiss, Math.max(0, remainingMsRef.current));
  }, [clearTimer, dismiss]);

  const pause = useCallback((reason: PauseReason) => {
    if (pauseReasonsRef.current.has(reason)) return;
    pauseReasonsRef.current.add(reason);
    if (timerRef.current === undefined) return;
    remainingMsRef.current = Math.max(
      0,
      remainingMsRef.current - (Date.now() - startedAtRef.current),
    );
    clearTimer();
  }, [clearTimer]);

  const resume = useCallback((reason: PauseReason) => {
    if (!pauseReasonsRef.current.delete(reason)) return;
    if (pauseReasonsRef.current.size === 0) scheduleDismiss();
  }, [scheduleDismiss]);

  useEffect(() => {
    dismissedRef.current = false;
    remainingMsRef.current = TX_TOAST_AUTO_DISMISS_MS;
    scheduleDismiss();
    return clearTimer;
  }, [
    clearTimer,
    notification.id,
    notification.status,
    notification.updatedAt,
    scheduleDismiss,
  ]);

  const txId = normalizeTxId(notification.txId);
  const txIdLabel = notification.txIdLabel ?? (txId ? compactTxId(txId) : undefined);
  const statusLabel = t(statusKey[notification.status]);
  const showTitle = notification.title.trim() && notification.title.trim() !== statusLabel;
  const showChain = Boolean(notification.chainLabel || notification.chainIconSrc);

  return (
    <article
      class={`tx-toast tx-toast-${notification.status}`}
      onPointerEnter={() => pause('pointer')}
      onPointerLeave={() => resume('pointer')}
      onFocusCapture={() => pause('focus')}
      onBlurCapture={(event) => {
        const nextTarget = event.relatedTarget;
        if (nextTarget && event.currentTarget.contains(nextTarget as Node)) return;
        resume('focus');
      }}
    >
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
          onClick={dismiss}
        >
          x
        </button>
      </div>
      {showTitle ? <strong class="tx-toast-title">{notification.title}</strong> : null}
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
}

export function TxToastView(props: TxToastViewProps) {
  if (!props.notifications.length) return null;

  return (
    <section class="tx-toast-region" aria-label={t('On-chain transaction notifications')} aria-live="polite">
      {props.notifications.map((notification) => (
        <TxToastItem
          key={notification.id}
          notification={notification}
          onDismiss={props.onDismiss}
        />
      ))}
    </section>
  );
}
