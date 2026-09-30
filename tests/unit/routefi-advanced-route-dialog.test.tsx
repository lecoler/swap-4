import { render } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { OnchainAdvancedRouteDialog } from '../../src/ecosystems/evm/components/OnchainAdvancedRouteDialog';
import { routeFiVenueKey } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';
import { buildRouteFiAdvancedRouteDetails } from '../../src/ecosystems/evm/domains/routefi/onchain/route-details';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const usdt: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000012',
  symbol: 'USDT',
  decimals: 18,
};

const meme: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000013',
  symbol: 'MEME',
  decimals: 18,
};

const emptyBytes32 = `0x${'0'.repeat(64)}` as const;

function encodeUniswapV4AdapterData() {
  return encodeAbiParameters(
    parseAbiParameters(
      '(bytes32 poolId, bytes32 venueKey, address poolManager, address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks, bytes hookData, bytes32 hookDataHash, bool quoteEnabled, bool swapEnabled, uint8 hookStatus, bytes extraData) pool, bool zeroForOne',
    ),
    [
      {
        poolId: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        venueKey: routeFiVenueKey('UNISWAP_V4'),
        poolManager: '0x0000000000000000000000000000000000000011',
        currency0: usdt.address,
        currency1: meme.address,
        fee: 3000,
        tickSpacing: 60,
        hooks: '0x0000000000000000000000000000000000000014',
        hookData: '0x',
        hookDataHash: emptyBytes32,
        quoteEnabled: true,
        swapEnabled: false,
        hookStatus: 0,
        extraData: '0x',
      },
      true,
    ],
  );
}

describe('OnchainAdvancedRouteDialog', () => {
  it('renders standard details without a raw route or chain configuration', () => {
    const { container, getByText } = render(<OnchainAdvancedRouteDialog open onClose={vi.fn()}
      tokenIn={usdt} tokenOut={meme} details={{ routeHash: emptyBytes32, poolHopCount: 1, legs: [{
        index: 0, protocolType: 99, protocolLabel: 'Fixture protocol', protocolIconSrc: '/fixture.svg',
        adapter: usdt.address, tokenIn: usdt.address, tokenOut: meme.address, poolAddress: meme.address,
        poolHops: 1, fee: '0.05%', decodeStatus: 'none',
      }] }} />);
    expect(getByText('Fixture protocol')).toBeTruthy();
    expect(getByText('0.05%')).toBeTruthy();
    expect(container.querySelector('.dex-type-icon')?.getAttribute('src')).toBe('/fixture.svg');
    expect(container.textContent).toContain('USDT -> MEME');
  });

  it('renders route summary and per-leg advanced details', () => {
    const { container, getByText, getAllByLabelText } = render(
      <OnchainAdvancedRouteDialog
        open
        onClose={vi.fn()}
        tokenIn={usdt}
        tokenOut={meme}
        details={buildRouteFiAdvancedRouteDetails({
          routeHash: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          poolHopCount: 1,
          legs: [
            {
              protocolType: 4,
              venueKey: routeFiVenueKey('UNISWAP_V4'),
              adapter: '0x0000000000000000000000000000000000000010',
              tokenIn: usdt.address,
              tokenOut: meme.address,
              pool: ZERO_ADDRESS,
              fee: 3000,
              adapterData: encodeUniswapV4AdapterData(),
              poolHops: 1,
            },
          ],
        })}
      />,
    );

    expect(getByText('高级路线详情')).toBeTruthy();
    expect(getByText('#1')).toBeTruthy();
    expect(getByText('Uniswap V4')).toBeTruthy();
    expect(container.textContent).toContain('USDT -> MEME');
    expect(container.textContent).toContain('Pool ID');
    expect(container.textContent).toContain('Currency0');
    expect(container.textContent).toContain('Currency1');
    expect(container.textContent).toContain('Tick 间距');
    expect(container.textContent).not.toContain(ZERO_ADDRESS);
    expect(getAllByLabelText(/复制/).length).toBeGreaterThanOrEqual(3);
  });

  it('shows decode errors without hiding base leg details', () => {
    const { container } = render(
      <OnchainAdvancedRouteDialog
        open
        onClose={vi.fn()}
        details={buildRouteFiAdvancedRouteDetails({
          routeHash: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          poolHopCount: 1,
          legs: [
            {
              protocolType: 4,
              venueKey: routeFiVenueKey('UNISWAP_V4'),
              adapter: '0x0000000000000000000000000000000000000010',
              tokenIn: usdt.address,
              tokenOut: meme.address,
              pool: ZERO_ADDRESS,
              fee: 3000,
              adapterData: '0x1234',
              poolHops: 1,
            },
          ],
        })}
      />,
    );

    expect(container.textContent).toContain('Uniswap V4');
    expect(container.textContent).toContain('池详情解码失败');
  });
});
