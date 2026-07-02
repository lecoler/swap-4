import { expect, test } from '@playwright/test';
import { mockBscRpc } from './mocks/bsc-rpc';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { mockRouteFi } from './mocks/routefi';
import { connectMockWallet, installMockWallet } from './mocks/wallet';

test('seed quote enables instant local estimates while confirmation is pending', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockBscRpc(page);
  await mockRouteFi(page, { previewDelayMs: 800 });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');

  await page.waitForTimeout(1800);
  await page.getByLabel('支付').fill('2');

  await expect(page.getByLabel('接收')).toHaveValue('1.99584', { timeout: 5000 });
  await expect(page.locator('.swap-cta')).toHaveText('请先连接钱包');
  await expect(page.getByText('获取报价中')).toHaveCount(0);
  await expect(page.getByLabel('接收')).not.toHaveClass(/estimated/);
  await expect(page.getByText('最小接收数量')).toBeVisible();
});

test('estimated quote can be submitted after a silent exact refresh', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockBscRpc(page);
  await mockRouteFi(page, { previewDelayMs: 800 });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await connectMockWallet(page);

  await page.waitForTimeout(1800);
  await page.getByLabel('支付').fill('2');

  await expect(page.getByLabel('接收')).toHaveValue('1.99584', { timeout: 300 });
  await expect(page.locator('.swap-cta')).toHaveText('交易');
  await page.locator('.swap-cta').click();

  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();
});
