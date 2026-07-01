import { render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { LoadingInline } from '../../src/ecosystems/evm/components/LoadingInline';

describe('LoadingInline', () => {
  it('renders an accessible inline loading indicator', () => {
    render(<LoadingInline />);

    expect(screen.getByRole('status', { name: '加载中' })).toBeTruthy();
  });

  it('supports custom loading labels', () => {
    render(<LoadingInline label="余额加载中" />);

    expect(screen.getByRole('status', { name: '余额加载中' })).toBeTruthy();
  });
});
