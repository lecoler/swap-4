import { expect, test } from '@playwright/test';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { mockRouteFi } from './mocks/routefi';
import { installMockWallet } from './mocks/wallet';

test('user can quote a desired receive amount', async ({ page }) => {
  await installMockWallet(page);
  await mockRouteFi(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await page.getByLabel('期望接收').fill('100');

  await expect(page.getByLabel('支付')).toHaveValue('101');
  await expect(page.getByText('最多支付')).toBeVisible();

  await page.getByRole('button', { name: '连接钱包' }).click();
  await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();
  await page.getByRole('button', { name: '提交交易' }).click();
  await expect(page.getByText('交易已提交')).toBeVisible();
});
