import { expect, test } from '@playwright/test';
import { installMockWallet } from './mocks/wallet';

test('Arbitrum wallet context restores its default pair and Uniswap-only liquidity profiles', async ({
  page,
}) => {
  await installMockWallet(page, { chainId: 42161 });

  await page.goto('/');

  await expect(page.getByRole('button', { name: '选择网络' })).toContainText('Arbitrum One');
  const swapTokenButtons = page.locator('.token-button');
  await expect(swapTokenButtons).toHaveCount(2);
  await expect(swapTokenButtons.nth(0)).toContainText('ETH');
  await expect(swapTokenButtons.nth(1)).toContainText('USDC');

  await page.goto('/liquidity/');
  await expect(page.getByRole('button', { name: '选择网络' })).toContainText('Arbitrum One');
  await page.getByRole('button', { name: 'DEX 类型' }).click();

  await expect(page.getByRole('option', { name: 'Uniswap V2' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Uniswap V3' })).toBeVisible();
  await expect(page.getByRole('option', { name: /PancakeSwap|FST/ })).toHaveCount(0);

  await page.getByRole('option', { name: 'Uniswap V3' }).click();
  const feeGroup = page.getByRole('group', { name: '费率档位' });
  await expect(feeGroup.getByRole('button')).toHaveText(['0.3%', '0.05%', '0.01%', '1%']);
  await expect(feeGroup.getByRole('button', { name: '0.3%' })).toHaveClass(/active/);
});
