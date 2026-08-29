import { getChainAsset } from '../assets/asset-manifest';
import { getBlockExplorerTxUrl, getChain } from '../config/chains';
import type { TradeRecord } from '../domains/history/trade-history';
import { extractEvmTxHash } from '../domains/wallet/tx-hash';
import { compactAddress } from '../domains/tokens/address-format';
import { TradeHistoryDialogView } from '../../../shared/components/TradeHistoryDialogView';
import { DexProtocolIconGroup } from './DexProtocolIcon';

interface TradeHistoryDialogProps {
  open: boolean;
  records: TradeRecord[];
  onClose: () => void;
  onClear: () => void;
}

export function TradeHistoryDialog(props: TradeHistoryDialogProps) {
  return (
    <TradeHistoryDialogView
      open={props.open}
      records={props.records.map((record) => {
        const chain = getChain(record.chainId);
        const chainAsset = getChainAsset(record.chainId);
        const routeLabel = record.routeLabel ?? record.title;
        const routeIconLabel = Array.isArray(record.routeProtocols)
          ? record.routeProtocols.join(' -> ') || routeLabel
          : routeLabel;
        const txHash = extractEvmTxHash(record.txHash);
        return {
          id: record.id,
          status: record.status,
          createdAt: record.createdAt,
          title: record.title,
          description: record.description ? <DexProtocolIconGroup label={record.description} /> : undefined,
          tokenInSymbol: record.tokenInSymbol,
          tokenOutSymbol: record.tokenOutSymbol,
          amountIn: record.amountIn,
          amountOut: record.amountOut,
          executionPriceTokenSymbol: record.executionPriceTokenSymbol,
          executionPriceSide: record.executionPriceSide,
          executionPriceUsd: record.executionPriceUsd,
          routeLabel: record.routeLabel,
          routeContent: routeIconLabel ? <DexProtocolIconGroup label={routeIconLabel} /> : undefined,
          chainLabel: chain.name,
          chainIconSrc: chainAsset.src,
          txId: txHash,
          explorerUrl: txHash ? getBlockExplorerTxUrl(record.chainId, txHash) : undefined,
          explorerIconSrc: chain.blockExplorerIconSrc,
          recipient: record.recipient,
          recipientLabel: record.recipient ? compactAddress(record.recipient) : undefined,
        };
      })}
      onClose={props.onClose}
      onClear={props.onClear}
    />
  );
}
