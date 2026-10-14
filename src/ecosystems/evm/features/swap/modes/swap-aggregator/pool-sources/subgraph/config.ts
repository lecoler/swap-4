import type { Address } from 'viem';
import type { SubgraphSource } from './types';

// The proxy owns subgraph IDs and authentication. Unsupported chains make no request.
const CHAINS: Record<number, { alias: string; manager: Address }> = {
  1: { alias: 'ethereum', manager: '0x000000000004444c5dc75cb358380d2e3de08a90' },
  56: { alias: 'bsc', manager: '0x28e2ea090877bf75740558f6bfb36a5ffee9e9df' },
  8453: { alias: 'base', manager: '0x498581ff718922c3f8e6a244956af099b2652b2b' },
  42161: { alias: 'arbitrum', manager: '0x360e68faccca8ca495c1b759fd9eee466db9fb32' },
};
export function subgraphSources(chainId: number, baseUrl = 'https://api.muskswap.club'): SubgraphSource[] {
  const chain = CHAINS[chainId];if (!chain) return [];
  const root = `${baseUrl.replace(/\/$/, '')}/graph/${chain.alias}`;
  if (chainId === 56) {
    // V2 lacks a verified full index; CL upstreams currently fail. Keep their
    // schemas available, but make no requests until a working index is verified.
    const sources: (SubgraphSource & { enabled?: false })[] = [
      { chainId, protocol: 0, endpoint: `${root}/pancake-v2`, feeField: 'feeTier', enabled: false },
      { chainId, protocol: 1, endpoint: `${root}/pancake-v3`, feeField: 'feeTier', schema: 'messari-v3' },
      { chainId, protocol: 2, endpoint: `${root}/v4`, feeField: 'feeTier', manager: chain.manager },
      { chainId, protocol: 4, endpoint: `${root}/infinity-cl`, feeField: 'feeTier', manager: '0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b', enabled: false },
      { chainId, protocol: 5, endpoint: `${root}/infinity-bin`, feeField: 'feeTier', manager: '0xc697d2898e0d09264376196696c51d7abbbaa4a9' },
    ];
    return sources.filter((s) => s.enabled !== false);
  }
  return ([0, 1, 2] as const).map((protocol) => ({ chainId, protocol,
    endpoint: `${root}/v${protocol + 2}`,
    manager: protocol === 2 ? chain.manager : undefined,
    feeField: chainId === 1 && protocol === 2 ? 'fee' : 'feeTier',
  }));
}
