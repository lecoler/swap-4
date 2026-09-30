import { getKnownAggregatorDeployment } from '../../../domains/swap-aggregator/config';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import type { OnchainSubmissionNamespace } from '../../../domains/wallet/onchain-submit-tracking';

/** 历史待确认交易按原命名空间恢复，不随当前报价来源迁移。 */
export function submissionNamespacesForChain(chainId: number): OnchainSubmissionNamespace[] {
  const namespaces: OnchainSubmissionNamespace[] = [];
  if (getKnownAggregatorDeployment(chainId)) namespaces.push('swap-aggregator');
  namespaces.push(isUnifiedSwapRuntime(chainId) ? 'unified' : 'routefi');
  return namespaces;
}
