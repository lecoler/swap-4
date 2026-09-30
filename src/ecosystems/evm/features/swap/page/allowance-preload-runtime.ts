import { ZERO_ADDRESS } from '../../../config/chains';
import { getLoadedEvmFeatureProfiles } from '../../../config/chain-feature-profiles';
import { getRouteFiOnchainConfig } from '../../../domains/routefi/onchain/config';
import type { Address } from '../../../domains/trading/types';
import { ensureSwapAllowanceSnapshot } from '../../../domains/wallet/swap-allowance-snapshot';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import { isAggregatorChain } from '../../../domains/swap-aggregator/chain-support';

export async function preloadOnchainAllowance(input: {
  chainId: number;
  owner: Address;
  token: Address;
  quoteSide?: 'exactIn' | 'exactOut';
  unifiedMode?: 'standard' | 'parent-child' | 'internal';
}): Promise<void> {
  if (input.token.toLowerCase() === ZERO_ADDRESS) return;
  if (isAggregatorChain(input.chainId)) {
    const { getAggregatorDeployment } = await import('../../../domains/swap-aggregator/config');
    const spender = getAggregatorDeployment(input.chainId)?.contracts.SwapExecutor;
    if (spender) await ensureSwapAllowanceSnapshot({ chainId: input.chainId, account: input.owner, token: input.token, spender });
    return;
  }
  const unifiedRuntime = isUnifiedSwapRuntime(input.chainId);
  const routeFiConfig = unifiedRuntime ? undefined : getRouteFiOnchainConfig(input.chainId);
  const unifiedProfile = unifiedRuntime
    ? getLoadedEvmFeatureProfiles(input.chainId).unified
    : undefined;
  const unifiedMode = input.unifiedMode ?? 'standard';
  const compatibility = input.quoteSide === 'exactOut'
    && unifiedMode !== 'standard'
    && unifiedProfile?.exactOutputCompatibility?.modes.includes(unifiedMode)
    ? unifiedProfile.exactOutputCompatibility
    : undefined;
  const spender = unifiedRuntime
    ? compatibility?.executor ?? unifiedProfile?.executor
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
