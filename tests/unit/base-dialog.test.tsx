import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { BaseDialog } from '../../src/ecosystems/evm/components/BaseDialog';

describe('BaseDialog', () => {
  it('closes when the backdrop is clicked', () => {
    const onClose = vi.fn();
    render(
      <BaseDialog open title="测试弹层" onClose={onClose}>
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    fireEvent.click(screen.getByRole('dialog', { name: '测试弹层' }));

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does not close when the panel content is clicked', () => {
    const onClose = vi.fn();
    render(
      <BaseDialog open title="测试弹层" onClose={onClose}>
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    fireEvent.click(screen.getByText('内容按钮'));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <BaseDialog open title="测试弹层" onClose={onClose}>
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('renders header actions without closing the dialog', () => {
    const onClose = vi.fn();
    const onAction = vi.fn();
    render(
      <BaseDialog
        open
        title="测试弹层"
        headerActions={
          <button type="button" onClick={onAction}>
            操作
          </button>
        }
        onClose={onClose}
      >
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    fireEvent.click(screen.getByText('操作'));

    expect(onAction).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('renders a leading title action', () => {
    const onBack = vi.fn();
    render(
      <BaseDialog
        open
        title="测试弹层"
        leadingAction={
          <button type="button" aria-label="返回" onClick={onBack}>
            ←
          </button>
        }
        onClose={vi.fn()}
      >
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    fireEvent.click(screen.getByRole('button', { name: '返回' }));

    expect(onBack).toHaveBeenCalledOnce();
  });

  it('uses the localized close label by default', () => {
    render(
      <BaseDialog open title="测试弹层" onClose={vi.fn()}>
        <button type="button">内容按钮</button>
      </BaseDialog>,
    );

    expect(screen.getByRole('button', { name: '关闭' })).toBeTruthy();
  });
});
