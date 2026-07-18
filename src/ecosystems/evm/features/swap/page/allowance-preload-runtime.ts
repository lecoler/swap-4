import { ZERO_ADDRESS } from '../../../config/chains';
import { getRouteFiOnchainConfig } from '../../../domains/routefi/onchain/config';
import type { Address } from '../../../domains/routefi/types';
import { ensureAllowanceReady } from '../../../domains/wallet/allowance-readiness';

export async function preloadRouteFiAllowance(input: {
  chainId: number;
  owner: Address;
  token: Address;
}): Promise<void> {
  if (input.token.toLowerCase() === ZERO_ADDRESS) return;
  const config = getRouteFiOnchainConfig(input.chainId);
  if (!config.enabled) return;
  await ensureAllowanceReady({
    chainId: input.chainId,
    owner: input.owner,
    token: input.token,
    spender: config.contracts.swapExecutor,
  });
}
