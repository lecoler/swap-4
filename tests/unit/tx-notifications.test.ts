import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearTxNotifications,
  dismissTxNotification,
  getTxNotifications,
  notifyTx,
  notifyTxFailed,
  notifyTxSubmitted,
  notifyTxSuccess,
  subscribeTxNotifications,
} from '../../src/ecosystems/evm/domains/tx/tx-notifications';

describe('tx notifications', () => {
  afterEach(() => {
    clearTxNotifications();
  });

  it('adds and keeps the latest transaction notifications first', () => {
    notifyTxSubmitted({ id: 'tx_1', chainId: 56, title: '添加流动性', txHash: `0x${'a'.repeat(64)}` });
    notifyTxSubmitted({ id: 'tx_2', chainId: 56, title: '领取收益', txHash: `0x${'b'.repeat(64)}` });

    expect(getTxNotifications().map((item) => item.id)).toEqual(['tx_2', 'tx_1']);
  });

  it('updates and hides a notification', () => {
    notifyTx({ id: 'tx_1', chainId: 56, title: '撤出流动性', status: 'submitted' });

    notifyTxSuccess('tx_1', { txHash: `0x${'c'.repeat(64)}` });
    expect(getTxNotifications()[0]).toMatchObject({ status: 'success', txHash: `0x${'c'.repeat(64)}` });

    dismissTxNotification('tx_1');
    expect(getTxNotifications()).toEqual([]);
  });

  it('shows a hidden notification again when its transaction status updates', () => {
    notifyTxSubmitted({ id: 'tx_1', chainId: 56, title: '交易' });
    const submittedAt = getTxNotifications()[0].updatedAt;

    dismissTxNotification('tx_1');
    expect(getTxNotifications()).toEqual([]);

    notifyTxSuccess('tx_1');
    expect(getTxNotifications()).toHaveLength(1);
    expect(getTxNotifications()[0]).toMatchObject({ id: 'tx_1', status: 'success' });
    expect(getTxNotifications()[0].updatedAt).toBeGreaterThan(submittedAt);
  });

  it('notifies subscribers when records change', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTxNotifications(listener);

    notifyTxFailed('missing');
    expect(listener).not.toHaveBeenCalled();

    notifyTxSubmitted({ id: 'tx_1', chainId: 56, title: '交易' });
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    notifyTxSubmitted({ id: 'tx_2', chainId: 56, title: '交易' });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
