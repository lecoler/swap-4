import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { LiquidityPairSelector } from '../../src/ecosystems/evm/features/liquidity/components/LiquidityPairSelector';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};

describe('LiquidityPairSelector', () => {
  it('renders two empty token selector buttons', () => {
    render(
      <LiquidityPairSelector
        tokenPairLabel="交易对"
        selectTokenLabel="选择代币"
        onSelectTokenA={vi.fn()}
        onSelectTokenB={vi.fn()}
      />,
    );

    expect(screen.getByText('交易对')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: '选择代币' })).toHaveLength(2);
  });

  it('renders selected token symbols and emits side-specific select events', () => {
    const onSelectTokenA = vi.fn();
    const onSelectTokenB = vi.fn();

    render(
      <LiquidityPairSelector
        tokenPairLabel="交易对"
        selectTokenLabel="选择代币"
        tokenA={bnb}
        tokenB={usdt}
        onSelectTokenA={onSelectTokenA}
        onSelectTokenB={onSelectTokenB}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'BNB' }));
    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));

    expect(onSelectTokenA).toHaveBeenCalledTimes(1);
    expect(onSelectTokenB).toHaveBeenCalledTimes(1);
  });
});
