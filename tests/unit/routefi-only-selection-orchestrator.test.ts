import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const aggregateRead = vi.hoisted(() =>
  vi.fn(async () => ({ items: {}, values: {} })),
);

vi.mock('../../src/ecosystems/evm/domains/rpc/aggregate-read-plan', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('../../src/ecosystems/evm/domains/rpc/aggregate-read-plan')
  >();
  return { ...actual, executeAggregateReadPlan: aggregateRead };
});

import { runRouteFiOnlySelectionOrchestrator } from '../../src/ecosystems/evm/features/swap/orchestration/routefi-only-selection-orchestrator';

const eth: Token = {
  chainId: 42161,
  address: ZERO_ADDRESS,
  symbol: 'ETH',
  name: 'Ether',
  decimals: 18,
};

const weth: Token = {
  chainId: 42161,
  address: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
  symbol: 'WETH',
  name: 'Wrapped Ether',
  decimals: 18,
};

const usdc: Token = {
  chainId: 42161,
  address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
};

afterEach(() => {
  aggregateRead.mockClear();
});

describe('RouteFi-only selection orchestrator', () => {
  it('keeps native wrapping local while skipping chain pool detection', async () => {
    const result = await runRouteFiOnlySelectionOrchestrator({
      chainId: 42161,
      tokenIn: eth,
      tokenOut: weth,
    });

    expect(result.mode).toBe('native-wrap');
    expect(result.poolKinds).toEqual({
      [ZERO_ADDRESS]: 'routefi',
      [weth.address.toLowerCase()]: 'routefi',
    });
    expect(aggregateRead).toHaveBeenCalledWith(expect.objectContaining({
      chainId: 42161,
      source: 'selection-orchestrator:routefi-only',
    }));
  });

  it('selects the shared RouteFi mode without loading a pool capability', async () => {
    const result = await runRouteFiOnlySelectionOrchestrator({
      chainId: 42161,
      tokenIn: eth,
      tokenOut: usdc,
    });

    expect(result.mode).toBe('routefi');
    expect(result.internalMatch).toBeUndefined();
    expect(result.poolKinds[usdc.address.toLowerCase()]).toBe('routefi');
  });
});
