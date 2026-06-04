import { render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { RouteTokenSymbol } from '../components/RouteTokenSymbol';

describe('RouteTokenSymbol', () => {
  it('renders known symbol, loading placeholder, and compact fallback', () => {
    expect(render(<RouteTokenSymbol value="0x1111111111111111111111111111111111111111" loading />).container.textContent).toBe('...');
    expect(
      render(
        <RouteTokenSymbol
          value="0x1111111111111111111111111111111111111111"
          token={{
            chainId: 56,
            address: '0x1111111111111111111111111111111111111111',
            symbol: 'MOMO',
            decimals: 18,
          }}
        />,
      ).container.textContent,
    ).toBe('MOMO');
    expect(render(<RouteTokenSymbol value="0x1111111111111111111111111111111111111111" />).container.textContent).toBe(
      '0x1111...11111111',
    );
  });
});
