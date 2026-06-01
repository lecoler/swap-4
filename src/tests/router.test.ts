import { describe, expect, it } from 'vitest';
import { routeFromHash, routeHref } from '../app/router';

describe('hash router', () => {
  it('maps known hashes and falls back to swap', () => {
    expect(routeFromHash('#/liquidity').id).toBe('liquidity');
    expect(routeFromHash('#/missing').id).toBe('swap');
    expect(routeFromHash('').id).toBe('swap');
  });

  it('builds static-safe hrefs', () => {
    expect(routeHref('/swap')).toBe('#/swap');
  });
});
