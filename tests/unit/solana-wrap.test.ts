import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import { describe, expect, it, vi } from 'vitest';
import { SOL_NATIVE_TOKEN_ID, WSOL_MINT } from '../../src/ecosystems/solana/domains/config';
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddress } from '../../src/ecosystems/solana/domains/spl-token-lite';
import { createUnwrapSolTransaction, createWrapSolTransaction, isSolanaWrapPair } from '../../src/ecosystems/solana/domains/wrap';

const owner = new PublicKey('J2y13W1BBs9DzMduJWVFKiHXsMhvuqqpdixm9D1wsQV1');
const wrappedSolAta = new PublicKey('7ZgbL5TQn1gwKif7HX5oRtsXecnugXduzrspdcYJ4dTP');
function mockInstruction(): TransactionInstruction {
  return new TransactionInstruction({ programId: SystemProgram.programId, keys: [], data: new Uint8Array() as Buffer });
}

const ataOptions = {
  getWrappedSolAta: () => wrappedSolAta,
  createAtaInstruction: mockInstruction,
  createTransferInstruction: mockInstruction,
  createSyncInstruction: mockInstruction,
  createCloseInstruction: mockInstruction,
};

function connectionWithAta(existingAta: boolean) {
  return {
    getAccountInfo: vi.fn(async () => (existingAta ? { owner } : null)),
    getLatestBlockhash: vi.fn(async () => ({ blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 1 })),
  };
}

describe('solana wrap runtime', () => {
  it('detects SOL/wSOL wrap and unwrap pairs', () => {
    expect(isSolanaWrapPair(SOL_NATIVE_TOKEN_ID, WSOL_MINT)).toBe(true);
    expect(isSolanaWrapPair(WSOL_MINT, SOL_NATIVE_TOKEN_ID)).toBe(true);
    expect(isSolanaWrapPair(WSOL_MINT, WSOL_MINT)).toBe(false);
  });

  it('creates missing ATA before transfer and sync for wrap', async () => {
    const connection = connectionWithAta(false);
    const transaction = await createWrapSolTransaction(connection, owner, 1_000_000n, ataOptions);

    expect(transaction.feePayer?.toBase58()).toBe(owner.toBase58());
    expect(transaction.recentBlockhash).toBe('11111111111111111111111111111111');
    expect(transaction.instructions).toHaveLength(3);
    expect(connection.getAccountInfo).toHaveBeenCalledTimes(1);
  });

  it('skips ATA creation when wrapped SOL ATA exists', async () => {
    const transaction = await createWrapSolTransaction(connectionWithAta(true), owner, 1_000_000n, ataOptions);
    expect(transaction.instructions).toHaveLength(2);
  });

  it('creates close account instruction for full unwrap', async () => {
    const connection = connectionWithAta(true);
    const transaction = await createUnwrapSolTransaction(connection, owner, ataOptions);

    expect(transaction.feePayer?.toBase58()).toBe(owner.toBase58());
    expect(transaction.recentBlockhash).toBe('11111111111111111111111111111111');
    expect(transaction.instructions).toHaveLength(1);
  });

  it('builds native SPL instructions without the spl-token package', async () => {
    const connection = connectionWithAta(false);
    const transaction = await createWrapSolTransaction(connection, owner, 1_000_000n, {
      createTransferInstruction: mockInstruction,
    });
    const ata = await getAssociatedTokenAddress(new PublicKey(WSOL_MINT), owner);

    expect(ata.toBase58()).toBe(wrappedSolAta.toBase58());
    expect(transaction.instructions[0]?.programId.toBase58()).toBe(ASSOCIATED_TOKEN_PROGRAM_ID.toBase58());
    expect(transaction.instructions[0]?.keys.map((key) => key.pubkey.toBase58())).toContain(ata.toBase58());
    expect(transaction.instructions[2]?.programId.toBase58()).toBe(TOKEN_PROGRAM_ID.toBase58());
    expect([...(transaction.instructions[2]?.data ?? [])]).toEqual([17]);

    const unwrap = await createUnwrapSolTransaction(connection, owner);
    expect(unwrap.instructions[0]?.programId.toBase58()).toBe(TOKEN_PROGRAM_ID.toBase58());
    expect([...(unwrap.instructions[0]?.data ?? [])]).toEqual([9]);
  });
});
