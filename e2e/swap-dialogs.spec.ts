import { expect, test } from '@playwright/test';
import { mockAggregator } from './mocks/aggregator';
import { mockGoPlus } from './mocks/goplus';
import { connectMockWallet, getMockWalletTransactions, installMockWallet } from './mocks/wallet';
import { installMockSolanaWallets, mockSolanaSwapApis } from './mocks/solana-wallet';

test('EVM settings and approval management share one dialog lifecycle', async ({ page }) => {
  await installMockWallet(page);
  await mockAggregator(page);
  await mockGoPlus(page);
  await page.goto('/');
  await connectMockWallet(page);
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const settings = page.getByRole('dialog', { name: '设置', exact: true });
  await expect(settings).toBeVisible();
  await settings.getByRole('button', { name: '授权管理', exact: true }).click();
  const approvals = page.getByRole('dialog', { name: '授权管理', exact: true });
  await expect(approvals).toBeVisible();
  await expect(settings).not.toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await approvals.getByRole('button', { name: '返回设置', exact: true }).click();
  await expect(settings).toBeVisible();
  await expect(approvals).not.toBeVisible();
  await settings.getByRole('button', { name: '关闭设置' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await getMockWalletTransactions(page)).toHaveLength(0);
});

test.describe('Solana dialog lifecycle', () => {
  test.use({ locale: 'en-US' });

  test('closes settings and opens the independent token selector', async ({ page }) => {
    await installMockSolanaWallets(page);
    await mockSolanaSwapApis(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Swap tokens' })).toBeVisible();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
    await expect(settings).toBeVisible();
    await settings.getByRole('button', { name: 'Close settings' }).click();
    await page.locator('.token-button').first().click();
    await expect(page.getByRole('dialog', { name: 'Select pay token' })).toBeVisible();
    await expect(settings).not.toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
  });
});
