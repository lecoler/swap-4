import { render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { getBrowserSupportReport } from '../../src/shared/compat/browser-support';
import { UnsupportedBrowser } from '../../src/shared/compat/UnsupportedBrowser';

const supportedScope = {
  BigInt,
  fetch: () => undefined,
  Promise,
  URL,
  AbortController,
  crypto: {
    getRandomValues: () => undefined,
  },
};

describe('browser support guard', () => {
  it('requires BigInt and other Web3 runtime features', () => {
    const report = getBrowserSupportReport({ ...supportedScope, BigInt: undefined });

    expect(report.supported).toBe(false);
    expect(report.missing).toContain('BigInt');
  });

  it('passes when all required runtime features exist', () => {
    expect(getBrowserSupportReport(supportedScope).supported).toBe(true);
  });

  it('renders a localized unsupported browser message', () => {
    const { container } = render(<UnsupportedBrowser report={{ supported: false, missing: ['BigInt'] }} language="en-US" />);

    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'MuskSwap' })).toBeTruthy();
    expect(container.querySelector('img.brand-mark')?.getAttribute('src')).toBe('/logo.webp');
    expect(screen.getByLabelText('Language')).toBeTruthy();
    expect(screen.getByText('Browser missing required features')).toBeTruthy();
    expect(screen.getByText('BigInt')).toBeTruthy();
  });
});
