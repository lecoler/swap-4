import { expect, test } from '@playwright/test';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { mockRouteFi } from './mocks/routefi';
import { installMockWallet } from './mocks/wallet';

test('history opens as a dialog with an empty state', async ({ page }) => {
  await installMockWallet(page);
  await mockRouteFi(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await page.getByRole('button', { name: '连接钱包' }).click();
  await page.getByRole('button', { name: '交易记录' }).click();

  await expect(page.getByRole('dialog', { name: '交易记录' })).toBeVisible();
  await expect(page.getByText('当前没有交易记录')).toBeVisible();
});

test('submitted swaps are shown in the history dialog', async ({ page }) => {
  await installMockWallet(page);
  await mockRouteFi(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await page.getByLabel('支付').fill('100');
  await expect(page.getByLabel('期望接收')).toHaveValue('99');
  await page.getByRole('button', { name: '连接钱包' }).click();
  await page.getByRole('button', { name: '提交交易' }).click();
  await expect(page.getByText('交易已提交')).toBeVisible();

  await page.getByRole('button', { name: '交易记录' }).click();

  const dialog = page.getByRole('dialog', { name: '交易记录' });
  await expect(dialog).toBeVisible();
  await expect(page.getByText('100 BNB')).toBeVisible();
  await expect(page.getByText('99 USDT')).toBeVisible();
  await expect(dialog.getByText('0xaaaa...aaaaaaaa')).toBeVisible();
  await expect(dialog.getByRole('link', { name: '在区块浏览器查看交易' })).toHaveAttribute(
    'href',
    'https://bscscan.com/tx/0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  );
  await expect(dialog.getByText('V2 + V3')).toBeVisible();
});
