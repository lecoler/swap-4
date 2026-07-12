import { describe, expect, it } from 'vitest';
import { SOL_NATIVE_TOKEN_ID, USDT_MINT } from '../../src/ecosystems/solana/domains/config';
import { resolveSolanaRankingPurchasePair } from '../../src/ecosystems/solana/domains/ranking-purchase';
import type { SolanaToken } from '../../src/ecosystems/solana/domains/types';

const sol: SolanaToken = {
  id: SOL_NATIVE_TOKEN_ID,
  mint: SOL_NATIVE_TOKEN_ID,
  symbol: 'SOL',
  name: 'Solana',
  decimals: 9,
  isNative: true,
};
const usdt: SolanaToken = {
  id: USDT_MINT,
  mint: USDT_MINT,
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 6,
};

describe('Solana ranking purchase pair', () => {
  it('uses native SOL as input', () => {
    expect(resolveSolanaRankingPurchasePair({ address: USDT_MINT, tokens: [sol, usdt] }))
      .toEqual({ payToken: sol, receiveToken: usdt });
  });

  it('rejects unknown, native, and case-mismatched mints', () => {
    expect(resolveSolanaRankingPurchasePair({ address: SOL_NATIVE_TOKEN_ID, tokens: [sol, usdt] })).toBeUndefined();
    expect(resolveSolanaRankingPurchasePair({ address: '11111111111111111111111111111111', tokens: [sol, usdt] })).toBeUndefined();
    expect(resolveSolanaRankingPurchasePair({ address: USDT_MINT.toLowerCase(), tokens: [sol, usdt] })).toBeUndefined();
  });
});
