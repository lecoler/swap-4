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

  it('exposes keyboard-navigable token section tabs', () => {
    const onSelectTab = vi.fn();
    render(
      <TokenSelectorDialogView
        open
        title="选择支付代币"
        query=""
        commonTokens={[]}
        tokens={[]}
        importPreview={{ status: 'hidden' }}
        sectionTabs={{
          activeId: 'all',
          items: [
            { id: 'all', label: '全部代币' },
            { id: 'custom', label: '自定义' },
          ],
          onSelect: onSelectTab,
        }}
        noResults
        noResultsMessage="暂无自定义代币"
        onQuery={vi.fn()}
        onClose={vi.fn()}
        onManage={vi.fn()}
      />,
    );

    const allTab = screen.getByRole('tab', { name: '全部代币' });
    const customTab = screen.getByRole('tab', { name: '自定义' });
    expect(screen.getByRole('tablist')).toBeTruthy();
    expect(allTab.getAttribute('aria-controls')).toBeTruthy();
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(allTab.id);

    fireEvent.keyDown(allTab, { key: 'ArrowRight' });

    expect(onSelectTab).toHaveBeenCalledWith('custom');
    expect(document.activeElement).toBe(customTab);
  });
});
