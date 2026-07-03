import { expect, test } from '@playwright/test';
import {
  MOCK_SOLANA_ADDRESS,
  MOCK_SOLANA_SIGNATURE,
  USDT_MINT,
  getMockSolanaTransactions,
  installMockSolanaWallets,
  mockSolanaSwapApis,
} from './mocks/solana-wallet';

test.use({ locale: 'en-US' });

test('solana swap reuses the shared swap UI and completes a mocked transaction', async ({ page }) => {
  const quoteUrls: string[] = [];
  const geckoUrls: string[] = [];

  await installMockSolanaWallets(page);
  await mockSolanaSwapApis(page);
  page.on('request', (request) => {
    const url = request.url();
    if (url.startsWith('https://node.muskcloud.club/solQuote')) quoteUrls.push(url);
    if (url.includes('/networks/solana/')) geckoUrls.push(url);
  });

  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Swap tokens' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Select network' })).toContainText('Solana');
  await page.getByRole('button', { name: 'Connect Wallet', exact: true }).click();
  const connectDialog = page.getByRole('dialog', { name: 'Connect Wallet' });
  await expect(connectDialog.getByRole('button', { name: /Phantom/ })).toBeVisible();
  await expect(connectDialog.getByRole('button', { name: /Trust Wallet/ })).toBeVisible();
  await expect(connectDialog.getByRole('button', { name: /Coinbase Wallet/ })).toBeVisible();
  await expect(connectDialog.getByRole('button', { name: /Bitget/ })).toBeVisible();
  await connectDialog.getByRole('button', { name: /Phantom/ }).click();
  await expect(page.getByRole('button', { name: /7xKX/ })).toBeVisible();

  await page.getByRole('button', { name: /7xKX/ }).click();
  const walletDialog = page.getByRole('dialog', { name: 'Wallet details' });
  await expect(walletDialog).toBeVisible();
  await expect(walletDialog).toContainText('Phantom');
  await expect(walletDialog).toContainText('7xKX...gZGH');
  await expect(walletDialog).toContainText('Solana');
  await expect(walletDialog.getByRole('button', { name: 'Copy contract address' })).toBeVisible();
  await expect(walletDialog.getByRole('button', { name: 'Disconnect wallet' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByLabel('Pay').fill('1');
  await expect(page.getByLabel('Receive')).toHaveValue('140');
  await expect.poll(() => quoteUrls.some((url) => new URL(url).searchParams.get('platformFeeBps') === '100')).toBe(true);
  await expect(page.locator('.amount-usd').filter({ hasText: '$140' })).toBeVisible();
  await expect(page.locator('.detail-route-value')).toContainText('SOL');
  await expect(page.locator('.detail-route-value')).toContainText('USDT');
  await expect(page.locator('.detail-route-value')).not.toContainText('Jupiter');
  await page.getByRole('button', { name: 'Details' }).click();
  const routeDialog = page.getByRole('dialog', { name: 'Advanced Route Details' });
  await expect(routeDialog).toContainText('Jupiter');
  await page.keyboard.press('Escape');

  await expect(page.getByRole('button', { name: /Low risk|Medium risk|High risk|Unknown/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Settings' }).click();
  const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(settingsDialog).toContainText('Priority fee');
  await expect(settingsDialog).not.toContainText('Save Gas');
  await expect(settingsDialog).not.toContainText('Fast mode');
  await page.keyboard.press('Escape');

  expect(geckoUrls).toHaveLength(0);
  await page.getByRole('button', { name: 'Open K-line chart' }).click();
  await expect(page.getByRole('dialog', { name: 'K-Line' })).toBeVisible();
  await expect.poll(() => geckoUrls.some((url) => url.includes('/networks/solana/'))).toBe(true);
  await page.keyboard.press('Escape');

  await page.locator('.token-button').first().click();
  const tokenDialog = page.getByRole('dialog', { name: 'Select pay token' });
  await expect(tokenDialog).toContainText('Common Tokens');
  await expect(tokenDialog.getByRole('button', { name: 'Manage Tokens' })).toBeVisible();
  await tokenDialog.getByLabel('Search name or contract address').fill('USDT');
  await expect(tokenDialog.locator('.token-row').filter({ hasText: 'USDT' })).toContainText(USDT_MINT.slice(0, 4));
  await page.keyboard.press('Escape');

  await expect(page.locator('.swap-cta')).toHaveText('Confirm Swap');
  await page.locator('.swap-cta').click();
  await expect(page.getByRole('region', { name: 'On-chain transaction notifications' }).getByText('Success').first()).toBeVisible();
  await expect(await getMockSolanaTransactions(page)).toContain(MOCK_SOLANA_SIGNATURE);

  await page.getByRole('button', { name: 'History' }).click();
  const historyDialog = page.getByRole('dialog', { name: 'History' });
  await expect(historyDialog).toBeVisible();
  await expect(historyDialog).toContainText('1 SOL');
  await expect(historyDialog).toContainText('140 USDT');
  await expect(historyDialog.getByRole('link', { name: 'View transaction on block explorer' })).toHaveAttribute(
    'href',
    `https://solscan.io/tx/${MOCK_SOLANA_SIGNATURE}`,
  );
});
