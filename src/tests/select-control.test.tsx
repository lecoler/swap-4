import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { SelectControl } from '../ui/SelectControl';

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

    fireEvent.change(screen.getByLabelText('语言'), { target: { value: 'zh-TW' } });

    expect(onChange).toHaveBeenCalledWith('zh-TW');
    expect(document.querySelector('.chevron-icon')).toBeTruthy();
  });
});
