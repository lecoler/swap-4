import { getChainAsset } from '../assets/asset-manifest';
import { getBlockExplorerTxUrl, getChain } from '../config/chains';
import { useTxNotifications } from '../domains/tx/use-tx-notifications';
import { TxToastView } from '../../../shared/components/TxToastView';
import { DexProtocolIconGroup } from './DexProtocolIcon';

export function TxToast() {
  const { notifications, dismiss } = useTxNotifications();
  return (
    <TxToastView
      notifications={notifications.map((notification) => {
        const chain = getChain(notification.chainId);
        const chainAsset = getChainAsset(notification.chainId);
        return {
          id: notification.id,
          status: notification.status,
          title: notification.title,
          description: notification.description ? <DexProtocolIconGroup label={notification.description} /> : undefined,
          chainLabel: chain.name,
          chainIconSrc: chainAsset.src,
          txId: notification.txHash,
          explorerUrl: notification.txHash ? getBlockExplorerTxUrl(notification.chainId, notification.txHash) : undefined,
        };
      })}
      onDismiss={dismiss}
    />
  );
}
