import { expect, test } from '@playwright/test';
import { installMockWallet } from './mocks/wallet';
import { mockAggregator } from './mocks/aggregator';
import { mockGoPlus } from './mocks/goplus';
import { installMockSolanaWallets, mockSolanaSwapApis } from './mocks/solana-wallet';

test.use({ viewport: { width: 360, height: 568 }, locale: 'en-US' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    for (const capability of ['requestIdleCallback', 'cancelIdleCallback', 'IntersectionObserver', 'ResizeObserver']) {
      Object.defineProperty(window, capability, { configurable: true, value: undefined });
    }
  });
});

for (const ecosystem of ['evm', 'solana'] as const) {
  test(`${ecosystem} supports input and short-screen dialogs without optional browser APIs`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    if (ecosystem === 'evm') {
      await installMockWallet(page);
      await mockAggregator(page);
      await mockGoPlus(page);
    } else {
      await installMockSolanaWallets(page);
      await mockSolanaSwapApis(page);
    }
    await page.goto('/');
    await page.getByLabel('Pay', { exact: true }).fill('0.001');
    await expect(page.getByLabel('Receive', { exact: true })).not.toHaveValue('');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.locator('.token-button').first().click();
    const dialog = page.getByRole('dialog', { name: 'Select pay token' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Search name or contract address')).toBeEditable();
    expect(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}
