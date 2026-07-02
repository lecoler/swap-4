import { expect, test } from '@playwright/test';
import { mockRouteFi } from './mocks/routefi';
import { installMockWallet } from './mocks/wallet';

test('switching from the EVM network selector opens the Solana swap shell', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockRouteFi(page);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Swap tokens' })).toBeVisible();

  await page.getByRole('button', { name: 'Select network' }).click();
  await page.getByRole('dialog', { name: 'Select network' }).getByRole('button', { name: /Solana/ }).click();

  await expect(page.getByRole('heading', { name: 'Swap tokens' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Select network' })).toContainText('Solana');
  await expect(page.getByRole('button', { name: 'Connect Wallet', exact: true })).toBeVisible();
  await expect(page.getByText('Solana is not supported yet')).toHaveCount(0);
});
