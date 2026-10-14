import '../fixtures/legacy-bsc-profile';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import {
  clearHandlerPoolTypeCache,
  detectHandlerPoolTypes,
  handlerPoolKindFromValue,
  handlerPriceKindFromPoolKind,
} from '../../src/ecosystems/evm/domains/handler/handler-pool-types';
import { HandlerPriceKind } from '../../src/ecosystems/evm/domains/handler/handler-types';
import { classifyBscUnifiedTokens } from '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-client';
vi.mock('../../src/ecosystems/evm/domains/unified/chains/bsc/helper-client', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/ecosystems/evm/domains/unified/chains/bsc/helper-client')>(),
  classifyBscUnifiedTokens: vi.fn(),
}));

describe('handler pool types', () => {
  beforeEach(() => {
    clearHandlerPoolTypeCache();
  });

  it('maps contract pool type values to frontend kinds', () => {
    expect(handlerPoolKindFromValue(0n)).toBe('routefi');
    expect(handlerPoolKindFromValue(1n)).toBe('fourmeme');
    expect(handlerPoolKindFromValue(2n)).toBe('openfour');
    expect(handlerPoolKindFromValue(3n)).toBe('flap');
    expect(handlerPoolKindFromValue(4n)).toBe('cheese');
    expect(handlerPoolKindFromValue(99n)).toBe('unknown');
  });

  it('maps detected pool kinds to price request kinds', () => {
    expect(handlerPriceKindFromPoolKind('routefi')).toBe(HandlerPriceKind.RouteFi);
    expect(handlerPriceKindFromPoolKind('fourmeme')).toBe(HandlerPriceKind.FourMeme);
    expect(handlerPriceKindFromPoolKind('openfour')).toBe(HandlerPriceKind.OpenFour);
    expect(handlerPriceKindFromPoolKind('flap')).toBe(HandlerPriceKind.Flap);
    expect(handlerPriceKindFromPoolKind('cheese')).toBe(HandlerPriceKind.Cheese);
    expect(handlerPriceKindFromPoolKind('unknown')).toBe(HandlerPriceKind.RouteFi);
  });

  it('batches unique token addresses without keeping a TTL result cache', async () => {
    const readContract = vi.mocked(classifyBscUnifiedTokens);
    readContract.mockReset().mockResolvedValueOnce({
      '0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444': 'fourmeme',
      '0xa0c9769fcaaf40338514ec6401def4d8bbd07777': 'flap',
    }).mockResolvedValueOnce({ '0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444': 'fourmeme' });
    const first = await detectHandlerPoolTypes({
      chainId: 56,
      tokens: [
        '0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444',
        '0xA0c9769fCaaF40338514ec6401deF4D8bbd07777',
        '0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444',
      ],
    });
    const second = await detectHandlerPoolTypes({
      chainId: 56,
      tokens: ['0x13D6bBb894CB90D9f0968b619AbF7FBe3f8C4444'],
    });

    expect(readContract).toHaveBeenCalledTimes(2);
    expect(readContract.mock.calls[0][0]).toEqual([
      '0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444',
      '0xa0c9769fcaaf40338514ec6401def4d8bbd07777',
    ]);
    expect(readContract.mock.calls[1][0]).toEqual(['0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444']);
    expect(first['0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444']).toBe('fourmeme');
    expect(first['0xa0c9769fcaaf40338514ec6401def4d8bbd07777']).toBe('flap');
    expect(second['0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444']).toBe('fourmeme');
  });

  it('treats native BNB as RouteFi without calling Handler', async () => {
    const readContract = vi.fn();
    const result = await detectHandlerPoolTypes({
      chainId: 56,
      tokens: [ZERO_ADDRESS],
    });

    expect(readContract).not.toHaveBeenCalled();
    expect(result[ZERO_ADDRESS]).toBe('routefi');
  });

  it('returns empty results on unsupported chains', async () => {
    const readContract = vi.fn();

    await expect(detectHandlerPoolTypes({ chainId: 1, tokens: [ZERO_ADDRESS], client: { readContract } })).resolves.toEqual({});
    expect(readContract).not.toHaveBeenCalled();
  });

  it('skips pool detection on Base even though its Handler is configured', async () => {
    const readContract = vi.fn();

    await expect(detectHandlerPoolTypes({
      chainId: 8453,
      tokens: ['0x2Ce1340F1d402aE75aFEb55003d7491645dB1857'],
    })).resolves.toEqual({});
    expect(readContract).not.toHaveBeenCalled();
  });
});
