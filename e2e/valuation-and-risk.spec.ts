import { expect, test } from '@playwright/test';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { mockRouteFi } from './mocks/routefi';
import { installMockWallet } from './mocks/wallet';

test('valuation and risk panel render third-party data', async ({ page }) => {
  await installMockWallet(page);
  await mockRouteFi(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await page.getByLabel('支付').fill('100');

  await expect(page.getByText('支付估值')).toBeVisible();
  await expect(page.getByText('GoPlus')).toBeVisible();
  await page.getByRole('button', { name: '查看风险详情' }).click();
  await expect(page.getByText('买入税')).toBeVisible();
});
