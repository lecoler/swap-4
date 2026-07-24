import { describe, expect, it, vi } from 'vitest';
import { switchWalletChain } from '../../src/ecosystems/evm/domains/wallet/eip1193';
import type { Eip1193Provider } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { getRpcHttpUrls } from '../../src/ecosystems/evm/config/node';

describe('EIP-1193 chain switching', () => {
  it('switches an existing wallet network to Base', async () => {
    const request = vi.fn(async () => null) as Eip1193Provider['request'];

    await switchWalletChain({ request }, 8453);

    expect(request).toHaveBeenCalledWith({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: '0x2105' }],
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('adds Base with the configured chain metadata when the wallet reports 4902', async () => {
    const missingChain = Object.assign(new Error('unknown chain'), { code: 4902 });
    const request = vi.fn(async ({ method }) => {
      if (method === 'wallet_switchEthereumChain') throw missingChain;
      return null;
    }) as Eip1193Provider['request'];

    await switchWalletChain({ request }, 8453);

    expect(request).toHaveBeenNthCalledWith(2, {
      method: 'wallet_addEthereumChain',
      params: [{
        chainId: '0x2105',
        chainName: 'Base',
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        rpcUrls: [
          'https://base-rpc.publicnode.com',
          'https://mainnet.base.org',
          'https://lively-broken-research.base-mainnet.quiknode.pro/fbf1bd0c1b8a510f2b1d4bde9805699f2ae91500',
        ],
        blockExplorerUrls: ['https://basescan.org'],
      }],
    });
  });

  it('adds Arbitrum One with the verified HTTP fallback list when the wallet reports 4902', async () => {
    const missingChain = Object.assign(new Error('unknown chain'), { code: 4902 });
    const request = vi.fn(async ({ method }) => {
      if (method === 'wallet_switchEthereumChain') throw missingChain;
      return null;
    }) as Eip1193Provider['request'];

    await switchWalletChain({ request }, 42161);

    expect(request).toHaveBeenNthCalledWith(2, {
      method: 'wallet_addEthereumChain',
      params: [{
        chainId: '0xa4b1',
        chainName: 'Arbitrum One',
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        rpcUrls: [
          'https://open-platform.nodereal.io/1511301e49674c9e80120aa432c15eca/arbitrum-nitro',
          'https://arb1.arbitrum.io/rpc',
        ],
        blockExplorerUrls: ['https://arbiscan.io'],
      }],
    });
  });

  it('adds PGP with Native PGA and the three verified RPCs when the wallet reports 4902', async () => {
    const missingChain = Object.assign(new Error('unknown chain'), { code: 4902 });
    const request = vi.fn(async ({ method }) => {
      if (method === 'wallet_switchEthereumChain') throw missingChain;
      return null;
    }) as Eip1193Provider['request'];

    await switchWalletChain({ request }, 860621);

    expect(request).toHaveBeenNthCalledWith(2, {
      method: 'wallet_addEthereumChain',
      params: [{
        chainId: '0xd21cd',
        chainName: 'PGP',
        nativeCurrency: { name: 'PGA', symbol: 'PGA', decimals: 18 },
        rpcUrls: [
          'https://pgpnode.pgachain.org',
          'https://api.elastos.io/pg',
          'https://newpgp.battlechicken.cn',
        ],
        blockExplorerUrls: ['https://pgp.elastos.io'],
      }],
    });
  });

  it('adds X Layer with OKB and all configured RPC fallbacks when the wallet reports 4902', async () => {
    const missingChain = Object.assign(new Error('unknown chain'), { code: 4902 });
    const request = vi.fn(async ({ method }) => {
      if (method === 'wallet_switchEthereumChain') throw missingChain;
      return null;
    }) as Eip1193Provider['request'];

    await switchWalletChain({ request }, 196);

    expect(getRpcHttpUrls(196)).toHaveLength(4);
    expect(request).toHaveBeenNthCalledWith(2, {
      method: 'wallet_addEthereumChain',
      params: [{
        chainId: '0xc4',
        chainName: 'X Layer',
        nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
        rpcUrls: getRpcHttpUrls(196),
        blockExplorerUrls: ['https://www.oklink.com/zh-hans/x-layer/evm'],
      }],
    });
  });
});
