import { describe, expect, it } from 'vitest';
import {
  SOL_NATIVE_TOKEN_ID,
  SOLANA_CHAIN_ID,
  SOLANA_FEE_ACCOUNTS_BY_MINT,
  SOLANA_PLATFORM_FEE_BPS,
  SOLANA_PRICE_URL,
  SOLANA_QUOTE_URL,
  SOLANA_RPC_URL,
  SOLANA_SWAP_URL,
  SOLANA_TOKEN_2022_PROGRAM,
  WSOL_MINT,
} from '../../src/ecosystems/solana/domains/config';
import {
  isNativeSolanaToken,
  isSolanaPublicKey,
  isValidSolanaAddress,
  normalizeSolanaAddress,
  normalizeSolanaMintForApi,
  toQuoteMint,
} from '../../src/ecosystems/solana/domains/address';
import { parseSolanaUnits, formatSolanaUnits } from '../../src/ecosystems/solana/domains/amount';
import { cloneQuoteWithoutPlatformFeeForToken2022, resolveSolanaFeeAccount } from '../../src/ecosystems/solana/domains/fee';

describe('solana domain config and helpers', () => {
  it('keeps Solana runtime constants explicit and separate from EVM chain ids', () => {
    expect(SOLANA_CHAIN_ID).toBe(-1);
    expect(SOLANA_RPC_URL).toBe('https://node.muskcloud.club/sol');
    expect(SOLANA_QUOTE_URL).toBe('https://node.muskcloud.club/solQuote');
    expect(SOLANA_SWAP_URL).toBe('https://node.muskcloud.club/solSwap');
    expect(SOLANA_PRICE_URL).toBe('https://lite-api.jup.ag/price/v3');
    expect(SOLANA_PLATFORM_FEE_BPS).toBe(100);
    expect(SOLANA_TOKEN_2022_PROGRAM).toBe('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
  });

  it('normalizes native SOL only at API boundaries', () => {
    expect(normalizeSolanaMintForApi(SOL_NATIVE_TOKEN_ID)).toBe(WSOL_MINT);
    expect(toQuoteMint(SOL_NATIVE_TOKEN_ID)).toBe(WSOL_MINT);
    expect(isNativeSolanaToken(SOL_NATIVE_TOKEN_ID)).toBe(true);
    expect(normalizeSolanaMintForApi('Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB')).toBe(
      'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    );
  });

  it('validates Solana public keys without accepting EVM addresses', () => {
    expect(isSolanaPublicKey(WSOL_MINT)).toBe(true);
    expect(isValidSolanaAddress(WSOL_MINT)).toBe(true);
    expect(normalizeSolanaAddress(WSOL_MINT)).toBe(WSOL_MINT);
    expect(isSolanaPublicKey('0x1111111111111111111111111111111111111111')).toBe(false);
    expect(normalizeSolanaAddress('0x1111111111111111111111111111111111111111')).toBeUndefined();
    expect(isSolanaPublicKey('not-a-mint')).toBe(false);
  });

  it('parses and formats Solana decimal units', () => {
    expect(parseSolanaUnits('1.23', 9)).toBe(1_230_000_000n);
    expect(parseSolanaUnits('0.000001', 6)).toBe(1n);
    expect(formatSolanaUnits(1_230_000_000n, 9)).toBe('1.23');
    expect(formatSolanaUnits(1_230_000_000n, 9, { trimTrailingZeros: false })).toBe('1.230000000');
    expect(() => parseSolanaUnits('1.123', 2)).toThrow(/exceeds 2 decimals/);
  });

  it('resolves static fee accounts and strips Token2022 platform fee data immutably', () => {
    expect(resolveSolanaFeeAccount(SOL_NATIVE_TOKEN_ID)).toBe(SOLANA_FEE_ACCOUNTS_BY_MINT[WSOL_MINT]);
    expect(resolveSolanaFeeAccount(WSOL_MINT)).toBe(SOLANA_FEE_ACCOUNTS_BY_MINT[WSOL_MINT]);
    expect(resolveSolanaFeeAccount('11111111111111111111111111111111', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB')).toBe(
      SOLANA_FEE_ACCOUNTS_BY_MINT.Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB,
    );
    expect(resolveSolanaFeeAccount('11111111111111111111111111111111')).toBeUndefined();

    const quote = { inAmount: '1', platformFee: { amount: '1' } };
    const stripped = cloneQuoteWithoutPlatformFeeForToken2022(quote);
    expect(stripped).toEqual({ inAmount: '1' });
    expect(quote.platformFee).toEqual({ amount: '1' });
  });
});
