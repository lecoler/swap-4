import { expect, test } from '@playwright/test';
import { mockAggregator } from './mocks/aggregator';
import { installMockWallet } from './mocks/wallet';

test('custom token management entry points are available', async ({ page }) => {
  await installMockWallet(page);
  await mockAggregator(page);

  await page.goto('/');
  await expect(page).toHaveTitle('MuskSwap');
  await expect(page.getByRole('link', { name: 'MuskSwap' })).toBeVisible();
  await page.locator('.token-button').nth(1).click();
  await page.getByRole('button', { name: '管理代币' }).click();

  await expect(page.getByRole('dialog', { name: '管理代币' })).toBeVisible();
  await expect(page.getByText('暂无自定义代币')).toBeVisible();
  await page.getByRole('button', { name: '返回选择代币' }).click();
  await expect(page.getByRole('dialog', { name: '选择接收代币' })).toBeVisible();
});

test('custom token management can copy compact address and clear all tokens', async ({ page }) => {
  await installMockWallet(page);
  await mockAggregator(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'w.customTokens.v1',
      JSON.stringify({
        56: [
          {
            chainId: 56,
            address: '0x1111111111111111111111111111111111111111',
            symbol: 'W',
            name: 'W Custom',
            decimals: 18,
            imported: true,
            importedAt: 1770000000000,
          },
        ],
      }),
    );
  });

  await page.goto('/');
  await page.locator('.token-button').nth(1).click();
  await page.getByRole('button', { name: '管理代币' }).click();

  const dialog = page.getByRole('dialog', { name: '管理代币' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('0x1111...11111111')).toBeVisible();
  await dialog.getByRole('button', { name: '复制合约地址' }).click();
  await expect(page.getByRole('status').filter({ hasText: '已复制' })).toBeVisible();

  await dialog.getByRole('button', { name: '全部移除' }).click();
  await expect(dialog.getByText('暂无自定义代币')).toBeVisible();
});
