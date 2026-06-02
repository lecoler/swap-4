import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { Token } from '../routefi/types';
import { ManageTokensDialog } from '../ui/ManageTokensDialog';

const token: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'MOMO',
  name: 'Momo Custom',
  decimals: 18,
  imported: true,
};

describe('ManageTokensDialog', () => {
  it('shows compact address, copy button, and clear all action', () => {
    const onClear = vi.fn();
    render(<ManageTokensDialog open tokens={[token]} onClose={vi.fn()} onRemove={vi.fn()} onClear={onClear} />);

    expect(screen.getByText('0x1111...111111')).toBeTruthy();
    expect(screen.getByRole('button', { name: '复制合约地址' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '全部移除' }));

    expect(onClear).toHaveBeenCalledOnce();
  });
});
