import { getChainAsset } from '../assets/asset-manifest';
import { getBlockExplorerTxUrl, getChain } from '../config/chains';
import type { TradeRecord } from '../domains/history/trade-history';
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
          routeLabel: record.routeLabel,
          routeContent: routeLabel ? <DexProtocolIconGroup label={routeLabel} /> : undefined,
          chainLabel: chain.name,
          chainIconSrc: chainAsset.src,
          txId: record.txHash,
          explorerUrl: record.txHash ? getBlockExplorerTxUrl(record.chainId, record.txHash) : undefined,
        };
      })}
      onClose={props.onClose}
      onClear={props.onClear}
    />
  );
}
