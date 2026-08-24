import { ZERO_ADDRESS } from '../../../config/chains';
import { getLoadedEvmFeatureProfiles } from '../../../config/chain-feature-profiles';
import { getRouteFiOnchainConfig } from '../../../domains/routefi/onchain/config';
import type { Address } from '../../../domains/routefi/types';
import { ensureSwapAllowanceSnapshot } from '../../../domains/wallet/swap-allowance-snapshot';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';

export async function preloadOnchainAllowance(input: {
  chainId: number;
  owner: Address;
  token: Address;
}): Promise<void> {
  if (input.token.toLowerCase() === ZERO_ADDRESS) return;
  const unifiedRuntime = isUnifiedSwapRuntime(input.chainId);
  const routeFiConfig = unifiedRuntime ? undefined : getRouteFiOnchainConfig(input.chainId);
  const spender = unifiedRuntime
    ? getLoadedEvmFeatureProfiles(input.chainId).unified?.executor
    : routeFiConfig?.enabled
      ? routeFiConfig.contracts.swapExecutor
      : undefined;
  if (!spender) return;
  await ensureSwapAllowanceSnapshot({
    chainId: input.chainId,
    account: input.owner,
    token: input.token,
    spender,
  });
}
