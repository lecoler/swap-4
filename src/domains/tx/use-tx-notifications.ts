import { useEffect, useState } from 'preact/hooks';
import {
  dismissTxNotification,
  getTxNotifications,
  subscribeTxNotifications,
  type TxNotification,
} from './tx-notifications';

export function useTxNotifications(): {
  notifications: TxNotification[];
  dismiss: (id: string) => void;
} {
  const [notifications, setNotifications] = useState<TxNotification[]>(() => getTxNotifications());

  useEffect(() => {
    // 订阅轻量内存 store，让全局 AppShell 能接收任意页面发出的交易提示。
    return subscribeTxNotifications(() => setNotifications([...getTxNotifications()]));
  }, []);

  return {
    notifications,
    dismiss: dismissTxNotification,
  };
}
