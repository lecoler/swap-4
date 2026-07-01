import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { ManageTokensDialog } from '../../src/ecosystems/evm/components/ManageTokensDialog';

const token: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'W',
  name: 'W Custom',
  decimals: 18,
  imported: true,
};

describe('ManageTokensDialog', () => {
  it('shows compact address, copy button, and clear all action', () => {
    const onClear = vi.fn();
    render(<ManageTokensDialog open tokens={[token]} onClose={vi.fn()} onRemove={vi.fn()} onClear={onClear} />);

    expect(screen.getByText('0x1111...11111111')).toBeTruthy();
    expect(screen.getByRole('button', { name: '复制合约地址' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '全部移除' }));

    expect(onClear).toHaveBeenCalledOnce();
  });

  it('shows a back action when returning to the selector is available', () => {
    const onBack = vi.fn();
    render(
      <ManageTokensDialog
        open
        tokens={[token]}
        onClose={vi.fn()}
        onBack={onBack}
        onRemove={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    const backButton = screen.getByRole('button', { name: '返回选择代币' });
    expect(backButton.textContent).not.toContain('←');
    expect(backButton.querySelector('.back-chevron-icon')).toBeTruthy();

    fireEvent.click(backButton);

    expect(onBack).toHaveBeenCalledOnce();
  });

  it('removes a custom token from the icon action', () => {
    const onRemove = vi.fn();
    render(<ManageTokensDialog open tokens={[token]} onClose={vi.fn()} onRemove={onRemove} onClear={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: '移除' }));

    expect(onRemove).toHaveBeenCalledWith(token);
  });
});
