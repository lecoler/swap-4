import { describe, expect, it } from 'vitest';
import {
  getChain,
  MULTICALL3_ADDRESS,
  PGP_MULTICALL3_ADDRESS,
  SUPPORTED_CHAINS,
  toViemChain,
  type AppChain,
} from '../../src/ecosystems/evm/config/chains';

describe('multicall config', () => {
  it('requires an explicit multicall3 address for every supported chain', () => {
    for (const chain of SUPPORTED_CHAINS) {
      expect(chain.multicall3Address).toMatch(/^0x[0-9a-fA-F]{40}$/);
    }
  });

  it('preserves a chain-specific multicall3 address in viem config', () => {
    const candidateChain: AppChain = {
      ...getChain(8453),
      id: 860621,
      key: 'pgp',
      name: 'PGP',
      multicall3Address: PGP_MULTICALL3_ADDRESS,
    };

    expect(toViemChain(candidateChain).contracts?.multicall3?.address).toBe(
      PGP_MULTICALL3_ADDRESS,
    );
  });

  it('uses the verified chain-specific Multicall3 for production PGP', () => {
    const viemChain = toViemChain(getChain(860621));

    expect(viemChain.contracts?.multicall3?.address).toBe(
      PGP_MULTICALL3_ADDRESS,
    );
    expect(viemChain.nativeCurrency.symbol).toBe('PGA');
    expect(viemChain.blockExplorers?.default.url).toBe('https://pgp.elastos.io');
  });

  it('passes multicall3 address to viem chain config', () => {
    const viemChain = toViemChain(getChain(8453));

    expect(viemChain.contracts?.multicall3?.address).toBe(MULTICALL3_ADDRESS);
    expect(viemChain.id).toBe(8453);
    expect(viemChain.blockExplorers?.default.url).toBe('https://basescan.org');
    expect(getChain(8453).blockExplorerIconSrc).toBe('/assets/chains/basescan-favicon.webp');
  });

  it('keeps Arbitrum explorer and Multicall3 on the shared chain config', () => {
    const viemChain = toViemChain(getChain(42161));

    expect(viemChain.contracts?.multicall3?.address).toBe(MULTICALL3_ADDRESS);
    expect(viemChain.id).toBe(42161);
    expect(viemChain.blockExplorers?.default.url).toBe('https://arbiscan.io');
    expect(getChain(42161).blockExplorerIconSrc).toBe('/assets/chains/arbitrum.svg');
  });

  it('keeps X Layer explorer and Multicall3 on the shared chain config', () => {
    const viemChain = toViemChain(getChain(196));

    expect(viemChain.contracts?.multicall3?.address).toBe(MULTICALL3_ADDRESS);
    expect(viemChain.id).toBe(196);
    expect(viemChain.nativeCurrency.symbol).toBe('OKB');
    expect(viemChain.blockExplorers?.default.url).toBe(
      'https://www.oklink.com/zh-hans/x-layer/evm',
    );
    expect(getChain(196).blockExplorerIconSrc).toBe('/assets/chains/xlayer.webp');
  });

  it('keeps Robinhood explorer and Multicall3 on the shared chain config', () => {
    const viemChain = toViemChain(getChain(4663));

    expect(viemChain.contracts?.multicall3?.address).toBe(MULTICALL3_ADDRESS);
    expect(viemChain.id).toBe(4663);
    expect(viemChain.nativeCurrency.symbol).toBe('ETH');
    expect(viemChain.blockExplorers?.default.url).toBe(
      'https://robinhoodchain.blockscout.com',
    );
    expect(getChain(4663).blockExplorerIconSrc).toBe(
      '/assets/chains/robinhood.webp',
    );
  });
});
