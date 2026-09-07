import type { SiteFooterNodeStatus } from '../../../shared/components/SiteFooter';
import {
  getActiveRpcEndpointId,
  getRpcEndpointHealth,
  getRpcEndpointRuntimeLatency,
  isRpcEndpointCoolingDown,
  subscribeRpcHealth,
} from '../domains/rpc/rpc-health-store';
import { getSelectedRpcEndpoints } from '../domains/rpc/rpc-selector';

function readRpcFooterStatus(chainId: number): SiteFooterNodeStatus {
  const endpoints = getSelectedRpcEndpoints(chainId).filter((endpoint) => !endpoint.disabled);
  const activeEndpointId = getActiveRpcEndpointId(chainId);
  const available = endpoints.filter((candidate) => !isRpcEndpointCoolingDown(chainId, candidate.id));
  const endpoint = available.find((candidate) => candidate.id === activeEndpointId) ?? available[0] ?? endpoints[0];
  if (!endpoint) return { unavailable: true };
  const health = getRpcEndpointHealth(chainId, endpoint.id);
  const runtimeLatency = getRpcEndpointRuntimeLatency(chainId, endpoint.id);
  return {
    id: endpoint.id,
    latencyMs: runtimeLatency?.medianRttMs ?? health?.medianRttMs,
    unavailable: isRpcEndpointCoolingDown(chainId, endpoint.id),
  };
}

export function subscribeRpcFooterStatus(
  chainId: number,
  listener: (status: SiteFooterNodeStatus) => void,
): () => void {
  const emit = () => listener(readRpcFooterStatus(chainId));
  const unsubscribeHealth = subscribeRpcHealth(chainId, emit);
  emit();
  return unsubscribeHealth;
}

export { readRpcFooterStatus };
