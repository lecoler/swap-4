import { getChainAsset } from '../assets/asset-manifest';
import { getBlockExplorerTxUrl, getChain } from '../config/chains';
import { useTxNotifications } from '../domains/tx/use-tx-notifications';
import { extractEvmTxHash } from '../domains/wallet/tx-hash';
import { compactAddress } from '../domains/tokens/address-format';
import { TxToastView } from '../../../shared/components/TxToastView';

export function TxToast() {
  const { notifications, dismiss } = useTxNotifications();
  return (
    <TxToastView
      notifications={notifications.map((notification) => {
        const chain = getChain(notification.chainId);
        const chainAsset = getChainAsset(notification.chainId);
        const txHash = extractEvmTxHash(notification.txHash);
        return {
          id: notification.id,
          status: notification.status,
          title: notification.title,
          updatedAt: notification.updatedAt,
          chainLabel: chain.name,
          chainIconSrc: chainAsset.src,
          txId: txHash,
          explorerUrl: txHash ? getBlockExplorerTxUrl(notification.chainId, txHash) : undefined,
          explorerIconSrc: chain.blockExplorerIconSrc,
          recipient: notification.recipient,
          recipientLabel: notification.recipient ? compactAddress(notification.recipient) : undefined,
        };
      })}
      onDismiss={dismiss}
    />
  );
}
