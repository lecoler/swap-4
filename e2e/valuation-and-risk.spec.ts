import { expect, test } from '@playwright/test';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockRouteFi } from './mocks/routefi';

test('valuation panel renders third-party price data', async ({ page }) => {
  await mockRouteFi(page);
  await mockGeckoTerminal(page);

  await page.goto('/');
  await page.getByLabel('支付').fill('100');

  await expect(page.getByText('$99')).toBeVisible();
  await expect(page.getByRole('button', { name: '切换价格代币' })).toContainText('1 USDT = $1');
});
