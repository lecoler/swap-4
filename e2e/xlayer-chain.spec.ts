import { expect, test } from '@playwright/test';
import { installMockWallet } from './mocks/wallet';

test('X Layer restores its default pair and exposes V2 plus official Uniswap V3 liquidity', async ({
  page,
}) => {
  await installMockWallet(page, { chainId: 196 });

  await page.goto('/');

  await expect(page.getByRole('button', { name: '选择网络' })).toContainText('X Layer');
  const swapTokenButtons = page.locator('.token-button');
  await expect(swapTokenButtons).toHaveCount(2);
  await expect(swapTokenButtons.nth(0)).toContainText('OKB');
  await expect(swapTokenButtons.nth(1)).toContainText('USDC');

  await page.getByRole('button', { name: '选择网络' }).click();
  const networkDialog = page.getByRole('dialog', { name: '选择网络' });
  await expect(networkDialog.getByRole('button', { name: /X Layer/ })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/liquidity/');
  await expect(page.getByRole('button', { name: '选择网络' })).toContainText('X Layer');
  await page.getByRole('button', { name: 'DEX 类型' }).click();

  const dexList = page.getByRole('listbox', { name: 'DEX 类型' });
  await expect(dexList.getByRole('option')).toHaveCount(6);
  for (const name of [
    'Uniswap V2',
    'Uniswap V3',
    'PotatoSwap V2',
    'DYORSwap V2',
    'XLS V2',
    'OKIE V2',
  ]) {
    await expect(dexList.getByRole('option', { name })).toBeVisible();
  }
  await expect(dexList.getByRole('option', { name: /QuickSwap|Algebra/ })).toHaveCount(0);
});
