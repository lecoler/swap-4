import { render, waitFor } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { RoutePath } from '../../src/ecosystems/evm/components/RoutePath';

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  decimals: 18,
};

const wbnb: Token = {
  chainId: 56,
  address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
  symbol: 'WBNB',
  decimals: 18,
};

const worldCup: Token = {
  chainId: 56,
  address: '0x924fa68a0fc644485b8df8abfa0a41c2e7744444',
  symbol: 'World Cup',
  decimals: 18,
};

const cubepeg: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'Cubepeg',
  name: 'Cubepeg',
  decimals: 18,
};

describe('RoutePath', () => {
  it('renders backend route addresses as token symbols', () => {
    const { container } = render(
      <RoutePath
        path={[usdt.address, wbnb.address, worldCup.address]}
        tokenIn={usdt}
        tokenOut={worldCup}
        tokens={[wbnb]}
      />,
    );

    expect(container.textContent).toBe('USDT -> WBNB -> World Cup');
    expect(container.textContent).not.toContain('0x');
  });

  it('renders only DEX protocol icons on each route arrow', () => {
    const { container } = render(
      <RoutePath
        path={[usdt.address, wbnb.address, worldCup.address]}
        protocols={['PancakeSwap V2', 'Uniswap V4']}
        tokenIn={usdt}
        tokenOut={worldCup}
        tokens={[wbnb]}
      />,
    );

    expect(container.textContent).toContain('USDT');
    expect(container.textContent).toContain('WBNB');
    expect(container.textContent).toContain('World Cup');
    expect(container.textContent).not.toContain('V2');
    expect(container.textContent).not.toContain('V4');
    expect(container.textContent).not.toContain('PancakeSwap');
    expect(container.textContent).not.toContain('Uniswap');
    expect(container.querySelectorAll('.route-hop-arrow-svg')).toHaveLength(2);
    expect(Array.from(container.querySelectorAll('.route-hop-badge img')).map((img) => img.getAttribute('src'))).toEqual([
      '/assets/pools/pancakev2.webp',
      '/assets/pools/uniswapv4.webp',
    ]);
    expect(Array.from(container.querySelectorAll('.route-hop-badge')).map((badge) => badge.getAttribute('title'))).toEqual([
      'PancakeSwap V2',
      'Uniswap V4',
    ]);
  });

  it('uses the PancakeSwap V2 icon as the temporary placeholder for generic V2 routes', () => {
    const { container } = render(
      <RoutePath
        path={[usdt.address, worldCup.address]}
        protocols={['V2']}
        tokenIn={usdt}
        tokenOut={worldCup}
      />,
    );

    expect(container.querySelector('.route-hop-badge img')?.getAttribute('src'))
      .toBe('/assets/pools/pancakev2.webp');
    expect(container.querySelector('.route-hop-badge')?.getAttribute('title')).toBe('V2');
    expect(container.querySelector('.route-hop-badge')?.getAttribute('aria-label')).toBe('V2');
  });

  it('renders both X Layer V2 venue icons for a two-leg route', () => {
    const { container } = render(
      <RoutePath
        path={[usdt.address, wbnb.address, worldCup.address]}
        protocols={['PotatoSwap V2', 'DYORSwap V2']}
        tokenIn={usdt}
        tokenOut={worldCup}
        tokens={[wbnb]}
      />,
    );

    expect(
      Array.from(container.querySelectorAll('.route-hop-badge img')).map((img) =>
        img.getAttribute('src'),
      ),
    ).toEqual([
      '/assets/pools/potatoswap.webp',
      '/assets/pools/dyorswap.webp',
    ]);
  });

  it('renders a complete three-hop route without dropping token or protocol nodes', () => {
    const { container } = render(
      <RoutePath
        path={[bnb.address, wbnb.address, usdt.address, worldCup.address]}
        protocols={['Native Bridge', 'PancakeSwap V2', 'Pancake Infinity CL']}
        tokenIn={bnb}
        tokenOut={worldCup}
        tokens={[wbnb, usdt]}
      />,
    );

    expect(container.textContent).toBe('BNBWBNBUSDTWorld Cup');
    expect(container.querySelectorAll('.route-path-segment')).toHaveLength(4);
    expect(container.querySelectorAll('.route-hop-arrow-svg')).toHaveLength(3);
    expect(container.querySelectorAll('.route-hop-badge img')).toHaveLength(2);
    expect(Array.from(container.querySelectorAll('.route-token-symbol')).map((item) => item.getAttribute('title'))).toEqual([
      'BNB',
      'WBNB',
      'USDT',
      'World Cup',
    ]);
  });

  it('renders only internal pool protocol icons on the route arrow', () => {
    const { container } = render(
      <RoutePath
        path={[usdt.address, worldCup.address]}
        protocols={['FourMeme']}
        tokenIn={usdt}
        tokenOut={worldCup}
      />,
    );

    expect(container.textContent).not.toContain('FourMeme');
    expect(container.querySelector('.route-hop-badge img')?.getAttribute('src')).toBe('/assets/pools/fourmemev2.webp');
    expect(container.querySelector('.route-hop-badge')?.getAttribute('title')).toBe('FourMeme');
  });

  it('renders native bridge as a route arrow without a DEX icon', () => {
    const { container } = render(
      <RoutePath
        path={[bnb.address, wbnb.address]}
        protocols={['Native Bridge']}
        tokenIn={bnb}
        tokenOut={wbnb}
      />,
    );

    expect(container.textContent).toContain('BNB');
    expect(container.textContent).toContain('WBNB');
    expect(container.textContent).not.toContain('Native Bridge');
    expect(container.querySelectorAll('.route-hop-arrow-svg')).toHaveLength(1);
    expect(container.querySelector('.route-hop-badge')).toBeNull();
  });

  it('uses OpenFour token-specific icons when the protocol label only says OpenFour', () => {
    const { container } = render(
      <RoutePath
        path={[usdt.address, cubepeg.address]}
        protocols={['OpenFour']}
        tokenIn={usdt}
        tokenOut={cubepeg}
      />,
    );

    expect(container.querySelector('.route-hop-badge img')?.getAttribute('src')).toBe('/assets/pools/cubepeg.webp');
    expect(container.querySelector('.route-hop-badge')?.getAttribute('title')).toBe('OpenFour');
  });

  it('resolves unknown route addresses through one batch call', async () => {
    const resolveTokens = vi.fn(async () => ({
      '0x1111111111111111111111111111111111111111': {
        chainId: 56,
        address: '0x1111111111111111111111111111111111111111' as `0x${string}`,
        symbol: 'W',
        decimals: 18,
      },
    }));
    const { container } = render(
      <RoutePath
        chainId={56}
        path={[usdt.address, '0x1111111111111111111111111111111111111111', worldCup.address]}
        tokenIn={usdt}
        tokenOut={worldCup}
        resolveTokens={resolveTokens}
      />,
    );

    expect(container.textContent).toBe('USDT -> ... -> World Cup');
    await waitFor(() => expect(container.textContent).toBe('USDT -> W -> World Cup'));
    expect(resolveTokens).toHaveBeenCalledOnce();
  });

  it('falls back to compact address when unknown route address cannot be resolved', async () => {
    const { container } = render(
      <RoutePath
        chainId={56}
        path={[usdt.address, '0x1111111111111111111111111111111111111111', worldCup.address]}
        tokenIn={usdt}
        tokenOut={worldCup}
        resolveTokens={vi.fn(async () => ({}))}
      />,
    );

    await waitFor(() => expect(container.textContent).toBe('USDT -> 0x1111...11111111 -> World Cup'));
    expect(container.textContent).not.toContain('未知代币');
  });
});
