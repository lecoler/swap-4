import { expect, test } from '@playwright/test';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { mockRouteFi } from './mocks/routefi';
import { connectMockWallet, installMockWallet } from './mocks/wallet';

test('history opens as a dialog with an empty state', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockRouteFi(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await connectMockWallet(page);
  await page.getByRole('button', { name: '历史记录' }).click();

  await expect(page.getByRole('dialog', { name: '历史记录' })).toBeVisible();
  await expect(page.locator('.trade-history-empty')).toContainText('当前没有历史记录');
});

test('submitted swaps are shown in the history dialog', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockRouteFi(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await page.getByLabel('支付').fill('100');
  await expect(page.getByLabel('接收')).toHaveValue('99.792');
  await connectMockWallet(page);
  await expect(page.locator('.swap-cta')).toHaveText('交易');
  await page.locator('.swap-cta').click();
  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();

  await page.getByRole('button', { name: '历史记录' }).click();

  const dialog = page.getByRole('dialog', { name: '历史记录' });
  await expect(dialog).toBeVisible();
  await expect(page.getByText('100 BNB')).toBeVisible();
  await expect(page.getByText('99.792 USDT')).toBeVisible();
  await expect(dialog.getByText('0xaaaa...aaaaaaaa')).toBeVisible();
  await expect(dialog.getByRole('link', { name: '在区块浏览器查看交易' })).toHaveAttribute(
    'href',
    'https://bscscan.com/tx/0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  );
});
