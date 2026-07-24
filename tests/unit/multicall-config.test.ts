import { describe, expect, it } from 'vitest';
import { getChain, MULTICALL3_ADDRESS, SUPPORTED_CHAINS, toViemChain } from '../../src/ecosystems/evm/config/chains';

describe('multicall config', () => {
  it('configures multicall3 for every supported chain', () => {
    for (const chain of SUPPORTED_CHAINS) {
      expect(chain.multicall3Address).toBe(MULTICALL3_ADDRESS);
    }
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
});
