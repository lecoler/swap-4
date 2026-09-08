import { PublicKey } from '@solana/web3.js';
import { describe, expect, it, vi } from 'vitest';
import { SOL_NATIVE_TOKEN_ID, USDC_MINT, USDT_MINT, WSOL_MINT } from '../../src/ecosystems/solana/domains/config';
import { buildSolanaNativeBalanceMap, readSolanaNativeBalance, readSolanaTokenBalances } from '../../src/ecosystems/solana/domains/balances';
import type { SolanaToken } from '../../src/ecosystems/solana/domains/types';

const owner = new PublicKey('11111111111111111111111111111111');
const usdt: SolanaToken = { id: USDT_MINT, mint: USDT_MINT, symbol: 'USDT', name: 'Tether USD', decimals: 6 };
const usdc: SolanaToken = { id: USDC_MINT, mint: USDC_MINT, symbol: 'USDC', name: 'USD Coin', decimals: 6 };
const sol: SolanaToken = { id: SOL_NATIVE_TOKEN_ID, mint: SOL_NATIVE_TOKEN_ID, symbol: 'SOL', name: 'Solana', decimals: 9, isNative: true };
const wsol: SolanaToken = { id: WSOL_MINT, mint: WSOL_MINT, symbol: 'WSOL', name: 'Wrapped SOL', decimals: 9 };
const token2022: SolanaToken = {
  id: 'TokenzQdBNbLqP5VEhdkAS6EPF6ot6S48x7Y9F6o2022',
  mint: 'TokenzQdBNbLqP5VEhdkAS6EPF6ot6S48x7Y9F6o2022',
  symbol: 'T22',
  name: 'Token 2022',
  decimals: 6,
  isToken2022: true,
};

function parsedTokenAccount(mint: string, amount: string, decimals: number) {
  return {
    account: {
      data: {
        parsed: {
          info: {
            mint,
            tokenAmount: { amount, decimals },
          },
        },
      },
    },
  };
}

describe('solana balances', () => {
  it('reads native SOL lamports as a raw string', async () => {
    const connection = { getBalance: vi.fn(async () => 123n as unknown as number) };
    await expect(readSolanaNativeBalance(connection, owner)).resolves.toBe('123');
  });

  it('indexes native SOL balance by its UI id without shadowing WSOL', () => {
    const balances = buildSolanaNativeBalanceMap('1230000000');

    expect(balances[SOL_NATIVE_TOKEN_ID]).toEqual({ raw: 1_230_000_000n, formatted: '1.23' });
    expect(balances[WSOL_MINT]).toBeUndefined();
  });

  it('reads SPL balances and skips native SOL and Token2022 scans when not needed', async () => {
    const connection = {
      getParsedTokenAccountsByOwner: vi.fn(async () => ({
        value: [
          parsedTokenAccount(USDT_MINT, '1000000', 6),
          parsedTokenAccount(USDC_MINT, '2500000', 6),
          parsedTokenAccount(WSOL_MINT, '3000000000', 9),
        ],
      })),
    };

    const balances = await readSolanaTokenBalances(connection, owner, [sol, wsol, usdt, usdc]);

    expect(balances[WSOL_MINT]).toEqual({ raw: 3_000_000_000n, formatted: '3' });
    expect(balances[USDT_MINT]).toEqual({ raw: 1_000_000n, formatted: '1' });
    expect(balances[USDC_MINT]).toEqual({ raw: 2_500_000n, formatted: '2.5' });
    expect(balances[SOL_NATIVE_TOKEN_ID]).toBeUndefined();
    expect(connection.getParsedTokenAccountsByOwner).toHaveBeenCalledTimes(1);
  });

  it('scans the Token2022 program only when a Token2022 token is present', async () => {
    const connection = {
      getParsedTokenAccountsByOwner: vi.fn(async (_owner, filter) => ({
        value: filter.programId.toBase58().startsWith('Tokenz')
          ? [parsedTokenAccount(token2022.mint, '42000000', 6)]
          : [parsedTokenAccount(USDT_MINT, '1000000', 6)],
      })),
    };

    const balances = await readSolanaTokenBalances(connection, owner, [usdt, token2022]);

    expect(balances[USDT_MINT]).toEqual({ raw: 1_000_000n, formatted: '1' });
    expect(balances[token2022.mint]).toEqual({ raw: 42_000_000n, formatted: '42' });
    expect(connection.getParsedTokenAccountsByOwner).toHaveBeenCalledTimes(2);
  });

  it('returns zero when token accounts are missing', async () => {
    const connection = {
      getParsedTokenAccountsByOwner: vi.fn(async () => ({ value: [] })),
    };

    await expect(readSolanaTokenBalances(connection, owner, [usdt])).resolves.toEqual({
      [USDT_MINT]: { raw: 0n, formatted: '0' },
    });
  });

  it('does not invent zero balances when the RPC scan fails', async () => {
    const connection = { getParsedTokenAccountsByOwner: vi.fn(async () => { throw new Error('RPC unavailable'); }) };
    await expect(readSolanaTokenBalances(connection, owner, [usdt])).resolves.toEqual({});
  });

  it('adds all token accounts belonging to the same mint', async () => {
    const connection = { getParsedTokenAccountsByOwner: vi.fn(async () => ({ value: [
      parsedTokenAccount(USDT_MINT, '1000000', 6),
      parsedTokenAccount(USDT_MINT, '2500000', 6),
    ] })) };
    await expect(readSolanaTokenBalances(connection, owner, [usdt])).resolves.toEqual({
      [USDT_MINT]: { raw: 3_500_000n, formatted: '3.5' },
    });
  });

  it('keeps available token balances when one token program scan fails', async () => {
    const connection = {
      getParsedTokenAccountsByOwner: vi.fn(async (_owner, filter) => {
        if (filter.programId.toBase58().startsWith('Tokenz')) throw new Error('Token2022 unavailable');
        return { value: [parsedTokenAccount(USDT_MINT, '1000000', 6)] };
      }),
    };

    await expect(readSolanaTokenBalances(connection, owner, [usdt, token2022])).resolves.toEqual({
      [USDT_MINT]: { raw: 1_000_000n, formatted: '1' },
    });
  });

  it('finds balances of listed mints whose token program has not been resolved', async () => {
    const unknown = { ...token2022, isToken2022: undefined };
    const connection = {
      getParsedTokenAccountsByOwner: vi.fn(async (_owner, filter) => ({
        value: filter.programId.toBase58().startsWith('Tokenz')
          ? [parsedTokenAccount(unknown.mint, '42000000', 6)] : [],
      })),
    };
    await expect(readSolanaTokenBalances(connection, owner, [unknown])).resolves.toEqual({
      [unknown.mint]: { raw: 42_000_000n, formatted: '42' },
    });
    expect(connection.getParsedTokenAccountsByOwner).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])('does not turn an unresolved mint into zero when token2022 failure is %s', async (token2022Fails) => {
    const unknown = { ...token2022, isToken2022: undefined };
    const connection = {
      getParsedTokenAccountsByOwner: vi.fn(async (_owner, filter) => {
        if (filter.programId.toBase58().startsWith('Tokenz') === token2022Fails) throw new Error('RPC unavailable');
        return { value: [] };
      }),
    };
    await expect(readSolanaTokenBalances(connection, owner, [unknown])).resolves.toEqual({});
    connection.getParsedTokenAccountsByOwner.mockResolvedValue({ value: [] });
    await expect(readSolanaTokenBalances(connection, owner, [unknown])).resolves.toEqual({
      [unknown.mint]: { raw: 0n, formatted: '0' },
    });
  });
});
