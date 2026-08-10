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
