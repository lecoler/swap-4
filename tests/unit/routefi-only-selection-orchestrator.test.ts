import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { PGP_WPGA_ADDRESS } from '../../src/ecosystems/evm/config/chain-addresses';
import { getCommonTokens } from '../../src/ecosystems/evm/domains/tokens/common-tokens';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

// Legacy selection compatibility only; production PGP now uses the aggregator.
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/chain-support', () => ({ isAggregatorChain: () => false }));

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

const pga: Token = {
  chainId: 860621,
  address: ZERO_ADDRESS,
  symbol: 'PGA',
  name: 'PGA',
  decimals: 18,
};

const wpga: Token = {
  chainId: 860621,
  address: PGP_WPGA_ADDRESS,
  symbol: 'WPGA',
  name: 'Wrapped PGA',
  decimals: 18,
};

const fist = getCommonTokens(860621).find((token) => token.symbol === 'FIST')!;

afterEach(() => {
  aggregateRead.mockClear();
});

describe('RouteFi-only selection orchestrator', () => {
  it('keeps native wrapping local while skipping chain pool detection', async () => {
    const result = await runRouteFiOnlySelectionOrchestrator({
      chainId: 860621,
      tokenIn: pga,
      tokenOut: wpga,
    });

    expect(result.mode).toBe('native-wrap');
    expect(result.poolKinds).toEqual({
      [ZERO_ADDRESS]: 'routefi',
      [wpga.address.toLowerCase()]: 'routefi',
    });
    expect(aggregateRead).toHaveBeenCalledWith(expect.objectContaining({
      chainId: 860621,
      source: 'selection-orchestrator:routefi-only',
    }));
  });

  it('selects the shared RouteFi mode without loading a pool capability', async () => {
    const result = await runRouteFiOnlySelectionOrchestrator({
      chainId: 860621,
      tokenIn: pga,
      tokenOut: fist,
    });

    expect(result.mode).toBe('routefi');
    expect(result.internalMatch).toBeUndefined();
    expect(result.poolKinds[fist.address.toLowerCase()]).toBe('routefi');
  });
});
