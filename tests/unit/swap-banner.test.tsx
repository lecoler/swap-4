import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { SwapBanner } from '../../src/shared/components/swap/SwapBanner';

describe('SwapBanner', () => {
  it('keeps the existing placeholder while banner data is loading', () => {
    const { container } = render(<SwapBanner loading />);

    expect(container.querySelector('.swap-banner-placeholder')).toBeTruthy();
  });

  it('renders a verified external banner as a safe new-tab link', () => {
    const onSettled = vi.fn();
    render(<SwapBanner
      loading={false}
      banner={{
        imageUrl: 'https://app.example/testResources/data/banner-images/banner.png',
        visible: true,
        linkUrl: 'https://t.me/MuskSwapFinance',
      }}
      onSettled={onSettled}
    />);

    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe('https://t.me/MuskSwapFinance');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    const image = screen.getByRole('img');
    expect(image.getAttribute('src')).toContain('/testResources/data/banner-images/banner.png');
    expect(image.getAttribute('loading')).toBe('eager');
    expect(image.getAttribute('fetchpriority')).toBe('high');
    fireEvent.load(image);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('collapses the banner slot when no active banner exists', () => {
    const onSettled = vi.fn();
    const { container } = render(<SwapBanner loading={false} onSettled={onSettled} />);

    expect(container.childElementCount).toBe(0);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('shows a retry action when a cold banner request is unavailable', () => {
    const onRetry = vi.fn();
    render(<SwapBanner loading={false} error="Failed to load banner" onRetry={onRetry} />);

    expect(screen.getByRole('status').textContent).toContain('Failed to load banner');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
