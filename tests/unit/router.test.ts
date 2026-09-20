import { describe, expect, it } from 'vitest';
import { routeFromLocation, routeHref } from '../../src/app/router';

describe('history router', () => {
  it('maps known paths and falls back to swap', () => {
    expect(routeFromLocation('/liquidity').id).toBe('liquidity');
    expect(routeFromLocation('/liquidity/').id).toBe('liquidity');
    expect(routeFromLocation('/transactions').id).toBe('transactions');
    expect(routeFromLocation('/transactions/').id).toBe('transactions');
    expect(routeFromLocation('/swap/').id).toBe('swap');
    expect(routeFromLocation('/swap///').id).toBe('swap');
    expect(routeFromLocation('/history').id).toBe('swap');
    expect(routeFromLocation('/portfolio').id).toBe('swap');
    expect(routeFromLocation('/missing').id).toBe('swap');
    expect(routeFromLocation('/').id).toBe('swap');
  });

  it('builds clean hrefs', () => {
    expect(routeHref('/')).toBe('/');
    expect(routeFromLocation('/bsc').id).toBe('swap');
    expect(routeFromLocation('/solana').id).toBe('swap');
  });
});
