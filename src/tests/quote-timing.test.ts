import { describe, expect, it, vi } from 'vitest';
import { finishQuoteTiming, startQuoteTiming } from '../swap/quote-timing';

describe('quote timing', () => {
  it('returns a timing mark with the start time', () => {
    const mark = startQuoteTiming('swap-preview', { enabled: false, now: () => 120 });

    expect(mark.label).toBe('swap-preview');
    expect(mark.startedAt).toBe(120);
    expect(mark.enabled).toBe(false);
  });

  it('calculates elapsed milliseconds', () => {
    let now = 100;
    const mark = startQuoteTiming('swap-preview', { enabled: false, now: () => now });
    now = 345;

    expect(finishQuoteTiming(mark)).toBe(245);
  });

  it('does not log when diagnostics are disabled', () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const mark = startQuoteTiming('swap-preview', { enabled: false, now: () => 1 });

    finishQuoteTiming(mark);

    expect(debug).not.toHaveBeenCalled();
    debug.mockRestore();
  });

  it('logs diagnostics when enabled', () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    let now = 10;
    const mark = startQuoteTiming('swap-preview', { enabled: true, now: () => now });
    now = 42;

    finishQuoteTiming(mark, { status: 'success' });

    expect(debug).toHaveBeenCalledWith('[quote-timing]', 'swap-preview', {
      elapsedMs: 32,
      status: 'success',
    });
    debug.mockRestore();
  });
});
