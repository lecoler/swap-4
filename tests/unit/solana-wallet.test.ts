import { describe, expect, it, vi } from 'vitest';
import { PublicKey, SystemProgram, Transaction, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import {
  connectSolanaWallet,
  confirmSolanaSignature,
  detectSolanaProviders,
  disconnectSolanaWallet,
  getInjectedSolanaProvider,
  getSolanaProviderLabel,
  normalizeSolanaSignature,
  restoreSolanaWallet,
  selectPreferredSolanaProvider,
  sendSolanaTransaction,
  type SolanaWalletProvider,
} from '../../src/ecosystems/solana/domains/wallet';
import { clearStoredSolanaWalletId, getStoredSolanaWalletId, storeSolanaWalletId } from '../../src/ecosystems/solana/domains/wallet-persistence';

const WALLET_ADDRESS = '11111111111111111111111111111111';

function createVersionedTransaction(): VersionedTransaction {
  const payer = new PublicKey(WALLET_ADDRESS);
  const message = new TransactionMessage({
    payerKey: payer,
    recentBlockhash: '11111111111111111111111111111111',
    instructions: [
      new TransactionInstruction({
        programId: SystemProgram.programId,
        keys: [{ pubkey: payer, isSigner: true, isWritable: true }],
        data: new Uint8Array() as Buffer,
      }),
    ],
  }).compileToV0Message();
  return new VersionedTransaction(message);
}

describe('solana wallet runtime', () => {
  it('detects injected Solana providers and keeps a stable preference order', () => {
    const phantom: SolanaWalletProvider = { isPhantom: true };
    const backpack: SolanaWalletProvider = { isBackpack: true };
    const providers = detectSolanaProviders({
      solana: phantom,
      phantom: { solana: phantom },
      backpack,
    });

    expect(providers.map((provider) => provider.id)).toEqual(['phantom', 'backpack']);
    expect(providers[0].source).toBe('phantom.solana');
    expect(selectPreferredSolanaProvider(providers)?.label).toBe('Phantom');
    expect(getInjectedSolanaProvider({ solana: backpack })).toBe(backpack);
    expect(getSolanaProviderLabel(backpack, 'backpack')).toBe('Backpack');
  });

  it('detects 3.0 Solana wallet adapters plus Backpack without duplicates', () => {
    const phantom: SolanaWalletProvider = { isPhantom: true };
    const solflare: SolanaWalletProvider = { isSolflare: true };
    const backpack: SolanaWalletProvider = { isBackpack: true };
    const tokenPocket = { isTokenPocket: true } as SolanaWalletProvider;
    const trust = { isTrust: true } as SolanaWalletProvider;
    const coinbase = { publicKey: { toBase58: () => WALLET_ADDRESS } } as SolanaWalletProvider;
    const bitget = { isBitKeep: true } as SolanaWalletProvider;

    const providers = detectSolanaProviders({
      solana: tokenPocket,
      phantom: { solana: phantom },
      solflare,
      backpack,
      trustwallet: { solana: trust },
      coinbaseSolana: coinbase,
      bitkeep: { solana: bitget },
    });

    expect(providers.map((provider) => provider.id)).toEqual([
      'phantom',
      'backpack',
      'solflare',
      'tokenpocket',
      'trust',
      'coinbase',
      'bitget',
    ]);
    expect(providers.map((provider) => provider.label)).toEqual([
      'Phantom',
      'Backpack',
      'Solflare',
      'TokenPocket',
      'Trust Wallet',
      'Coinbase Wallet',
      'Bitget',
    ]);
  });

  it('prefers TokenPocket identity over Phantom compatibility flags', () => {
    const tokenPocket = { isTokenPocket: true, isPhantom: true } as SolanaWalletProvider;
    const providers = detectSolanaProviders({
      solana: tokenPocket,
      phantom: { solana: tokenPocket },
    });

    expect(providers).toHaveLength(1);
    expect(providers[0]).toMatchObject({
      id: 'tokenpocket',
      label: 'TokenPocket',
      source: 'tokenpocket.solana',
    });
    expect(getInjectedSolanaProvider({ solana: tokenPocket, phantom: { solana: tokenPocket } })).toBe(tokenPocket);
    expect(getSolanaProviderLabel(tokenPocket, 'window.solana')).toBe('TokenPocket');
  });

  it('detects TokenPocket from the official wallet-standard name', () => {
    const tokenPocket = { name: 'TokenPocket', isPhantom: true, connect: vi.fn() } as SolanaWalletProvider;
    const providers = detectSolanaProviders({
      solana: tokenPocket,
      phantom: { solana: tokenPocket },
    });

    expect(providers).toHaveLength(1);
    expect(providers[0]).toMatchObject({
      id: 'tokenpocket',
      label: 'TokenPocket',
      source: 'tokenpocket.solana',
    });
    expect(getSolanaProviderLabel(tokenPocket, 'window.solana')).toBe('TokenPocket');
  });

  it('detects supported wallets from wallet-standard names on window.solana', () => {
    const wallets = [
      ['Phantom', 'phantom', 'Phantom', 'phantom.solana'],
      ['Backpack', 'backpack', 'Backpack', 'backpack.solana'],
      ['Solflare', 'solflare', 'Solflare', 'solflare.solana'],
      ['Trust Wallet', 'trust', 'Trust Wallet', 'trust.solana'],
      ['Coinbase Wallet', 'coinbase', 'Coinbase Wallet', 'coinbase.solana'],
      ['Bitget Wallet', 'bitget', 'Bitget', 'bitget.solana'],
    ] as const;

    for (const [name, id, label, source] of wallets) {
      const provider = { name, connect: vi.fn() } as SolanaWalletProvider;
      const providers = detectSolanaProviders({ solana: provider });
      expect(providers).toHaveLength(1);
      expect(providers[0]).toMatchObject({ id, label, source });
      expect(getInjectedSolanaProvider({ solana: provider })).toBe(provider);
      expect(getSolanaProviderLabel(provider, 'window.solana')).toBe(label);
    }
  });

  it('connects and normalizes the wallet public key', async () => {
    const providerInfo = {
      id: 'phantom' as const,
      label: 'Phantom',
      source: 'phantom.solana',
      priority: 10,
      provider: {
        connect: vi.fn(async () => ({ publicKey: { toBase58: () => WALLET_ADDRESS } })),
      },
    };

    const connected = await connectSolanaWallet(providerInfo);
    expect(connected.address).toBe(WALLET_ADDRESS);
    expect(connected.publicKey.toBase58()).toBe(WALLET_ADDRESS);
    expect(connected.provider).toBe(providerInfo.provider);
    expect(connected.walletId).toBe('phantom');
    expect(connected.providerLabel).toBe('Phantom');
  });

  it('connects wallets whose public key only exposes toBytes', async () => {
    const publicKey = new PublicKey(WALLET_ADDRESS);
    const providerInfo = {
      id: 'tokenpocket' as const,
      label: 'TokenPocket',
      source: 'window.solana',
      priority: 40,
      provider: {
        connect: vi.fn(async () => ({ publicKey: { toBytes: () => publicKey.toBytes() } })),
      } as SolanaWalletProvider,
    };

    const connected = await connectSolanaWallet(providerInfo);

    expect(connected.address).toBe(WALLET_ADDRESS);
    expect(connected.walletId).toBe('tokenpocket');
    expect(connected.providerLabel).toBe('TokenPocket');
  });

  it('connects wallet-standard accounts from connect results', async () => {
    const providerInfo = {
      id: 'bitget' as const,
      label: 'Bitget',
      source: 'bitget.solana',
      priority: 70,
      provider: {
        connect: vi.fn(async () => ({
          accounts: [{ address: WALLET_ADDRESS }],
        })),
      } as SolanaWalletProvider,
    };

    const connected = await connectSolanaWallet(providerInfo);

    expect(connected.address).toBe(WALLET_ADDRESS);
    expect(connected.walletId).toBe('bitget');
    expect(connected.providerLabel).toBe('Bitget');
  });

  it('supports wallet providers that expose off for listener cleanup', () => {
    const off = vi.fn();
    const provider: SolanaWalletProvider = {
      on: vi.fn(),
      off,
    } as SolanaWalletProvider;

    expect(provider.off).toBe(off);
  });

  it('stores supported Solana wallet ids and rejects unknown ids', () => {
    localStorage.clear();
    for (const id of ['phantom', 'backpack', 'solflare', 'tokenpocket', 'trust', 'coinbase', 'bitget', 'injected'] as const) {
      storeSolanaWalletId(id);
      expect(getStoredSolanaWalletId()).toBe(id);
    }
    clearStoredSolanaWalletId();
    localStorage.setItem('w:solana:last-wallet-id', 'unknown');
    expect(getStoredSolanaWalletId()).toBeUndefined();
    clearStoredSolanaWalletId();
    expect(getStoredSolanaWalletId()).toBeUndefined();
  });

  it('restores a trusted Phantom wallet without an interactive prompt', async () => {
    const provider = {
      isPhantom: true,
      connect: vi.fn(async (_options?: { onlyIfTrusted?: boolean }) => ({ publicKey: { toBase58: () => WALLET_ADDRESS } })),
    };

    const restored = await restoreSolanaWallet({
      id: 'phantom',
      label: 'Phantom',
      source: 'phantom.solana',
      priority: 10,
      provider,
    });

    expect(provider.connect).toHaveBeenCalledWith({ onlyIfTrusted: true });
    expect(restored?.address).toBe(WALLET_ADDRESS);
    expect(restored?.walletId).toBe('phantom');
  });

  it('restores trusted wallet-standard accounts without an interactive prompt', async () => {
    const provider = {
      name: 'Bitget Wallet',
      connect: vi.fn(async (_options?: { onlyIfTrusted?: boolean }) => ({
        accounts: [{ address: WALLET_ADDRESS }],
      })),
    } as SolanaWalletProvider;

    const restored = await restoreSolanaWallet({
      id: 'bitget',
      label: 'Bitget',
      source: 'bitget.solana',
      priority: 70,
      provider,
    });

    expect(provider.connect).toHaveBeenCalledWith({ onlyIfTrusted: true });
    expect(restored?.address).toBe(WALLET_ADDRESS);
    expect(restored?.walletId).toBe('bitget');
  });

  it('disconnects through the injected provider when available', async () => {
    const provider: SolanaWalletProvider = { disconnect: vi.fn(async () => undefined) };
    await expect(disconnectSolanaWallet(provider)).resolves.toBeUndefined();
    expect(provider.disconnect).toHaveBeenCalled();
  });

  it('rejects invalid public keys from wallet connect', async () => {
    await expect(connectSolanaWallet({
      connect: vi.fn(async () => ({ publicKey: '0x1111111111111111111111111111111111111111' })),
    })).rejects.toThrow(/valid public key/);
  });

  it('normalizes wallet signatures from common return shapes', () => {
    expect(normalizeSolanaSignature('abc')).toBe('abc');
    expect(normalizeSolanaSignature({ signature: 'def' })).toBe('def');
    expect(normalizeSolanaSignature(new Uint8Array([1]))).toBe('2');
    expect(normalizeSolanaSignature({ signature: new Uint8Array([0, 1]) })).toBe('12');
    expect(normalizeSolanaSignature([{ signature: new Uint8Array([2]) }])).toBe('3');
  });

  it('confirms signatures through status polling without pairing a fresh blockhash', async () => {
    const connection = {
      getSignatureStatuses: vi.fn(async () => ({
        value: [{ err: null, confirmationStatus: 'confirmed' }],
      })),
    };

    await expect(confirmSolanaSignature(connection, 'sig', { pollIntervalMs: 0 })).resolves.toBeUndefined();
    expect(connection.getSignatureStatuses).toHaveBeenCalledWith(['sig'], { searchTransactionHistory: true });
  });

  it('stops confirmation polling when the transaction blockhash validity window expires', async () => {
    const connection = {
      getSignatureStatuses: vi.fn(async () => ({ value: [null] })),
      getBlockHeight: vi.fn(async () => 201),
    };

    await expect(confirmSolanaSignature(connection, 'sig', {
      pollIntervalMs: 0,
      lastValidBlockHeight: 200,
    })).rejects.toThrow(/expired before confirmation/);
  });

  it('uses signAndSendTransaction when raw signing is unavailable', async () => {
    const provider: SolanaWalletProvider = {
      signAndSendTransaction: vi.fn(async () => ({ signature: 'wallet-signature' })),
    };
    const connection = {
      sendRawTransaction: vi.fn(),
      getSignatureStatuses: vi.fn(async () => ({
        value: [{ err: null, confirmationStatus: 'finalized' }],
      })),
    };

    await expect(sendSolanaTransaction(
      provider,
      new Transaction(),
      connection,
      { commitment: 'confirmed', pollIntervalMs: 0 },
    )).resolves.toBe('wallet-signature');
    expect(connection.sendRawTransaction).not.toHaveBeenCalled();
  });

  it('normalizes wallet-standard signAndSendTransaction signatures', async () => {
    const provider: SolanaWalletProvider = {
      signAndSendTransaction: vi.fn(async () => [{ signature: new Uint8Array([1]) }]),
    };
    const connection = {
      sendRawTransaction: vi.fn(),
      getSignatureStatuses: vi.fn(async () => ({
        value: [{ err: null, confirmationStatus: 'confirmed' }],
      })),
    };

    await expect(sendSolanaTransaction(
      provider,
      new Transaction(),
      connection,
      { pollIntervalMs: 0 },
    )).resolves.toBe('2');
    expect(connection.sendRawTransaction).not.toHaveBeenCalled();
  });

  it('prefers signTransaction and raw send for versioned transactions', async () => {
    const transaction = createVersionedTransaction();
    const signedTransaction = {
      serialize: () => new Uint8Array([9, 8, 7]),
    } as unknown as VersionedTransaction;
    const provider: SolanaWalletProvider = {
      signAndSendTransaction: vi.fn(async () => {
        throw new Error('Transaction recentBlockhash required');
      }),
      signTransaction: vi.fn(async () => signedTransaction),
    };
    const connection = {
      sendRawTransaction: vi.fn(async () => 'raw-signature'),
      getSignatureStatuses: vi.fn(async () => ({
        value: [{ err: null, confirmationStatus: 'confirmed' }],
      })),
    };

    await expect(sendSolanaTransaction(
      provider,
      transaction,
      connection,
      { pollIntervalMs: 0 },
    )).resolves.toBe('raw-signature');
    expect(provider.signTransaction).toHaveBeenCalledWith(transaction);
    expect(provider.signAndSendTransaction).not.toHaveBeenCalled();
    expect(connection.sendRawTransaction).toHaveBeenCalledWith(
      new Uint8Array([9, 8, 7]),
      { skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 3 },
    );
  });

  it('sends wallet-standard signed transaction bytes', async () => {
    const provider: SolanaWalletProvider = {
      signTransaction: vi.fn(async () => [{ signedTransaction: new Uint8Array([9, 8, 7]) }]),
    };
    const connection = {
      sendRawTransaction: vi.fn(async () => 'wallet-standard-signature'),
      getSignatureStatuses: vi.fn(async () => ({
        value: [{ err: null, confirmationStatus: 'confirmed' }],
      })),
    };

    await expect(sendSolanaTransaction(
      provider,
      createVersionedTransaction(),
      connection,
      { pollIntervalMs: 0 },
    )).resolves.toBe('wallet-standard-signature');
    expect(connection.sendRawTransaction).toHaveBeenCalledWith(
      new Uint8Array([9, 8, 7]),
      { skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 3 },
    );
  });

  it('treats an empty wallet signing result as user cancellation', async () => {
    const provider: SolanaWalletProvider = {
      signTransaction: vi.fn(async () => undefined as unknown as VersionedTransaction),
    };
    const connection = {
      sendRawTransaction: vi.fn(async () => 'raw-signature'),
      getSignatureStatuses: vi.fn(),
    };

    await expect(sendSolanaTransaction(
      provider,
      createVersionedTransaction(),
      connection,
      { pollIntervalMs: 0 },
    )).rejects.toMatchObject({ code: 4001, message: 'User rejected the request.' });
    expect(connection.sendRawTransaction).not.toHaveBeenCalled();
  });

  it('falls back to signTransaction and raw send when signAndSendTransaction is unavailable', async () => {
    const signedTransaction = {
      serialize: () => new Uint8Array([1, 2, 3]),
    } as unknown as VersionedTransaction;
    const provider: SolanaWalletProvider = {
      signTransaction: vi.fn(async () => signedTransaction),
    };
    const connection = {
      sendRawTransaction: vi.fn(async () => 'raw-signature'),
      getSignatureStatuses: vi.fn(async () => ({
        value: [{ err: null, confirmationStatus: 'confirmed' }],
      })),
    };

    await expect(sendSolanaTransaction(
      provider,
      {} as VersionedTransaction,
      connection,
      { pollIntervalMs: 0 },
    )).resolves.toBe('raw-signature');
    expect(connection.sendRawTransaction).toHaveBeenCalledWith(
      new Uint8Array([1, 2, 3]),
      { skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 3 },
    );
  });
});
