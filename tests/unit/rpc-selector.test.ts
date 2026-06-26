import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRpcSelectionForTests, getSelectedRpcEndpoints, startRpcSelection } from '../../src/domains/rpc/rpc-selector';

describe('rpc selector', () => {
  beforeEach(() => {
    clearRpcSelectionForTests();
  });

  it('disables an injected read endpoint after wallet chain changes', async () => {
    const listeners = new Map<string, () => void>();
    const provider = {
      request: vi.fn(async ({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x38';
        if (method === 'eth_blockNumber') return '0x123';
        return undefined;
      }),
      on: vi.fn((event: string, listener: () => void) => {
        listeners.set(event, listener);
      }),
    };

    await startRpcSelection({ chainId: 56, injectedProvider: provider });
    const [endpoint] = getSelectedRpcEndpoints(56);

    expect(endpoint.kind).toBe('injected');
    expect(endpoint.disabled).toBeFalsy();

    listeners.get('chainChanged')?.();

    expect(endpoint.disabled).toBe(true);
  });
});
