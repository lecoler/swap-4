import '../fixtures/legacy-bsc-profile';
import { describe, expect, it } from 'vitest';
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

});
