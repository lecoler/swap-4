import { ZERO_ADDRESS } from '../../../config/chains';
import { getRouteFiOnchainConfig } from '../../../domains/routefi/onchain/config';
import type { Address } from '../../../domains/routefi/types';
import { ensureSwapAllowanceSnapshot } from '../../../domains/wallet/swap-allowance-snapshot';
import { BSC_UNIFIED_V7_PROFILE } from '../../../domains/unified/chains/bsc/profile';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';

export async function preloadRouteFiAllowance(input: {
  chainId: number;
  owner: Address;
  token: Address;
}): Promise<void> {
  if (input.token.toLowerCase() === ZERO_ADDRESS) return;
  const config = getRouteFiOnchainConfig(input.chainId);
  if (!config.enabled) return;
  await ensureSwapAllowanceSnapshot({
    chainId: input.chainId,
    account: input.owner,
    token: input.token,
    spender: isUnifiedSwapRuntime(input.chainId) ? BSC_UNIFIED_V7_PROFILE.executor : config.contracts.swapExecutor,
  });
}
