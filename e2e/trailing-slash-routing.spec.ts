import { expect, test } from '@playwright/test';
import { mockBscRpc } from './mocks/bsc-rpc';
import { installMockWallet } from './mocks/wallet';

test('trailing-slash URLs render their requested routes', async ({ page }) => {
  await installMockWallet(page);
  await mockBscRpc(page);

  await page.goto('/liquidity/');
  await expect(page.locator('.liquidity-page')).toBeVisible();

  await page.goto('/transactions/');
  await expect(page.locator('.transaction-records-page')).toBeVisible();
});
