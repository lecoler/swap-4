import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { CopyIconButton } from '../../src/ecosystems/evm/components/CopyIconButton';

describe('CopyIconButton', () => {
  it('copies the provided value and stops row click propagation', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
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
    expect(screen.getByRole('button', { name: '复制地址' }).querySelector('.copy-icon')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('已复制'));
  });

  it('falls back to textarea copy when Clipboard API is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    render(<CopyIconButton value="0x2222" ariaLabel="复制地址" />);

    fireEvent.click(screen.getByRole('button', { name: '复制地址' }));
    await Promise.resolve();

    expect(execCommand).toHaveBeenCalledWith('copy');
    await waitFor(() => expect(screen.getByRole('button', { name: '复制地址' }).dataset.copied).toBe('true'));
    expect(screen.getByRole('button', { name: '复制地址' }).textContent).toBe('');
    expect(screen.getByRole('status').textContent).toBe('已复制');
  });

  it('renders copied feedback outside clipping parents', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    render(
      <div style={{ overflow: 'hidden' }}>
        <CopyIconButton value="0x3333" ariaLabel="复制地址" />
      </div>,
    );

    fireEvent.click(screen.getByRole('button', { name: '复制地址' }));

    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('已复制'));
    expect(screen.getByRole('status').parentElement).toBe(document.body);
  });
});
