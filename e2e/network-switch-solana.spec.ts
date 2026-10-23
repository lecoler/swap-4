import { expect, test } from '@playwright/test';
import { mockAggregator } from './mocks/aggregator';
import { installMockSolanaWallet, mockSolanaSwapApis, SOLANA_RPC_URL } from './mocks/solana-wallet';
import { installMockWallet } from './mocks/wallet';

test.use({ locale: 'en-US' });

test('switching from the EVM network selector opens the Solana swap shell', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await installMockSolanaWallet(page);
  await mockAggregator(page);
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

test('restored Solana balances recover from failed EVM-to-Solana reads without reloading', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await installMockSolanaWallet(page);
  await mockAggregator(page);
  await mockSolanaSwapApis(page);
  await page.addInitScript(() => {
    localStorage.setItem('w.userPreferences.v2', JSON.stringify({
      schemaVersion: 2,
      appearance: {},
      navigation: { networkKind: 'evm' },
      swap: {},
      ui: { announcementLatestReadId: '9999999999999' },
      chainSettings: {},
      walletHints: { lastSolanaWalletId: 'phantom' },
    }));
  });
  let rpcRecovered = false;
  const failedMethods = new Set<string>();
  await page.route(SOLANA_RPC_URL, async (route) => {
    const { method } = route.request().postDataJSON() as { method: string };
    if (!rpcRecovered && ['getBalance', 'getTokenAccountsByOwner'].includes(method)) {
      failedMethods.add(method);
      await route.fulfill({ status: 503, body: 'Temporary RPC failure' });
      return;
    }
    await route.fallback();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Select network' }).click();
  await page.getByRole('dialog', { name: 'Select network' }).getByRole('button', { name: /Solana/ }).click();
  await expect(page.getByRole('button', { name: '7xKX...gZGH', exact: true })).toBeVisible();
  await expect.poll(() => failedMethods.size).toBe(2);
  await expect(page.locator('.amount-balance-value')).toHaveText(['--', '--']);

  rpcRecovered = true;
  await expect(page.getByLabel('Balance 5', { exact: true })).toBeVisible({ timeout: 8_000 });
  await expect(page.getByLabel('Balance 250', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Select network' }).click();
  await page.getByRole('dialog', { name: 'Select network' }).getByRole('button', { name: /^BSC/ }).click();
  await expect(page.getByRole('button', { name: 'Select network' })).toContainText('BSC');
  await page.getByRole('button', { name: 'Select network' }).click();
  await page.getByRole('dialog', { name: 'Select network' }).getByRole('button', { name: /Solana/ }).click();
  await expect(page.getByLabel('Balance 5', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Balance 250', { exact: true })).toBeVisible();
});
