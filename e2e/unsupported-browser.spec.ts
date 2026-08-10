import { expect, test } from '@playwright/test';

test.use({
  deviceScaleFactor: 3,
  locale: 'en-US',
  userAgent: 'Mozilla/5.0 (Linux; Android 10; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/78.0.3904.62 Mobile Safari/537.36',
  viewport: { width: 360, height: 740 },
});

test('unsupported browser sees an upgrade message before app boot', async ({ page }) => {
  await page.addInitScript(() => {
    // 模拟旧内核缺失 Web3 必需能力，验证入口不会继续加载交易主应用。
    Object.defineProperty(window, 'AbortController', {
      configurable: true,
      value: undefined,
    });
  });

  await page.goto('/');

  await expect(page.getByRole('alert')).toContainText('Browser missing required features');
  await expect(page.getByRole('alert')).toContainText('Upgrade your browser');
  await expect(page.getByText('AbortController')).toBeVisible();
  const diagnostics = page.getByRole('region', { name: 'Device diagnostic information' });
  await expect(diagnostics).toContainText('Android 10');
  await expect(diagnostics).toContainText('Android System WebView / Chromium 78.0.3904.62');
  await expect(diagnostics).toContainText('360 × 740 (DPR 3)');
  await expect(diagnostics).toHaveCSS('font-size', '12px');
  await expect(page.getByRole('button', { name: '连接钱包' })).toHaveCount(0);
});

test('startup syntax errors fall back to diagnostics instead of a blank page', async ({ page }) => {
  await page.addInitScript(() => {
    (window as Window & { __MUSKSWAP_STARTUP_TIMEOUT_MS__?: number })
      .__MUSKSWAP_STARTUP_TIMEOUT_MS__ = 500;
  });
  await page.route(/\/assets\/index-[^/]+\.js(?:\?.*)?$/, async (route) => {
    await route.fulfill({
      body: 'var broken = function () = {};',
      contentType: 'text/javascript',
      status: 200,
    });
  });

  await page.goto('/');

  const fallback = page.locator('#startup-browser-fallback');
  await expect(fallback).toBeVisible();
  await expect(fallback).toHaveAttribute('role', 'alert');
  await expect(fallback).toContainText('Browser could not start MuskSwap');
  await expect(fallback.locator('.unsupported-diagnostics')).toHaveCSS('font-size', '12px');
  await expect(page.locator('#startup-diagnostic-reason'))
    .toContainText(/Module script failed to load|Unexpected token|Application entry timeout/);
  await expect(page.locator('#startup-diagnostic-system')).toHaveText('Android 10');
  await expect(page.locator('#startup-diagnostic-browser'))
    .toHaveText('Android System WebView / Chromium 78.0.3904.62');
  await expect(page.getByRole('button', { name: '连接钱包' })).toHaveCount(0);
});
