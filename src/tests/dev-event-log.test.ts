import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logDevEvent } from '../debug/dev-event-log';

describe('dev event log', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('prints all scopes when no runtime filter is configured', () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);

    logDevEvent('swap-refresh', 'tick:start', { requestKey: 'quote:1' });
    logDevEvent('timer', 'task:run:start', { id: 'swap-refresh' });

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:swap-refresh]',
      'tick:start',
      expect.objectContaining({ requestKey: 'quote:1' }),
    );
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:timer]',
      'task:run:start',
      expect.objectContaining({ id: 'swap-refresh' }),
    );
  });

  it('does not evaluate payload when scope is filtered out', () => {
    localStorage.setItem('w.debugScopes', 'swap-refresh');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const payload = vi.fn(() => ({ url: 'https://bsc-mainnet.nodereal.io/v1/full-key' }));

    logDevEvent('rpc-selection', 'probe:completed', payload);

    expect(payload).not.toHaveBeenCalled();
    expect(debug).not.toHaveBeenCalled();
  });

  it('prints full endpoint url without masking in development logs', () => {
    localStorage.setItem('w.debugScopes', 'rpc-selection');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);

    logDevEvent('rpc-selection', 'probe:completed', {
      url: 'https://bsc-mainnet.nodereal.io/v1/full-key',
    });

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:rpc-selection]',
      'probe:completed',
      expect.objectContaining({
        url: 'https://bsc-mainnet.nodereal.io/v1/full-key',
      }),
    );
  });

  it('supports wildcard scope filter', () => {
    localStorage.setItem('w.debugScopes', '*');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);

    logDevEvent('handler-tax', 'simulate:start', { tokenCount: 2 });

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:handler-tax]',
      'simulate:start',
      expect.objectContaining({ tokenCount: 2 }),
    );
  });
});
