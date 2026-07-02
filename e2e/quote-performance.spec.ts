import { expect, test } from '@playwright/test';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { mockRouteFi } from './mocks/routefi';
import { installMockWallet } from './mocks/wallet';

test('slow preview keeps loading feedback and only applies the latest input', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockRouteFi(page, { previewDelayMs: 800 });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await page.getByLabel('支付').fill('1');

  await expect(page.locator('.swap-cta')).toHaveText('请先连接钱包', { timeout: 300 });
  await expect(page.getByText('获取报价中')).toHaveCount(0);
  await page.getByLabel('支付').fill('10');

  await expect(page.getByLabel('接收')).toHaveValue('9.9792');
  await expect(page.getByText('Preview quote is not signed')).toHaveCount(0);
  await expect(page.getByText('Fast route mode returned early')).toHaveCount(0);
  await expect(page.getByText('Desired-output preview uses exact-input execution')).toHaveCount(0);
});
