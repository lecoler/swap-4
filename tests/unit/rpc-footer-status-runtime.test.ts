import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyRpcProbeSummaries,
  clearActiveRpcEndpointsForTests,
  markActiveRpcEndpoint,
} from '../../src/ecosystems/evm/domains/rpc/rpc-health-store';
import {
  clearRpcSelectionForTests,
  setSelectedRpcEndpointsForTests,
  type RuntimeRpcEndpoint,
} from '../../src/ecosystems/evm/domains/rpc/rpc-selector';
import {
  readRpcFooterStatus,
  subscribeRpcFooterStatus,
} from '../../src/ecosystems/evm/runtime/rpc-footer-status-runtime';

const CHAIN_ID = 56;
const endpoints: RuntimeRpcEndpoint[] = [
  {
    id: 'primary',
    chainId: CHAIN_ID,
    kind: 'http',
    source: 'configured',
    label: 'Primary',
    url: 'https://primary.example',
  },
  {
    id: 'backup',
    chainId: CHAIN_ID,
    kind: 'http',
    source: 'configured',
    label: 'Backup',
    url: 'https://backup.example',
  },
];

describe('RPC footer status runtime', () => {
  beforeEach(() => {
    sessionStorage.clear();
    clearRpcSelectionForTests();
    clearActiveRpcEndpointsForTests();
    setSelectedRpcEndpointsForTests(CHAIN_ID, endpoints);
    applyRpcProbeSummaries(CHAIN_ID, [
      { endpointId: 'primary', successCount: 4, medianRttMs: 120, headLag: 0 },
      { endpointId: 'backup', successCount: 4, medianRttMs: 480, headLag: 0 },
    ]);
  });

  it('shows the ranked primary endpoint before a RouteFi endpoint is selected', () => {
    expect(readRpcFooterStatus(CHAIN_ID)).toEqual({
      id: 'primary',
      latencyMs: 120,
      unavailable: false,
    });
  });

  it('switches to the successful fallback endpoint and publishes its own latency', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRpcFooterStatus(CHAIN_ID, listener);

    markActiveRpcEndpoint(CHAIN_ID, 'backup');

    expect(listener).toHaveBeenLastCalledWith({
      id: 'backup',
      latencyMs: 480,
      unavailable: false,
    });
    unsubscribe();
  });
});
