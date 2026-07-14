import { afterEach, describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '../../src/shared/static-data';

describe('static data digest', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('hashes bytes when Web Crypto is unavailable on an insecure LAN origin', async () => {
    vi.stubGlobal('crypto', undefined);

    await expect(sha256Hex(new TextEncoder().encode('abc'))).resolves.toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('hashes multi-block input when SubtleCrypto is unavailable', async () => {
    vi.stubGlobal('crypto', {});

    await expect(sha256Hex(new TextEncoder().encode('The quick brown fox jumps over the lazy dog'))).resolves.toBe(
      'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592',
    );
  });
});
