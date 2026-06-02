import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { Token } from '../routefi/types';
import { TokenSelector } from '../ui/TokenSelector';

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const custom: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'MOMO',
  name: 'Momo Custom',
  decimals: 18,
  imported: true,
};

function renderSelector(overrides: Partial<Parameters<typeof TokenSelector>[0]> = {}) {
  return render(
    <TokenSelector
      title="选择支付代币"
      open
      chainId={56}
      selectedToken={bnb}
      tokens={[bnb, usdt, custom]}
      onClose={vi.fn()}
      onSelect={vi.fn()}
      onImport={vi.fn()}
      onManage={vi.fn()}
      {...overrides}
    />,
  );
}

describe('TokenSelector', () => {
  it('renders search, network, popular tokens, and selected state', () => {
    renderSelector();

    expect(screen.getByLabelText('搜索名称或合约地址')).toBeTruthy();
    expect(screen.getByText('Network: BNB Chain')).toBeTruthy();
    expect(screen.getByText('热门代币')).toBeTruthy();
    expect(screen.getByText('已选择')).toBeTruthy();
  });

  it('filters tokens by query', () => {
    renderSelector();

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), { target: { value: 'momo' } });

    expect(screen.getByText('MOMO')).toBeTruthy();
    expect(screen.queryByText('USDT')).toBeNull();
  });

  it('keeps import and manage entry points available', () => {
    const onImport = vi.fn();
    const onManage = vi.fn();
    renderSelector({ onImport, onManage });

    fireEvent.click(screen.getByRole('button', { name: '导入代币' }));
    fireEvent.click(screen.getByRole('button', { name: '管理代币' }));

    expect(onImport).toHaveBeenCalledOnce();
    expect(onManage).toHaveBeenCalledOnce();
  });
});
