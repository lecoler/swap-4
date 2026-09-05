import { beforeEach, describe, expect, it, vi } from 'vitest';
import { preloadInitialEvmRoute } from '../../src/ecosystems/evm/evm-route-bootstrap';

const bootstrapMocks = vi.hoisted(() => ({
  loadFeatureProfiles: vi.fn(async () => undefined),
  SwapPage: vi.fn(() => null),
  LiquidityPage: vi.fn(() => null),
  TransactionRecordsPage: vi.fn(() => null),
}));

vi.mock('../../src/ecosystems/evm/config/chain-feature-profiles', () => ({
  loadEvmChainFeatureProfiles: bootstrapMocks.loadFeatureProfiles,
}));

vi.mock('../../src/ecosystems/evm/features/swap/page/SwapPage', () => ({
  SwapPage: bootstrapMocks.SwapPage,
}));

vi.mock('../../src/ecosystems/evm/features/liquidity/page/LiquidityPage', () => ({
  LiquidityPage: bootstrapMocks.LiquidityPage,
}));

vi.mock('../../src/shared/transaction-records/TransactionRecordsPage', () => ({
  TransactionRecordsPage: bootstrapMocks.TransactionRecordsPage,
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
      'unified',
      'handlerProfile',
    ]);
  });

  it('normalizes trailing slashes and unknown paths to the swap route', async () => {
    await expect(preloadInitialEvmRoute('/swap/', 56, false)).resolves.toEqual({
      id: 'swap',
      component: bootstrapMocks.SwapPage,
    });
    await expect(preloadInitialEvmRoute('/unknown', 56, false)).resolves.toEqual({
      id: 'swap',
      component: bootstrapMocks.SwapPage,
    });
    expect(bootstrapMocks.loadFeatureProfiles).not.toHaveBeenCalled();
  });

  it('loads only the liquidity profiles for the detected liquidity route', async () => {
    const result = await preloadInitialEvmRoute('/liquidity/', 8453, true);

    expect(result).toEqual({ id: 'liquidity', component: bootstrapMocks.LiquidityPage });
    expect(bootstrapMocks.loadFeatureProfiles).toHaveBeenCalledOnce();
    expect(bootstrapMocks.loadFeatureProfiles).toHaveBeenCalledWith(8453, [
      'tokens',
      'gas',
      'liquidity',
    ]);
  });

  it('loads the transaction page without warming any feature profile', async () => {
    const result = await preloadInitialEvmRoute('/transactions', 56, true);

    expect(result).toEqual({
      id: 'transactions',
      component: bootstrapMocks.TransactionRecordsPage,
    });
    expect(bootstrapMocks.loadFeatureProfiles).not.toHaveBeenCalled();
  });
});
