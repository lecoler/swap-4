import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { ThemeModeControl } from '../../src/shared/components/ThemeModeControl';

describe('ThemeModeControl', () => {
  it('renders a compact header action that switches from light to dark', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ThemeModeControl mode="light" variant="header" onChange={onChange} />,
    );

    const button = screen.getByRole('button', { name: /Switch to dark mode|切换到深色模式/ });
    expect(button.getAttribute('title')).toMatch(/Switch to dark mode|切换到深色模式/);
    expect(container.querySelector('.theme-mode-control-header .theme-mode-control-sun')).toBeTruthy();
    expect(container.querySelector('.theme-mode-control-header .theme-mode-control-moon')).toBeNull();

    fireEvent.click(button);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('dark');
  });

  it('shows the current dark theme icon while keeping the label as the next action', () => {
    const { container } = render(
      <ThemeModeControl mode="dark" variant="header" onChange={vi.fn()} />,
    );

    expect(screen.getByRole('button', { name: /Switch to light mode|切换到浅色模式/ })).toBeTruthy();
    expect(container.querySelector('.theme-mode-control-header .theme-mode-control-moon')).toBeTruthy();
    expect(container.querySelector('.theme-mode-control-header .theme-mode-control-sun')).toBeNull();
  });

  it('renders the current settings switch semantics and switches from dark to light', () => {
    const onChange = vi.fn();
    render(<ThemeModeControl mode="dark" variant="settings" onChange={onChange} />);

    const button = screen.getByRole('switch', { name: /Dark mode|深色模式/ });
    expect(button.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(button);

    expect(onChange).toHaveBeenCalledWith('light');
  });
});
