import { expect, test } from '@playwright/test';
import { installMockWallet } from './mocks/wallet';

test('authorized wallet restores after page reload', async ({ page }) => {
  await installMockWallet(page);

  await page.goto('/');
  await page.getByRole('button', { name: '连接钱包' }).click();
  await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();

  await page.reload();

  await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();
});
