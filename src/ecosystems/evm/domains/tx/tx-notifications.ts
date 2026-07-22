export type TxNotificationStatus = 'submitting' | 'submitted' | 'success' | 'failed';

export interface TxNotification {
  id: string;
  chainId: number;
  title: string;
  description?: string;
  txHash?: `0x${string}`;
  status: TxNotificationStatus;
  recipient?: string;
  createdAt: number;
}

type TxNotificationDraft = Omit<TxNotification, 'id' | 'createdAt'> & {
  id?: string;
  createdAt?: number;
};

type Listener = () => void;

const MAX_NOTIFICATIONS = 5;
let notifications: TxNotification[] = [];
const listeners = new Set<Listener>();

function createNotificationId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `tx_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function emitChange(): void {
  listeners.forEach((listener) => listener());
}

export function subscribeTxNotifications(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getTxNotifications(): TxNotification[] {
  return notifications;
}

export function clearTxNotifications(): void {
  notifications = [];
  emitChange();
}

export function notifyTx(draft: TxNotificationDraft): TxNotification {
  const next: TxNotification = {
    ...draft,
    id: draft.id ?? createNotificationId(),
    createdAt: draft.createdAt ?? Date.now(),
  };
  notifications = [next, ...notifications.filter((item) => item.id !== next.id)].slice(0, MAX_NOTIFICATIONS);
  emitChange();
  return next;
}

export function updateTxNotification(id: string, patch: Partial<Omit<TxNotification, 'id' | 'createdAt'>>): TxNotification | undefined {
  let updated: TxNotification | undefined;
  notifications = notifications.map((item) => {
    if (item.id !== id) return item;
    updated = { ...item, ...patch };
    return updated;
  });
  if (updated) emitChange();
  return updated;
}

export function dismissTxNotification(id: string): void {
  const next = notifications.filter((item) => item.id !== id);
  if (next.length === notifications.length) return;
  notifications = next;
  emitChange();
}

export function notifyTxSubmitting(draft: Omit<TxNotificationDraft, 'status'>): TxNotification {
  return notifyTx({ ...draft, status: 'submitting' });
}

export function notifyTxSubmitted(draft: Omit<TxNotificationDraft, 'status'>): TxNotification {
  return notifyTx({ ...draft, status: 'submitted' });
}

export function notifyTxSuccess(id: string, patch: Partial<Omit<TxNotification, 'id' | 'createdAt' | 'status'>> = {}): TxNotification | undefined {
  return updateTxNotification(id, { ...patch, status: 'success' });
}

export function notifyTxFailed(id: string, patch: Partial<Omit<TxNotification, 'id' | 'createdAt' | 'status'>> = {}): TxNotification | undefined {
  return updateTxNotification(id, { ...patch, status: 'failed' });
}
