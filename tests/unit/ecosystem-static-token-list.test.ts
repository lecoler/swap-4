import { describe, expect, it } from 'vitest';
import { adaptEvmStaticTokenList } from '../../src/ecosystems/evm/domains/tokens/static-token-list';
import { adaptSolanaStaticTokenList } from '../../src/ecosystems/solana/domains/static-data';
import { SOL_NATIVE_TOKEN_ID, USDC_MINT, USDT_MINT, WSOL_MINT } from '../../src/ecosystems/solana/domains/config';

const VERSION = '2026-07-12.token-test.1';

describe('ecosystem static token list adapters', () => {
  it('keeps EVM common metadata authoritative and adds visible non-common tokens', () => {
    const tokens = adaptEvmStaticTokenList({
      schemaVersion: 2,
      chainId: 56,
      version: VERSION,
      updatedAt: '2026-07-12T12:00:00Z',
      tokens: [
        { address: '0x55d398326f99059ff775485246999027b3197955', symbol: 'WRONG', decimals: 6, visible: true },
        {
          address: '0x1111111111111111111111111111111111111111',
          symbol: 'TEST',
          name: 'Test Token',
          decimals: 18,
          visible: true,
          v2Routing: {
            routerAddress: '0x10ED43C718714eb63d5aA57B78B54704E256024E',
            additionalBaseAddresses: ['0x55d398326f99059ff775485246999027b3197955'],
          },
        },
        { address: '0x2222222222222222222222222222222222222222', symbol: 'HIDE', decimals: 18, visible: false },
      ],
    }, { baseUrl: '/testResources', origin: 'https://app.example' });

    expect(tokens.find((token) => token.address.toLowerCase() === '0x55d398326f99059ff775485246999027b3197955')?.symbol).toBe('USDT');
    expect(tokens.some((token) => token.symbol === 'TEST')).toBe(true);
    expect(tokens.find((token) => token.symbol === 'TEST')?.v2Routing?.routerAddress)
      .toBe('0x10ED43C718714eb63d5aA57B78B54704E256024E');
    expect(tokens.find((token) => token.symbol === 'TEST')?.v2Routing?.tokenListVersion)
      .toBe(VERSION);
    expect(tokens.some((token) => token.symbol === 'HIDE')).toBe(false);
  });

  it('keeps Solana common metadata authoritative and rejects the native sentinel', () => {
    const tokens = adaptSolanaStaticTokenList({
      schemaVersion: 2,
      chainId: -1,
      version: VERSION,
      updatedAt: '2026-07-12T12:00:00Z',
      tokens: [
        { address: WSOL_MINT, symbol: 'WRONG', decimals: 1, visible: true },
        { address: USDT_MINT, symbol: 'USDT', decimals: 6, visible: true },
        { address: USDC_MINT, symbol: 'USDC', decimals: 6, visible: true },
        { address: SOL_NATIVE_TOKEN_ID, symbol: 'SOL', decimals: 9, visible: true },
      ],
    }, { baseUrl: '/testResources', origin: 'https://app.example' });

    expect(tokens.find((token) => token.mint === WSOL_MINT)?.symbol).toBe('WSOL');
    expect(tokens.some((token) => token.mint === SOL_NATIVE_TOKEN_ID)).toBe(false);
  });
});
