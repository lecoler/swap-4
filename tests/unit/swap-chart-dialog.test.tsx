import { render, screen } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SwapChartDialog } from '../../src/ecosystems/evm/components/SwapChartDialog';
import type { UseKlineDataResult } from '../../src/ecosystems/evm/domains/market/use-kline-data';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const mocks = vi.hoisted(() => ({
  useKlineData: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/market/use-kline-data', () => ({
  useKlineData: mocks.useKlineData,
}));

const tokenIn: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  decimals: 18,
};

const tokenOut: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'TINY',
  decimals: 18,
};

describe('SwapChartDialog', () => {
  beforeEach(() => {
    mocks.useKlineData.mockReset();
  });

  it('defaults to the 15m window and offers 5m, 4h, and daily windows', () => {
    mocks.useKlineData.mockReturnValue({
      loading: false,
      status: 'empty',
      error: '',
      data: [],
      refetch: vi.fn(),
    } satisfies UseKlineDataResult);

    render(<SwapChartDialog open chainId={56} tokenIn={tokenIn} tokenOut={tokenOut} onClose={vi.fn()} />);

    expect(screen.queryByRole('button', { name: '1m' })).toBeNull();
    expect(screen.getByRole('button', { name: '5m' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '4h' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1D' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '15m' }).className).toContain('active');
    expect(mocks.useKlineData).toHaveBeenCalledWith(expect.objectContaining({
      window: expect.objectContaining({ label: '15m' }),
    }));
  });

  it('formats tiny K-line prices with the shared compact number style', () => {
    mocks.useKlineData.mockReturnValue({
      loading: false,
      status: 'ready',
      error: '',
      pool: {
        address: '0x2222222222222222222222222222222222222222',
        source: 'geckoterminal',
        chartToken: 'base',
        exactPair: true,
      },
      data: [
        { timestamp: 1_720_000_000, open: 2.1e-13, high: 2.3e-13, low: 2e-13, close: 2.13597e-13 },
        { timestamp: 1_720_000_060, open: 2.13597e-13, high: 2.4e-13, low: 2.1e-13, close: 2.13597e-13 },
      ],
      refetch: vi.fn(),
    } satisfies UseKlineDataResult);

    render(<SwapChartDialog open chainId={56} tokenIn={tokenIn} tokenOut={tokenOut} onClose={vi.fn()} />);

    expect(screen.getByText('当前: 0.0₁₂213597')).toBeTruthy();
    expect(document.body.textContent).not.toContain('e-');
  });

  it('labels a Base fallback pool with its actual counterparty token', () => {
    mocks.useKlineData.mockReturnValue({
      loading: false,
      status: 'ready',
      error: '',
      pool: {
        address: '0xea8b7ed6170e0ea3703dde6b496b065a8ececd7b',
        source: 'geckoterminal',
        chartToken: 'base',
        exactPair: false,
        counterpartTokenSymbol: 'WETH',
      },
      data: [
        { timestamp: 1_720_000_000, open: 1, high: 1.2, low: 0.9, close: 1.1 },
      ],
      refetch: vi.fn(),
    } satisfies UseKlineDataResult);

    render(
      <SwapChartDialog
        open
        chainId={8453}
        tokenIn={{ ...tokenIn, chainId: 8453, symbol: 'USDC' }}
        tokenOut={{ ...tokenOut, chainId: 8453, symbol: 'RUSSELL' }}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('RUSSELL / WETH')).toBeTruthy();
    expect(screen.getByText('1 RUSSELL = 1.1 WETH')).toBeTruthy();
    expect(screen.queryByText(/RUSSELL \/ USDC/)).toBeNull();
  });
});
