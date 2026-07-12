import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRpcSelectionForTests, getSelectedRpcEndpoints, startRpcSelection } from '../../src/ecosystems/evm/domains/rpc/rpc-selector';

describe('rpc selector', () => {
  beforeEach(() => {
    clearRpcSelectionForTests();
    vi.stubGlobal('WebSocket', undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not include injected wallet endpoints in selected RPC endpoints', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify([
          { id: 1, result: '0x38' },
          { id: 2, result: '0x123' },
        ]), { status: 200 }),
      ),
    );

    await startRpcSelection({ chainId: 56 });
    const endpoints = getSelectedRpcEndpoints(56);

    expect(endpoints.length).toBeGreaterThan(0);
    expect(endpoints.some((endpoint) => endpoint.id.startsWith('injected:'))).toBe(false);
  });
});
