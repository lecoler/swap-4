import { expect, test } from '@playwright/test';
import { installMockWallet } from './mocks/wallet';

test('Robinhood restores ETH/USDG and exposes standard Uniswap V2/V3 liquidity', async ({
  page,
}) => {
  await installMockWallet(page, { chainId: 4663 });

  await page.goto('/');

  await expect(page.getByRole('button', { name: '选择网络' })).toContainText('Robinhood');
  const swapTokenButtons = page.locator('.token-button');
  await expect(swapTokenButtons).toHaveCount(2);
  await expect(swapTokenButtons.nth(0)).toContainText('ETH');
  await expect(swapTokenButtons.nth(1)).toContainText('USDG');

  await page.getByRole('button', { name: '选择网络' }).click();
  const networkDialog = page.getByRole('dialog', { name: '选择网络' });
  await expect(networkDialog.getByRole('button', { name: /Robinhood/ })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/liquidity/');
  await expect(page.getByRole('button', { name: '选择网络' })).toContainText('Robinhood');
  await page.getByRole('button', { name: 'DEX 类型' }).click();

  const dexList = page.getByRole('listbox', { name: 'DEX 类型' });
  await expect(dexList.getByRole('option')).toHaveCount(2);
  await expect(dexList.getByRole('option', { name: 'Uniswap V2' })).toBeVisible();
  await expect(dexList.getByRole('option', { name: 'Uniswap V3' })).toBeVisible();

  await dexList.getByRole('option', { name: 'Uniswap V3' }).click();
  const feeGroup = page.getByRole('group', { name: '费率档位' });
  await expect(feeGroup.getByRole('button')).toHaveText(['0.01%', '0.05%', '0.3%', '1%']);
  await expect(feeGroup.getByRole('button', { name: '0.01%' })).toHaveClass(/active/);
});
