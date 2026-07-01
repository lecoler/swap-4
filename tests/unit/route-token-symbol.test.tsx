import { render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { RouteTokenSymbol } from '../../src/ecosystems/evm/components/RouteTokenSymbol';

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
            symbol: 'W',
            decimals: 18,
          }}
        />,
      ).container.textContent,
    ).toBe('W');
    expect(render(<RouteTokenSymbol value="0x1111111111111111111111111111111111111111" />).container.textContent).toBe(
      '0x1111...11111111',
    );
  });
});
