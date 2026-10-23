import { expect, test } from '@playwright/test';
import { mockAggregator } from './mocks/aggregator';
import { installMultiWallet } from './mocks/wallet';

test('multiple injected wallets require user selection', async ({ page }) => {
  await installMultiWallet(page);
  await mockAggregator(page);

  await page.goto('/');
  await page.getByRole('button', { name: '连接钱包', exact: true }).click();

  await expect(page.getByRole('dialog', { name: '连接钱包' })).toBeVisible();
  await expect(page.getByText('MetaMask')).toBeVisible();
  await expect(page.getByText('OKX Wallet')).toBeVisible();
});
