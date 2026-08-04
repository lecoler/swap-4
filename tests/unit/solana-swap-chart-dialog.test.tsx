import { render } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SolanaSwapChartDialog } from '../../src/ecosystems/solana/components/SolanaSwapChartDialog';
import { SOL_NATIVE_TOKEN_ID, USDT_MINT } from '../../src/ecosystems/solana/domains/config';
import type { UseSolanaKlineDataResult } from '../../src/ecosystems/solana/domains/market/use-kline-data';
import type { SolanaToken } from '../../src/ecosystems/solana/domains/types';

const mocks = vi.hoisted(() => ({
  useSolanaKlineData: vi.fn(),
}));

vi.mock('../../src/ecosystems/solana/domains/market/use-kline-data', () => ({
  useSolanaKlineData: mocks.useSolanaKlineData,
}));

const sol: SolanaToken = {
  id: SOL_NATIVE_TOKEN_ID,
  mint: SOL_NATIVE_TOKEN_ID,
  symbol: 'SOL',
  name: 'Solana',
  decimals: 9,
  isNative: true,
};

const usdt: SolanaToken = {
  id: USDT_MINT,
  mint: USDT_MINT,
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 6,
};

const nonCommonInput: SolanaToken = {
  id: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
  mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
  symbol: 'NVDAx',
  name: 'NVIDIA xStock',
  decimals: 8,
};

const nonCommonOutput: SolanaToken = {
  id: 'Custom1111111111111111111111111111111111111',
  mint: 'Custom1111111111111111111111111111111111111',
  symbol: 'CST',
  name: 'Custom Token',
  decimals: 6,
};

describe('SolanaSwapChartDialog', () => {
  beforeEach(() => {
    mocks.useSolanaKlineData.mockReset();
    mocks.useSolanaKlineData.mockReturnValue({
      loading: false,
      status: 'empty',
      error: '',
      data: [],
      refetch: vi.fn(),
    } satisfies UseSolanaKlineDataResult);
  });

  it('selects the only non-common token for the chart', () => {
    render(
      <SolanaSwapChartDialog
        open
        tokenIn={nonCommonInput}
        tokenOut={usdt}
        onClose={vi.fn()}
      />,
    );

    expect(mocks.useSolanaKlineData).toHaveBeenCalledWith(expect.objectContaining({
      token: { mint: nonCommonInput.mint, symbol: nonCommonInput.symbol },
    }));
  });

  it('selects the output token when both sides are common or both are non-common', () => {
    const commonView = render(
      <SolanaSwapChartDialog
        open
        tokenIn={sol}
        tokenOut={usdt}
        onClose={vi.fn()}
      />,
    );
    expect(mocks.useSolanaKlineData).toHaveBeenLastCalledWith(expect.objectContaining({
      token: { mint: usdt.mint, symbol: usdt.symbol },
    }));
    commonView.unmount();

    render(
      <SolanaSwapChartDialog
        open
        tokenIn={nonCommonInput}
        tokenOut={nonCommonOutput}
        onClose={vi.fn()}
      />,
    );
    expect(mocks.useSolanaKlineData).toHaveBeenLastCalledWith(expect.objectContaining({
      token: { mint: nonCommonOutput.mint, symbol: nonCommonOutput.symbol },
    }));
  });
});
