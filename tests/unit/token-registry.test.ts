import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { buildTokenRegistry, findTokenInRegistry } from '../../src/ecosystems/evm/domains/tokens/token-registry';

const listedUsdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT-LISTED',
  decimals: 18,
};

describe('token registry', () => {
  it('keeps base token priority and adds common tokens', () => {
    const registry = buildTokenRegistry(56, [listedUsdt], []);

    expect(findTokenInRegistry(registry, listedUsdt.address)?.symbol).toBe('USDT-LISTED');
    expect(findTokenInRegistry(registry, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c')?.symbol).toBe('WBNB');
  });

  it('adds custom tokens and deduplicates address casing', () => {
    const custom: Token = {
      chainId: 56,
      address: '0x1111111111111111111111111111111111111111',
      symbol: 'W',
      decimals: 18,
      imported: true,
    };
    const duplicate: Token = { ...custom, address: custom.address.toUpperCase() as `0x${string}`, symbol: 'DUP' };

    const registry = buildTokenRegistry(56, [custom], [duplicate]);

    expect(findTokenInRegistry(registry, custom.address)?.symbol).toBe('W');
    expect(registry.tokens.filter((token) => token.address.toLowerCase() === custom.address).length).toBe(1);
  });

  it('drops malformed persisted custom-token addresses before rendering', () => {
    const malformed: Token = {
      chainId: 56,
      address: '0x123' as `0x${string}`,
      symbol: 'BAD',
      decimals: 18,
      imported: true,
    };

    const registry = buildTokenRegistry(56, [], [malformed]);

    expect(findTokenInRegistry(registry, malformed.address)).toBeUndefined();
    expect(registry.tokens.some((token) => token.symbol === malformed.symbol)).toBe(false);
  });
});
