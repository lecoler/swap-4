import { ZERO_ADDRESS } from '../../../config/chains';
import type { Address } from '../../../domains/trading/types';
import { ensureSwapAllowanceSnapshot } from '../../../domains/wallet/swap-allowance-snapshot';
import { resolvePreloadApprovalSpender, type ApprovalSpenderContext } from '../modes/approval-spender';

export async function preloadOnchainAllowance(input: ApprovalSpenderContext & {
  owner: Address;
  token: Address;
}): Promise<void> {
  if (input.token.toLowerCase() === ZERO_ADDRESS) return;
  const spender = await resolvePreloadApprovalSpender(input);
  if (!spender) return;
  await ensureSwapAllowanceSnapshot({
    chainId: input.chainId,
    account: input.owner,
    token: input.token,
    spender,
  });
}
