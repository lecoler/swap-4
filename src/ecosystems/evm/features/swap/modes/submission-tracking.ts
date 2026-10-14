import { getKnownAggregatorDeployment } from '../../../domains/swap-aggregator/config';
import type { OnchainSubmissionNamespace } from '../../../domains/wallet/onchain-submit-tracking';

const PREVIOUS_SUBMISSION_NAMESPACES: Readonly<Partial<Record<number, OnchainSubmissionNamespace>>> = { 56: 'unified' };

/** 历史待确认交易按原命名空间恢复，不随当前报价来源迁移。 */
export function submissionNamespacesForChain(chainId: number): OnchainSubmissionNamespace[] {
  const namespaces: OnchainSubmissionNamespace[] = [];
  if (getKnownAggregatorDeployment(chainId)) namespaces.push('swap-aggregator');
  namespaces.push(PREVIOUS_SUBMISSION_NAMESPACES[chainId] ?? 'routefi');
  return namespaces;
}
