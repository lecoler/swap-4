import { beforeEach, describe, expect, it, vi } from 'vitest';
import { preloadInitialEvmRoute } from '../../src/ecosystems/evm/evm-route-bootstrap';

const bootstrapMocks = vi.hoisted(() => ({
  loadFeatureProfiles: vi.fn(async () => undefined),
  SwapPage: vi.fn(() => null),
}));

vi.mock('../../src/ecosystems/evm/config/chain-feature-profiles', () => ({
  loadEvmChainFeatureProfiles: bootstrapMocks.loadFeatureProfiles,
}));

vi.mock('../../src/ecosystems/evm/pages/swap/SwapPage', () => ({
  SwapPage: bootstrapMocks.SwapPage,
}));

describe('EVM route bootstrap', () => {
  beforeEach(() => {
    bootstrapMocks.loadFeatureProfiles.mockClear();
  });

  it('warms the route component without loading a speculative chain profile', async () => {
    const result = await preloadInitialEvmRoute('/swap', 56, false);

    expect(result).toEqual({ id: 'swap', component: bootstrapMocks.SwapPage });
    expect(bootstrapMocks.loadFeatureProfiles).not.toHaveBeenCalled();
  });

  it('loads the detected chain profile together with the initial swap route', async () => {
    await preloadInitialEvmRoute('/swap', 56, true);

    expect(bootstrapMocks.loadFeatureProfiles).toHaveBeenCalledOnce();
    expect(bootstrapMocks.loadFeatureProfiles).toHaveBeenCalledWith(56, [
      'tokens',
      'gas',
      'routeFi',
      'handlerProfile',
    ]);
  });
});
