import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logDevEvent } from '../../src/shared/debug/dev-event-log';
import {
  clearSwapQuoteTimingForTests,
  getSwapQuoteTimingCorrelationCountForTests,
  recordSwapQuoteTiming,
} from '../../src/ecosystems/evm/features/swap/quote/swap-quote-timing';

describe('dev event log', () => {
  beforeEach(() => {
    localStorage.clear();
    clearSwapQuoteTimingForTests();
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

  it('ignores runtime scope filters and still prints all scopes', () => {
    localStorage.setItem('w.debugScopes', 'swap-refresh');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const payload = vi.fn(() => ({ url: 'https://rpc.example/v1/full-key' }));

    logDevEvent('rpc-selection', 'probe:completed', payload);

    expect(payload).toHaveBeenCalledTimes(1);
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:rpc-selection]',
      'probe:completed',
      expect.objectContaining({ url: 'https://rpc.example/v1/full-key' }),
    );
  });

  it('prints full endpoint url without masking in development logs', () => {
    localStorage.setItem('w.debugScopes', 'rpc-selection');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);

    logDevEvent('rpc-selection', 'probe:completed', {
      url: 'https://rpc.example/v1/full-key',
    });

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:rpc-selection]',
      'probe:completed',
      expect.objectContaining({
        url: 'https://rpc.example/v1/full-key',
      }),
    );
  });

  it('prints every scope without checking wildcard filters', () => {
    localStorage.setItem('w.debugScopes', '*');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);

    logDevEvent('handler-tax', 'simulate:start', { tokenCount: 2 });

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:handler-tax]',
      'simulate:start',
      expect.objectContaining({ tokenCount: 2 }),
    );
  });

  it('supports wallet diagnostics scope', () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);

    logDevEvent('wallet', 'provider:detected', { count: 1 });

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:wallet]',
      'provider:detected',
      expect.objectContaining({ count: 1 }),
    );
  });

  it('prints error-level events with console.error', () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    logDevEvent('routefi-submit', 'estimate-gas:error', { message: 'intrinsic gas too low' }, 'error');

    expect(error).toHaveBeenCalledWith(
      '[w-debug:routefi-submit]',
      'estimate-gas:error',
      expect.objectContaining({ message: 'intrinsic gas too low' }),
    );
    expect(debug).not.toHaveBeenCalled();
  });

  it('keeps quote timing correlations bounded and clears terminal entries', () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    for (let index = 0; index < 20; index += 1) {
      recordSwapQuoteTiming('token:selected', { contextKey: `56|token-${index}|usdt|exactIn` });
    }

    expect(getSwapQuoteTimingCorrelationCountForTests()).toBe(16);
    recordSwapQuoteTiming('quote:displayed', { contextKey: '56|token-19|usdt|exactIn', terminal: true });

    expect(getSwapQuoteTimingCorrelationCountForTests()).toBe(15);
    expect(debug).toHaveBeenLastCalledWith(
      '[w-debug:swap-quote-timing]',
      'quote:displayed',
      expect.objectContaining({
        contextKey: '56|token-19|usdt|exactIn',
        endToEndDurationMs: expect.any(Number),
      }),
    );
  });
});
