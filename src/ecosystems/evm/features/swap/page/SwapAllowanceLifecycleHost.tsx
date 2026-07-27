import type { TradeRecord } from '../../../domains/history/trade-history';
import type {
  SwapAllowanceContext,
  SwapAllowanceSnapshot,
} from '../../../domains/wallet/swap-allowance-snapshot';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { useSwapAllowanceLifecycle } from './use-swap-allowance-lifecycle';
import { useSwapApprovalTracking } from './use-swap-approval-tracking';

export function SwapAllowanceLifecycleHost(props: {
  context?: SwapAllowanceContext;
  enabled: boolean;
  gasSavingEnabled: boolean;
  wallet?: WalletState;
  onSnapshot: (snapshot: SwapAllowanceSnapshot) => void;
  onExplicitInvalidation: () => void;
  onTradeRecorded?: (record: TradeRecord) => void;
}) {
  useSwapAllowanceLifecycle({
    context: props.context,
    enabled: props.enabled,
    gasSavingEnabled: props.gasSavingEnabled,
    onSnapshot: props.onSnapshot,
    onExplicitInvalidation: props.onExplicitInvalidation,
  });
  useSwapApprovalTracking({
    wallet: props.wallet,
    onTradeRecorded: props.onTradeRecorded,
  });
  return null;
}
