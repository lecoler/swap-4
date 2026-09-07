import { render, screen } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SwapChartDialog } from '../../src/ecosystems/evm/components/SwapChartDialog';
import type { UseKlineDataResult } from '../../src/ecosystems/evm/domains/market/use-kline-data';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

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

const nonCommonTokenIn: Token = {
  ...tokenOut,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'UPPER',
};

describe('SwapChartDialog', () => {
  beforeEach(() => {
    mocks.useKlineData.mockReset();
    mocks.useKlineData.mockReturnValue({
      loading: false,
      status: 'empty',
      error: '',
      data: [],
      refetch: vi.fn(),
    } satisfies UseKlineDataResult);
  });

  it('defaults to the 15m window and offers 5m, 4h, and daily windows', () => {
    render(<SwapChartDialog open chainId={56} tokenIn={tokenIn} tokenOut={tokenOut} onClose={vi.fn()} />);

    expect(screen.queryByRole('button', { name: '1m' })).toBeNull();
    expect(screen.getByRole('button', { name: '5m' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '4h' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1D' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '15m' }).className).toContain('active');
    expect(mocks.useKlineData).toHaveBeenCalledWith(expect.objectContaining({
      token: tokenOut,
      window: expect.objectContaining({ label: '15m' }),
    }));
  });

  it('shows one token in USD and formats tiny prices with the shared compact number style', () => {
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

    expect(screen.getByText('TINY')).toBeTruthy();
    expect(screen.getByText('USD')).toBeTruthy();
    expect(screen.getByText('当前: $0.0₁₂213597')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '切换图表代币' })).toBeNull();
    expect(document.body.textContent).not.toContain('TINY /');
    expect(document.body.textContent).not.toContain('e-');
  });

  it('selects the upper token when it is the only non-common token', () => {
    render(
      <SwapChartDialog
        open
        chainId={56}
        tokenIn={nonCommonTokenIn}
        tokenOut={tokenIn}
        onClose={vi.fn()}
      />,
    );

    expect(mocks.useKlineData).toHaveBeenLastCalledWith(expect.objectContaining({
      token: nonCommonTokenIn,
    }));
  });

  it('selects the lower output token when both sides share the same common classification', () => {
    const commonOutput = { ...tokenIn, symbol: 'BNB-OUT' };
    const commonView = render(
      <SwapChartDialog
        open
        chainId={56}
        tokenIn={tokenIn}
        tokenOut={commonOutput}
        onClose={vi.fn()}
      />,
    );
    expect(mocks.useKlineData).toHaveBeenLastCalledWith(expect.objectContaining({
      token: commonOutput,
    }));
    commonView.unmount();

    render(
      <SwapChartDialog
        open
        chainId={56}
        tokenIn={nonCommonTokenIn}
        tokenOut={tokenOut}
        onClose={vi.fn()}
      />,
    );
    expect(mocks.useKlineData).toHaveBeenLastCalledWith(expect.objectContaining({
      token: tokenOut,
    }));
  });
});
