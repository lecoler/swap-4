import '../fixtures/legacy-bsc-profile';
import { describe, expect, it } from 'vitest';
import {
  buildV2ChildRouteCacheKey,
  type V2ChildRouteCacheContext,
} from '../../src/ecosystems/evm/domains/quotes/cache/v2-child-route-cache';
import { resolveV2ExecutionSlippageBps } from '../../src/ecosystems/evm/domains/quotes/v2-child/v2-child-types';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import {
  resolveInternalMatchFromPoolKinds,
  resolveLocalSelectionContext,
  resolveSelectionMode,
} from '../../src/ecosystems/evm/features/swap/orchestration/local-selection';

const common: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  decimals: 18,
};
const base: Token = {
  chainId: 56,
  address: '0xbb73BB2505AC4643d5C0a99c2A1F34B3DfD09D11',
  symbol: 'BASE',
  decimals: 18,
};
const child: Token = {
  chainId: 56,
  address: '0x64E4fea6e4F3637025c7Bcd878E2B238B01f7D4e',
  symbol: 'insurance',
  decimals: 18,
  v2Routing: {
    routerAddress: '0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4',
    additionalBaseAddresses: [
      '0xbb73BB2505AC4643d5C0a99c2A1F34B3DfD09D11',
    ],
  },
};

describe('evm-v2-child routing', () => {
  it('selects V2 after internal pools and before RouteFi', () => {
    const local = resolveLocalSelectionContext({
      chainId: 56,
      tokenIn: common,
      tokenOut: child,
    });
    expect(resolveSelectionMode({
      local,
      tokenIn: common,
      tokenOut: child,
      poolKinds: {
        [common.address.toLowerCase()]: 'routefi',
        [child.address.toLowerCase()]: 'routefi',
      },
      v2RoutingEnabled: true,
    })).toBe('evm-v2-child');
    expect(resolveSelectionMode({
      local,
      tokenIn: common,
      tokenOut: child,
      poolKinds: {
        [common.address.toLowerCase()]: 'routefi',
        [child.address.toLowerCase()]: 'fourmeme',
      },
      v2RoutingEnabled: true,
    })).toBe('fourmeme');
    expect(resolveSelectionMode({
      local,
      tokenIn: common,
      tokenOut: child,
      poolKinds: {
        [common.address.toLowerCase()]: 'routefi',
        [child.address.toLowerCase()]: 'cheese',
      },
      v2RoutingEnabled: true,
    })).toBe('cheese');
    expect(resolveInternalMatchFromPoolKinds({
      mode: 'cheese',
      tokenIn: common,
      tokenOut: child,
      poolKinds: { [child.address.toLowerCase()]: 'cheese' },
    })).toEqual({
      kind: 'cheese',
      mainTokenAddress: child.address.toLowerCase(),
      raisedTokenAddress: common.address,
      isSell: false,
    });
    expect(resolveSelectionMode({
      local,
      tokenIn: common,
      tokenOut: child,
      poolKinds: {},
      v2RoutingEnabled: false,
    })).toBe('unified');
  });

  it('selects V2 for a direct configured base-to-child pair', () => {
    expect(resolveSelectionMode({
      local: resolveLocalSelectionContext({
        chainId: 56,
        tokenIn: base,
        tokenOut: child,
      }),
      tokenIn: base,
      tokenOut: child,
      poolKinds: {
        [base.address.toLowerCase()]: 'routefi',
        [child.address.toLowerCase()]: 'routefi',
      },
      v2RoutingEnabled: true,
    })).toBe('evm-v2-child');
  });

  it('isolates cached paths by quote kind, ABI and Base set', () => {
    const context: V2ChildRouteCacheContext = {
      chainId: 56,
      handlerAddress: '0xa270A777C2E834719b3311f929eDA4160F4AA7F8',
      handlerAbiVersion: 'v2-routing-v1',
      cacheSchemaVersion: 2,
      tokenListVersion: '20260727T144403Z',
      routerAddress: child.v2Routing!.routerAddress,
      tokenIn: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
      tokenOut: child.address,
      quoteKind: 0,
      baseTokens: child.v2Routing!.additionalBaseAddresses,
    };
    const key = buildV2ChildRouteCacheKey(context);
    expect(buildV2ChildRouteCacheKey({
      ...context,
      quoteKind: 1,
    })).not.toBe(key);
    expect(buildV2ChildRouteCacheKey({
      ...context,
      handlerAbiVersion: 'v2-routing-v2',
    })).not.toBe(key);
    expect(buildV2ChildRouteCacheKey({
      ...context,
      baseTokens: [],
    })).not.toBe(key);
    expect(buildV2ChildRouteCacheKey({
      ...context,
      tokenListVersion: '20260728T000000Z',
    })).not.toBe(key);
  });

  it('adds the private 100 BPS buffer only to V2 execution slippage', () => {
    expect(resolveV2ExecutionSlippageBps(100)).toBe(200);
    expect(resolveV2ExecutionSlippageBps(250)).toBe(350);
    expect(() => resolveV2ExecutionSlippageBps(9_900)).toThrow(
      'V2_SLIPPAGE_OUT_OF_RANGE',
    );
    expect(() => resolveV2ExecutionSlippageBps(9_901)).toThrow(
      'V2_SLIPPAGE_OUT_OF_RANGE',
    );
  });
});
