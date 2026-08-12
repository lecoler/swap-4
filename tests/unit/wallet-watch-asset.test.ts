import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

const mocks = vi.hoisted(() => ({
  createPublicReadClient: vi.fn(),
  publicRequest: vi.fn(),
  watchAsset: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicReadClient: mocks.createPublicReadClient,
}));

vi.mock('viem/actions', () => ({
  watchAsset: mocks.watchAsset,
}));

import {
  classifyWalletWatchAssetProviderError,
  normalizeWalletAssetImage,
  requestWalletWatchAsset,
} from '../../src/ecosystems/evm/domains/wallet/watch-asset-runtime';

const wallet: WalletState = {
  walletId: 'tokenpocket',
  account: '0x1111111111111111111111111111111111111111',
  chainId: 56,
  provider: {
    request: vi.fn(),
  },
};

const usdt: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'USDT',
  decimals: 18,
  logoUrl: '/assets/tokens/usdt.png',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createPublicReadClient.mockReturnValue({ request: mocks.publicRequest });
  mocks.publicRequest.mockResolvedValue('0x60016000');
  mocks.watchAsset.mockResolvedValue(true);
});

describe('wallet watch asset runtime', () => {
  it('verifies contract code before asking the selected wallet to add an ERC-20 token', async () => {
    const result = await requestWalletWatchAsset({
      chainId: 56,
      wallet,
      token: usdt,
      origin: 'https://swap.example',
    });

    expect(result).toEqual({ status: 'added' });
    expect(mocks.publicRequest).toHaveBeenCalledWith({
      method: 'eth_getCode',
      params: [expect.stringMatching(/^0x[0-9a-fA-F]{40}$/), 'latest'],
    });
    expect(mocks.watchAsset).toHaveBeenCalledWith(
      expect.anything(),
      {
        type: 'ERC20',
        options: {
          address: expect.stringMatching(/^0x[0-9a-fA-F]{40}$/),
          symbol: 'USDT',
          decimals: 18,
          image: 'https://swap.example/assets/tokens/usdt.png',
        },
      },
    );
  });

  it('forwards a symbol longer than 11 characters without truncating it', async () => {
    const result = await requestWalletWatchAsset({
      chainId: 56,
      wallet,
      token: { ...usdt, symbol: 'Matthew Coin' },
    });

    expect(result).toEqual({ status: 'added' });
    expect(mocks.watchAsset).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        options: expect.objectContaining({ symbol: 'Matthew Coin' }),
      }),
    );
  });

  it('accepts exactly 64 Unicode code points at the defensive boundary', async () => {
    const symbol = '🪙'.repeat(64);

    await expect(requestWalletWatchAsset({
      chainId: 56,
      wallet,
      token: { ...usdt, symbol },
    })).resolves.toEqual({ status: 'added' });

    expect(mocks.watchAsset).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        options: expect.objectContaining({ symbol }),
      }),
    );
  });

  it('rejects symbols beyond the defensive 64-character cap before RPC reads', async () => {
    await expect(requestWalletWatchAsset({
      chainId: 56,
      wallet,
      token: { ...usdt, symbol: '🪙'.repeat(65) },
    })).resolves.toEqual({ status: 'error', reason: 'invalid-token' });

    expect(mocks.publicRequest).not.toHaveBeenCalled();
    expect(mocks.watchAsset).not.toHaveBeenCalled();
  });

  it('does not open the wallet prompt when the address has no runtime bytecode', async () => {
    mocks.publicRequest.mockResolvedValue('0x');

    await expect(requestWalletWatchAsset({
      chainId: 56,
      wallet,
      token: usdt,
    })).resolves.toEqual({ status: 'error', reason: 'missing-contract' });
    expect(mocks.watchAsset).not.toHaveBeenCalled();
  });

  it('does not switch networks and rejects a wallet-chain mismatch before RPC reads', async () => {
    await expect(requestWalletWatchAsset({
      chainId: 56,
      wallet: { ...wallet, chainId: 1 },
      token: usdt,
    })).resolves.toEqual({ status: 'error', reason: 'wrong-network' });
    expect(mocks.publicRequest).not.toHaveBeenCalled();
    expect(mocks.watchAsset).not.toHaveBeenCalled();
  });

  it('preserves a wallet false response as a declined result', async () => {
    mocks.watchAsset.mockResolvedValue(false);

    await expect(requestWalletWatchAsset({
      chainId: 56,
      wallet,
      token: usdt,
    })).resolves.toEqual({ status: 'declined' });
  });

  it.each([
    [4001, 'cancelled'],
    [-32601, 'unsupported'],
    [4200, 'unsupported'],
    [-32602, 'invalid-params'],
    [-32002, 'pending-request'],
  ] as const)('maps provider error code %s to %s', (code, reason) => {
    expect(classifyWalletWatchAssetProviderError({
      message: 'wrapped error',
      cause: { code },
    })).toBe(reason);
  });

  it('only forwards HTTPS or same-origin token images', () => {
    expect(normalizeWalletAssetImage('/token.png', 'http://localhost:4173'))
      .toBe('http://localhost:4173/token.png');
    expect(normalizeWalletAssetImage('https://cdn.example/token.png', 'http://localhost:4173'))
      .toBe('https://cdn.example/token.png');
    expect(normalizeWalletAssetImage('http://cdn.example/token.png', 'http://localhost:4173'))
      .toBeUndefined();
    expect(normalizeWalletAssetImage('data:image/png;base64,AA==', 'https://swap.example'))
      .toBeUndefined();
  });
});
