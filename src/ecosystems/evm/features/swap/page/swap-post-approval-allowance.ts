import type { TxPayload } from '../../../domains/routefi/types';
import { refreshSwapAllowanceFromApproveTx } from '../../../domains/wallet/swap-allowance-snapshot';
import { createSelectedWalletPublicClient } from '../../../domains/wallet/wallet-client';
import type { WalletState } from '../../../domains/wallet/wallet-types';

export async function refreshPostApprovalAllowance(input: {
  wallet: WalletState;
  approveTx?: TxPayload;
}) {
  const refreshInput = {
    chainId: input.wallet.chainId,
    account: input.wallet.account,
    approveTx: input.approveTx,
  };
  try {
    // The wallet Provider can observe the receipt before the selected public RPC.
    // Read the resulting allowance from that Provider first so exact approvals do
    // not consume a stale pre-approval snapshot.
    return await refreshSwapAllowanceFromApproveTx({
      ...refreshInput,
      client: createSelectedWalletPublicClient(input.wallet),
    });
  } catch {
    // Some wallets do not proxy read-only eth_call requests.
    return refreshSwapAllowanceFromApproveTx(refreshInput);
  }
}
