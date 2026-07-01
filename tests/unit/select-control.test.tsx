import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { SelectControl } from '../../src/ecosystems/evm/components/SelectControl';

describe('SelectControl', () => {
  it('renders options and emits selected value', () => {
    const onChange = vi.fn();
    render(
      <SelectControl
        ariaLabel="语言"
        value="zh-CN"
        onChange={onChange}
        options={[
          { value: 'zh-CN', label: '简体中文' },
          { value: 'zh-TW', label: '繁體中文' },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '语言' }));
    expect(screen.getByRole('listbox', { name: '语言' })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: '繁體中文' }));

    expect(onChange).toHaveBeenCalledWith('zh-TW');
    expect(document.querySelector('.chevron-icon')).toBeTruthy();
  });

  it('renders a short selected label for compact mobile styling', () => {
    render(
      <SelectControl
        ariaLabel="语言"
        value="zh-CN"
        onChange={vi.fn()}
        options={[
          { value: 'zh-CN', label: '简体中文', shortLabel: '简' },
          { value: 'zh-TW', label: '繁體中文', shortLabel: '繁' },
        ]}
      />,
    );

    expect(document.querySelector('.select-control-label-short')?.textContent).toBe('简');
    fireEvent.click(screen.getByRole('button', { name: '语言' }));
    expect(screen.getByRole('option', { name: '繁體中文' })).toBeTruthy();
  });
});
