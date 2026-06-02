import { expect, test } from '@playwright/test';

test('unsupported browser sees an upgrade message before app boot', async ({ page }) => {
  await page.addInitScript(() => {
    // 模拟旧内核缺失 BigInt，验证入口不会继续加载 Web3 交易主应用。
    Object.defineProperty(window, 'BigInt', {
      configurable: true,
      value: undefined,
    });
  });

  await page.goto('/');

  await expect(page.getByRole('alert')).toContainText('Browser engine is too old');
  await expect(page.getByText('BigInt')).toBeVisible();
  await expect(page.getByRole('button', { name: '连接钱包' })).toHaveCount(0);
});
