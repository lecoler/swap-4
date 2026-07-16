import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureSolanaSdkRuntime, loadSolanaSdkModule } from '../../src/ecosystems/solana/domains/sdk-runtime';

describe('Solana SDK runtime', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('installs the Buffer shim only when requested', async () => {
    vi.stubGlobal('Buffer', undefined);

    await ensureSolanaSdkRuntime();

    expect(globalThis.Buffer).toBeDefined();
  });

  it('installs Buffer before evaluating an SDK module loader', async () => {
    vi.stubGlobal('Buffer', undefined);
    let bufferReadyWhenLoaded = false;

    const result = await loadSolanaSdkModule(async () => {
      bufferReadyWhenLoaded = Boolean(globalThis.Buffer);
      return 'loaded';
    });

    expect(bufferReadyWhenLoaded).toBe(true);
    expect(result).toBe('loaded');
  });
});
