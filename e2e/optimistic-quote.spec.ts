import { expect, test } from '@playwright/test';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { mockRouteFi } from './mocks/routefi';
import { installMockWallet } from './mocks/wallet';

test('seed quote enables instant local estimates while confirmation is pending', async ({ page }) => {
  await mockRouteFi(page, { previewDelayMs: 800 });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');

  await page.waitForTimeout(1800);
  await page.getByLabel('支付').fill('2');

  await expect(page.getByLabel('期望接收')).toHaveValue('1.98', { timeout: 300 });
  await expect(page.locator('.swap-cta')).toHaveText('Swap');
  await expect(page.getByText('获取报价中')).toHaveCount(0);
  await expect(page.getByLabel('期望接收')).not.toHaveClass(/estimated/);
  await expect(page.getByText('报价确认中')).toBeVisible();
  await expect(page.getByLabel('报价确认中')).toBeVisible();
});

test('estimated quote can be submitted after a silent exact refresh', async ({ page }) => {
  await installMockWallet(page);
  await mockRouteFi(page, { previewDelayMs: 800 });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await page.getByRole('button', { name: '连接钱包' }).click();

  await page.waitForTimeout(1800);
  await page.getByLabel('支付').fill('2');

  await expect(page.getByLabel('期望接收')).toHaveValue('1.98', { timeout: 300 });
  await expect(page.locator('.swap-cta')).toHaveText('Swap');
  await page.getByRole('button', { name: '提交交易' }).click();

  await expect(page.getByText('交易已提交')).toBeVisible();
});
