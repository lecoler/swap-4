import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/domains/routefi/types';
import { tokenKey } from '../../src/domains/tokens/token-selector-model';
import { sortTokensForSelector } from '../../src/domains/tokens/token-sort';

function token(symbol: string, address: string, imported = false, importedAt?: number): Token {
  return {
    chainId: 56,
    address: address as `0x${string}`,
    symbol,
    name: symbol,
    decimals: 18,
    imported,
    importedAt,
  };
}

const backendA = token('AAA', '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
const backendB = token('BBB', '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
const customOld = token('OLD', '0x1111111111111111111111111111111111111111', true, 100);
const customNew = token('NEW', '0x2222222222222222222222222222222222222222', true, 200);

describe('token sort', () => {
  it('sorts positive balances first by raw balance desc', () => {
    const sorted = sortTokensForSelector([backendA, customOld, backendB, customNew], {
      [tokenKey(backendB)]: { raw: 20n, formatted: '20' },
      [tokenKey(customOld)]: { raw: 5n, formatted: '5' },
    });

    expect(sorted.map((item) => item.symbol)).toEqual(['BBB', 'OLD', 'NEW', 'AAA']);
  });

  it('sorts imported tokens newest first before backend tokens when no balances exist', () => {
    const sorted = sortTokensForSelector([backendA, customOld, backendB, customNew], {});

    expect(sorted.map((item) => item.symbol)).toEqual(['NEW', 'OLD', 'AAA', 'BBB']);
  });
});
