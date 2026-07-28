import {
  AddressLookupTableAccount,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SOLANA_FEE_ACCOUNTS_BY_MINT, USDT_MINT, WSOL_MINT } from '../../src/ecosystems/solana/domains/config';
import {
  buildSolanaSwapBody,
  decodeBase64ToBytes,
  decodeSolanaSwapTransaction,
  executeSolanaSwap,
  loadSolanaAddressLookupTables,
  verifySolanaSwapTransaction,
} from '../../src/ecosystems/solana/domains/swap';
import type { SolanaQuoteResponse } from '../../src/ecosystems/solana/domains/types';

const user = new PublicKey('11111111111111111111111111111111');
const otherUser = new PublicKey('Vote111111111111111111111111111111111111111');
const allowedFeeAccount = SOLANA_FEE_ACCOUNTS_BY_MINT[WSOL_MINT];
const unknownFeeAccount = 'BPFLoader1111111111111111111111111111111111';
const serializedSwapTransaction =
  'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkO5BrGAd3aWyOiszlYWTj2VVpKHn+TWXIems9CGuI0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQABAQA=';

const quote: SolanaQuoteResponse = {
  inputMint: WSOL_MINT,
  outputMint: USDT_MINT,
  inAmount: '100',
  outAmount: '200',
  platformFee: { amount: '1' },
};

function createSwapTransaction(payer = user, feeAccount = allowedFeeAccount, lookupTable?: AddressLookupTableAccount): VersionedTransaction {
  const instruction = new TransactionInstruction({
    programId: SystemProgram.programId,
    keys: [{ pubkey: new PublicKey(feeAccount), isSigner: false, isWritable: true }],
    data: new Uint8Array() as Buffer,
  });
  const message = new TransactionMessage({
    payerKey: payer,
    recentBlockhash: '11111111111111111111111111111111',
    instructions: [instruction],
  }).compileToV0Message(lookupTable ? [lookupTable] : []);
  return new VersionedTransaction(message);
}

function createLookupTable(address: string): AddressLookupTableAccount {
  return new AddressLookupTableAccount({
    key: new PublicKey('AddressLookupTab1e1111111111111111111111111'),
    state: {
      deactivationSlot: 0xffffffffffffffffn,
      lastExtendedSlot: 1,
      lastExtendedSlotStartIndex: 0,
      authority: undefined,
      addresses: [new PublicKey(address)],
    },
  });
}

function createSwapConnection(overrides: Record<string, unknown> = {}) {
  return {
    sendRawTransaction: vi.fn(),
    getSignatureStatuses: vi.fn(),
    getBlockHeight: vi.fn(async () => 100),
    simulateTransaction: vi.fn(async () => ({
      context: { slot: 1 },
      value: { err: null, logs: [], unitsConsumed: 100_000 },
    })),
    ...overrides,
  };
}

describe('solana swap runtime', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds swap body with input-priority fee account and priority fee settings', () => {
    const body = buildSolanaSwapBody({
      quoteResponse: quote,
      userPublicKey: user.toBase58(),
      inputMint: WSOL_MINT,
      outputMint: USDT_MINT,
      priorityLevel: 'high',
      dynamicSlippage: true,
    });

    expect(body.feeAccount).toBe(SOLANA_FEE_ACCOUNTS_BY_MINT[WSOL_MINT]);
    expect(body.dynamicComputeUnitLimit).toBe(true);
    expect(body.dynamicSlippage).toBe(true);
    expect(body.prioritizationFeeLamports).toEqual({
      priorityLevelWithMaxLamports: {
        maxLamports: 10_000_000,
        priorityLevel: 'high',
      },
    });
  });

  it('serializes auto priority fee as the Jupiter auto variant', () => {
    const body = buildSolanaSwapBody({
      quoteResponse: quote,
      userPublicKey: user.toBase58(),
      inputMint: WSOL_MINT,
      outputMint: USDT_MINT,
      priorityLevel: 'auto',
    });

    expect(body.prioritizationFeeLamports).toBe('auto');
  });

  it('builds very high priority fee with a max lamports cap', () => {
    const body = buildSolanaSwapBody({
      quoteResponse: quote,
      userPublicKey: user.toBase58(),
      inputMint: WSOL_MINT,
      outputMint: USDT_MINT,
      priorityLevel: 'veryHigh',
    });

    expect(body.prioritizationFeeLamports).toEqual({
      priorityLevelWithMaxLamports: {
        maxLamports: 10_000_000,
        priorityLevel: 'veryHigh',
      },
    });
  });

  it('does not serialize the unsupported legacy low priority fee level', () => {
    const body = buildSolanaSwapBody({
      quoteResponse: quote,
      userPublicKey: user.toBase58(),
      inputMint: WSOL_MINT,
      outputMint: USDT_MINT,
      priorityLevel: 'low' as never,
    });

    expect(body.prioritizationFeeLamports).toEqual({
      priorityLevelWithMaxLamports: {
        maxLamports: 10_000_000,
        priorityLevel: 'medium',
      },
    });
  });

  it('removes platform fees for Token2022 swap bodies without mutating the source quote', () => {
    const body = buildSolanaSwapBody({
      quoteResponse: quote,
      userPublicKey: user.toBase58(),
      inputMint: WSOL_MINT,
      outputMint: USDT_MINT,
      hasToken2022: true,
    });

    expect(body.feeAccount).toBeUndefined();
    expect((body.quoteResponse as SolanaQuoteResponse).platformFee).toBeNull();
    expect(quote.platformFee).toEqual({ amount: '1' });
  });

  it('decodes base64 transactions without relying on global Buffer', () => {
    vi.stubGlobal('Buffer', undefined);

    expect(decodeBase64ToBytes(serializedSwapTransaction)).toBeInstanceOf(Uint8Array);
    expect(decodeSolanaSwapTransaction(serializedSwapTransaction).message.staticAccountKeys[0].toBase58()).toBe(user.toBase58());
  });

  it('verifies signer, fee payer, and whitelisted fee account', () => {
    const transaction = decodeSolanaSwapTransaction(serializedSwapTransaction);
    expect(() => verifySolanaSwapTransaction(transaction, {
      userPublicKey: user.toBase58(),
      feeAccount: allowedFeeAccount,
    })).not.toThrow();

    expect(() => verifySolanaSwapTransaction(createSwapTransaction(otherUser), {
      userPublicKey: user.toBase58(),
      feeAccount: allowedFeeAccount,
    })).toThrow(/connected wallet/);
    expect(() => verifySolanaSwapTransaction(createSwapTransaction(user, unknownFeeAccount), {
      userPublicKey: user.toBase58(),
      feeAccount: unknownFeeAccount,
    })).toThrow(/unknown fee account/);
  });

  it('validates account keys loaded from address lookup tables and fails closed without them', async () => {
    const lookupTable = createLookupTable(allowedFeeAccount);
    const transaction = createSwapTransaction(user, allowedFeeAccount, lookupTable);
    expect(transaction.message.addressTableLookups).toHaveLength(1);

    expect(() => verifySolanaSwapTransaction(transaction, {
      userPublicKey: user.toBase58(),
      feeAccount: allowedFeeAccount,
    })).toThrow(/requires address lookup tables/);
    expect(() => verifySolanaSwapTransaction(transaction, {
      userPublicKey: user.toBase58(),
      feeAccount: allowedFeeAccount,
      addressLookupTableAccounts: [lookupTable],
    })).not.toThrow();

    await expect(loadSolanaAddressLookupTables({ getAddressLookupTable: async () => ({ value: null }) }, transaction)).rejects.toThrow(/Missing Solana address lookup table/);
  });

  it('surfaces simulation errors', async () => {
    await expect(executeSolanaSwap({
      quoteResponse: quote,
      userPublicKey: user.toBase58(),
      inputMint: WSOL_MINT,
      outputMint: USDT_MINT,
      provider: {},
      connection: createSwapConnection(),
      fetcher: async () => new Response(JSON.stringify({ simulationError: { error: 'simulation failed' } })),
    })).rejects.toThrow('simulation failed');
  });

  it('passes the decoded versioned transaction to wallet sending', async () => {
    const sendTransaction = vi.fn(async () => 'signature');
    const fetcher = async () => new Response(JSON.stringify({
      swapTransaction: serializedSwapTransaction,
      lastValidBlockHeight: 200,
    }));
    const connection = createSwapConnection();

    await expect(executeSolanaSwap({
      quoteResponse: quote,
      userPublicKey: user.toBase58(),
      inputMint: WSOL_MINT,
      outputMint: USDT_MINT,
      provider: {},
      connection,
      fetcher,
      sendTransaction,
    })).resolves.toBe('signature');
    expect((sendTransaction.mock.calls[0] as unknown[])[1]).toBeInstanceOf(VersionedTransaction);
    expect(connection.simulateTransaction).toHaveBeenCalledWith(
      expect.any(VersionedTransaction),
      { commitment: 'confirmed', sigVerify: false },
    );
    expect((sendTransaction.mock.calls[0] as unknown[])[3]).toEqual({
      commitment: 'confirmed',
      blockhash: '11111111111111111111111111111111',
      lastValidBlockHeight: 200,
    });
  });

  it('fails closed when the swap response omits validity metadata', async () => {
    await expect(executeSolanaSwap({
      quoteResponse: quote,
      userPublicKey: user.toBase58(),
      inputMint: WSOL_MINT,
      outputMint: USDT_MINT,
      provider: {},
      connection: createSwapConnection(),
      fetcher: async () => new Response(JSON.stringify({ swapTransaction: serializedSwapTransaction })),
      sendTransaction: vi.fn(),
    })).rejects.toThrow(/lastValidBlockHeight/);
  });

  it('blocks expired and locally failing transactions before opening the wallet', async () => {
    const sender = vi.fn();
    const fetcher = async () => new Response(JSON.stringify({
      swapTransaction: serializedSwapTransaction,
      lastValidBlockHeight: 105,
    }));

    await expect(executeSolanaSwap({
      quoteResponse: quote,
      userPublicKey: user.toBase58(),
      inputMint: WSOL_MINT,
      outputMint: USDT_MINT,
      provider: {},
      connection: createSwapConnection(),
      fetcher,
      sendTransaction: sender,
    })).rejects.toThrow(/expired before signing/);
    expect(sender).not.toHaveBeenCalled();

    await expect(executeSolanaSwap({
      quoteResponse: quote,
      userPublicKey: user.toBase58(),
      inputMint: WSOL_MINT,
      outputMint: USDT_MINT,
      provider: {},
      connection: createSwapConnection({
        simulateTransaction: vi.fn(async () => ({
          context: { slot: 1 },
          value: { err: { InstructionError: [1, 'ComputationalBudgetExceeded'] } },
        })),
      }),
      fetcher: async () => new Response(JSON.stringify({
        swapTransaction: serializedSwapTransaction,
        lastValidBlockHeight: 200,
      })),
      sendTransaction: sender,
    })).rejects.toThrow(/ComputationalBudgetExceeded/);
    expect(sender).not.toHaveBeenCalled();
  });
});
