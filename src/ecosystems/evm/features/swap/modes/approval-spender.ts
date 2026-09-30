import { getLoadedEvmFeatureProfiles } from '../../../config/chain-feature-profiles';
import { getRouteFiOnchainConfig } from '../../../domains/routefi/onchain/config';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import { isAggregatorChain } from '../../../domains/swap-aggregator/chain-support';
import type { Address } from '../../../domains/trading/types';

export interface ApprovalSpenderContext {
  chainId: number;
  quoteSide?: 'exactIn' | 'exactOut';
  unifiedMode?: 'standard' | 'parent-child' | 'internal';
}

/** 选币阶段尚无报价时的模式授权预读；实际提交仍消费报价的 approvalSpender。 */
export async function resolvePreloadApprovalSpender(input: ApprovalSpenderContext): Promise<Address | undefined> {
  if (isAggregatorChain(input.chainId)) {
    const { getAggregatorDeployment } = await import('../../../domains/swap-aggregator/config');
    return getAggregatorDeployment(input.chainId)?.contracts.SwapExecutor;
  }
  if (isUnifiedSwapRuntime(input.chainId)) {
    const profile = getLoadedEvmFeatureProfiles(input.chainId).unified;
    const mode = input.unifiedMode ?? 'standard';
    const compatibility = input.quoteSide === 'exactOut' && mode !== 'standard'
      && profile?.exactOutputCompatibility?.modes.includes(mode) ? profile.exactOutputCompatibility : undefined;
    return compatibility?.executor ?? profile?.executor;
  }
  const config = getRouteFiOnchainConfig(input.chainId);
  return config.enabled ? config.contracts.swapExecutor : undefined;
}
