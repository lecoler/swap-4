import { expect, test } from '@playwright/test';
import { mockRouteFi } from './mocks/routefi';
import { installMockSolanaWallet } from './mocks/solana-wallet';
import { installMockWallet } from './mocks/wallet';

test.use({ locale: 'en-US' });

test('switching from the EVM network selector opens the Solana swap shell', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await installMockSolanaWallet(page);
  await mockRouteFi(page);
  await page.addInitScript(() => {
    localStorage.setItem('w.userPreferences.v2', JSON.stringify({
      schemaVersion: 2,
      appearance: {},
      navigation: { networkKind: 'evm' },
      swap: {},
      ui: { announcementLatestReadId: '9999999999999' },
      chainSettings: {},
      walletHints: {},
    }));
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Swap tokens' })).toBeVisible();

  await page.getByRole('button', { name: 'Select network' }).click();
  await page.getByRole('dialog', { name: 'Select network' }).getByRole('button', { name: /Solana/ }).click();

  await expect(page.getByRole('heading', { name: 'Swap tokens' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Select network' })).toContainText('Solana');
  await expect(page.getByRole('button', { name: 'Connect Wallet', exact: true })).toBeVisible();
  await expect(page.getByText(/unsupported Solana|暂不支持 Solana/i)).toHaveCount(0);
  await page.getByRole('button', { name: 'Connect Wallet', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Connect Wallet' }).getByRole('button', { name: /Phantom/ })).toBeVisible();
});
