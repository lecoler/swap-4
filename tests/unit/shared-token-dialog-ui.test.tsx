import { fireEvent, render, screen } from '@testing-library/preact';
import { createRef } from 'preact';
import { describe, expect, it, vi } from 'vitest';
import { ManageTokensDialogView, TokenSelectorDialogView } from '../../src/shared/components/swap';

describe('shared token dialog UI', () => {
  it('renders token selector rows, common tokens, selected state, and import preview', () => {
    const onQuery = vi.fn();
    const onManage = vi.fn();
    const onSelect = vi.fn();
    const onImport = vi.fn();

    render(
      <TokenSelectorDialogView
        open
        title="选择支付代币"
        query=""
        searchRef={createRef<HTMLInputElement>()}
        commonTokens={[
          {
            id: 'sol',
            symbol: 'SOL',
            avatar: <span class="token-placeholder-icon" />,
            onSelect,
          },
        ]}
        tokens={[
          {
            id: 'sol',
            symbol: 'SOL',
            selected: true,
            avatar: <span class="token-placeholder-icon" />,
            addressLine: <span>Native Token</span>,
            balance: '1.23',
            onSelect,
          },
        ]}
        importPreview={{
          status: 'resolved',
          token: {
            id: 'custom',
            symbol: 'NEW',
            addressLine: <span>NewMint...11111111</span>,
            onSelect,
          },
          onImport,
        }}
        onQuery={onQuery}
        onClose={vi.fn()}
        onManage={onManage}
      />,
    );

    expect(screen.getByText('常用代币')).toBeTruthy();
    expect(screen.getByText('已选择')).toBeTruthy();
    expect(screen.getByText('1.23')).toBeTruthy();
    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), { target: { value: 'new' } });
    fireEvent.click(screen.getByRole('button', { name: '管理代币' }));
    fireEvent.click(screen.getByRole('button', { name: '导入' }));

    expect(onQuery).toHaveBeenCalledWith('new');
    expect(onManage).toHaveBeenCalledOnce();
    expect(onImport).toHaveBeenCalledOnce();
  });

  it('renders managed tokens with remove and clear actions', () => {
    const onRemove = vi.fn();
    const onClear = vi.fn();
    render(
      <ManageTokensDialogView
        open
        tokens={[
          {
            id: 'custom',
            symbol: 'W',
            avatar: <span class="token-placeholder-icon" />,
            addressLine: <span>0x1111...11111111</span>,
            onRemove,
          },
        ]}
        onClose={vi.fn()}
        onClear={onClear}
      />,
    );

    expect(screen.getByText('0x1111...11111111')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '移除' }));
    fireEvent.click(screen.getByRole('button', { name: '全部移除' }));

    expect(onRemove).toHaveBeenCalledOnce();
    expect(onClear).toHaveBeenCalledOnce();
  });
});
