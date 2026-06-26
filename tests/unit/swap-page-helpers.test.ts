import { describe, expect, it } from 'vitest';
import {
  buildKnownHandlerPoolKinds,
  isPricePoolKindsReadyForSwap,
  sameTokenAddress,
} from '../../src/features/swap/page/swap-page-helpers';
import type { Token } from '../../src/domains/routefi/types';

const tokenA: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'A',
  name: 'Token A',
  decimals: 18,
};

describe('swap page helpers', () => {
  it('keeps known handler pool kinds by lower-case token address', () => {
    const result = buildKnownHandlerPoolKinds([tokenA], undefined, {
      '0x1111111111111111111111111111111111111111': 'routefi',
    });

    expect(result).toEqual({
      '0x1111111111111111111111111111111111111111': 'routefi',
    });
  });

  it('fills missing handler pool kinds as routefi when requested', () => {
    expect(buildKnownHandlerPoolKinds([tokenA], undefined, undefined, true)).toEqual({
      '0x1111111111111111111111111111111111111111': 'routefi',
    });
  });

  it('treats display quote as price pool kind readiness fallback', () => {
    expect(
      isPricePoolKindsReadyForSwap({
        selectionPoolTypeKey: '56:0x1:0x2',
        selectionPoolKindReadyKey: '',
        hasDisplayQuoteResult: true,
      }),
    ).toBe(true);
  });

  it('compares token addresses case-insensitively', () => {
    expect(
      sameTokenAddress('0xAa000000000000000000000000000000000000Aa', '0xaa000000000000000000000000000000000000aa'),
    ).toBe(true);
  });
});
