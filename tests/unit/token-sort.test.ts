import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { tokenKey } from '../../src/ecosystems/evm/domains/tokens/token-selector-model';
import { sortTokensForSelector } from '../../src/ecosystems/evm/domains/tokens/token-sort';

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

const listedA = token('AAA', '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
const listedB = token('BBB', '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
const customOld = token('OLD', '0x1111111111111111111111111111111111111111', true, 100);
const customNew = token('NEW', '0x2222222222222222222222222222222222222222', true, 200);

describe('token sort', () => {
  it('sorts positive balances first by raw balance desc', () => {
    const sorted = sortTokensForSelector([listedA, customOld, listedB, customNew], {
      [tokenKey(listedB)]: { raw: 20n, formatted: '20' },
      [tokenKey(customOld)]: { raw: 5n, formatted: '5' },
    });

    expect(sorted.map((item) => item.symbol)).toEqual(['BBB', 'OLD', 'NEW', 'AAA']);
  });

  it('sorts imported tokens newest first before listed tokens when no balances exist', () => {
    const sorted = sortTokensForSelector([listedA, customOld, listedB, customNew], {});

    expect(sorted.map((item) => item.symbol)).toEqual(['NEW', 'OLD', 'AAA', 'BBB']);
  });
});
