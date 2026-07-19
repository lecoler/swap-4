import { describe, expect, it } from 'vitest';
import { preloadRouteFiRouteDiscoveryRuntime } from '../../src/ecosystems/evm/features/swap/page/use-routefi-route-discovery-effect';
import { preloadSelectionOrchestratorRuntime } from '../../src/ecosystems/evm/features/swap/page/use-selection-orchestrator-effect';

describe('swap runtime preload', () => {
  it('deduplicates selection and RouteFi discovery dynamic imports', async () => {
    const firstSelection = preloadSelectionOrchestratorRuntime();
    const secondSelection = preloadSelectionOrchestratorRuntime();
    const firstDiscovery = preloadRouteFiRouteDiscoveryRuntime();
    const secondDiscovery = preloadRouteFiRouteDiscoveryRuntime();

    expect(secondSelection).toBe(firstSelection);
    expect(secondDiscovery).toBe(firstDiscovery);
    await Promise.all([firstSelection, firstDiscovery]);
  });
});
