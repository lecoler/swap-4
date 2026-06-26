import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/domains/routefi/types';
import { buildTokenRegistry, findTokenInRegistry } from '../../src/domains/tokens/token-registry';

const backendUsdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT-BACKEND',
  decimals: 18,
};

describe('token registry', () => {
  it('keeps backend token priority and adds common tokens', () => {
    const registry = buildTokenRegistry(56, [backendUsdt], []);

    expect(findTokenInRegistry(registry, backendUsdt.address)?.symbol).toBe('USDT-BACKEND');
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
});
