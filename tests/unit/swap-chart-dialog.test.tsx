import { render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { SwapChartDialog } from '../../src/components/SwapChartDialog';
import type { UseKlineDataResult } from '../../src/domains/market/use-kline-data';
import type { Token } from '../../src/domains/routefi/types';

const mocks = vi.hoisted(() => ({
  useKlineData: vi.fn(),
}));

vi.mock('../../src/domains/market/use-kline-data', () => ({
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
  it('formats tiny K-line prices with the shared compact number style', () => {
    mocks.useKlineData.mockReturnValue({
      loading: false,
      status: 'ready',
      error: '',
      pool: {
        address: '0x2222222222222222222222222222222222222222',
        source: 'geckoterminal',
        chartToken: 'base',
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
});
