import { expect, test } from '@playwright/test';
import { mockRouteFi } from './mocks/routefi';

test('custom token management entry points are available', async ({ page }) => {
  await mockRouteFi(page);

  await page.goto('/');
  await expect(page).toHaveTitle('MomoSwap');
  await expect(page.getByText('MomoSwap')).toBeVisible();
  await page.getByRole('button', { name: 'USDT' }).click();
  await page.getByRole('button', { name: '管理代币' }).click();

  await expect(page.getByRole('dialog', { name: '管理代币' })).toBeVisible();
  await expect(page.getByText('暂无自定义代币')).toBeVisible();
});
