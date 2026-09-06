import type { TradeRecord } from '../../domains/history/trade-history';
import type { GasSpeedOverrides } from '../../domains/wallet/gas-overrides';
import type { WalletState } from '../../domains/wallet/wallet-types';

export interface ApprovalManagementDialogProps {
  open: boolean;
  chainId: number;
  wallet: WalletState;
  gasOverrides?: GasSpeedOverrides;
  onClose: () => void;
  onBack?: () => void;
  onTradeRecorded?: (record: TradeRecord) => void;
}
