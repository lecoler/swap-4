import { expect, test } from '@playwright/test';

test.use({ locale: 'en-US' });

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
  await expect(page.getByText('AbortController')).toBeVisible();
  await expect(page.getByRole('button', { name: '连接钱包' })).toHaveCount(0);
});
