import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { CopyIconButton } from '../ui/CopyIconButton';

describe('CopyIconButton', () => {
  it('copies the provided value and stops row click propagation', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const onRowClick = vi.fn();
    render(
      <div onClick={onRowClick}>
        <CopyIconButton value="0x1111" ariaLabel="复制地址" />
      </div>,
    );

    fireEvent.click(screen.getByRole('button', { name: '复制地址' }));
    await Promise.resolve();

    expect(writeText).toHaveBeenCalledWith('0x1111');
    expect(onRowClick).not.toHaveBeenCalled();
  });
});
