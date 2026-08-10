import { render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { getBrowserDiagnostics } from '../../src/shared/compat/browser-diagnostics';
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
    const diagnostics = {
      browser: 'Android System WebView / Chromium 78.0.3904.62',
      language: 'en-US',
      screen: '360 × 740 (DPR 3)',
      system: 'Android 10',
      timeZone: 'Asia/Shanghai',
      userAgent: 'Mozilla/5.0 test WebView',
    };
    const { container } = render(
      <UnsupportedBrowser
        diagnostics={diagnostics}
        report={{ supported: false, missing: ['BigInt'] }}
        language="en-US"
      />,
    );

    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'MuskSwap' })).toBeTruthy();
    expect(container.querySelector('img.brand-mark')?.getAttribute('src')).toBe('/logo.webp');
    expect(screen.getByLabelText('Language')).toBeTruthy();
    expect(screen.getByText('Browser missing required features')).toBeTruthy();
    expect(screen.getByText('BigInt')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Device diagnostic information' })).toBeTruthy();
    expect(screen.getByText('Android System WebView / Chromium 78.0.3904.62')).toBeTruthy();
    expect(screen.getByText('Mozilla/5.0 test WebView')).toBeTruthy();
  });

  it('identifies Android System WebView information without changing the support decision', () => {
    const userAgent = 'Mozilla/5.0 (Linux; Android 10; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/78.0.3904.62 Mobile Safari/537.36';
    const diagnostics = getBrowserDiagnostics({
      devicePixelRatio: 3,
      navigator: {
        language: 'zh-CN',
        platform: 'Linux armv8l',
        userAgent,
      },
      screen: { width: 360, height: 800 },
    });

    expect(diagnostics).toMatchObject({
      browser: 'Android System WebView / Chromium 78.0.3904.62',
      language: 'zh-CN',
      screen: '360 × 800 (DPR 3)',
      system: 'Android 10',
      userAgent,
    });
  });

  it('marks an iOS embedded WebView as an approximate WKWebView runtime', () => {
    const diagnostics = getBrowserDiagnostics({
      navigator: {
        language: 'zh-TW',
        platform: 'iPhone',
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
      },
    });

    expect(diagnostics.system).toBe('iOS 14.2');
    expect(diagnostics.browser).toBe('iOS WKWebView / WebKit 605.1.15');
  });
});
