import { expect, test, type Page } from '@playwright/test';
import { decodeFunctionData } from 'viem';
import { flapTradeAbi } from '../src/ecosystems/evm/domains/quotes/internal/flap-trade-abi';
import { mockBscRpc } from './mocks/bsc-rpc';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { connectMockWallet, getMockWalletTransactions, installMockWallet } from './mocks/wallet';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const FLAP_TOKEN = '0xf2e5af875a262b50ed7724f3da903689239f7777';
const FLAP_PORTAL = '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0';

async function setupFlapPage(page: Page) {
  await installMockWallet(page, { mockRpc: false });
  await mockBscRpc(page, {
    flap: {
      token: FLAP_TOKEN,
      nativeToQuoteSwapEnabled: true,
      allowance: 2n ** 256n - 1n,
    },
  });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);
  await page.addInitScript(([token, native]) => {
    window.localStorage.setItem(
      'w.customTokens.v1',
      JSON.stringify({
        56: [{
          chainId: 56,
          address: token,
          symbol: 'FLAP',
          name: 'Flap Token',
          decimals: 18,
          imported: true,
          importedAt: 1_770_000_000_000,
        }],
      }),
    );
    window.localStorage.setItem(
      'w.swapTokens.v1:56',
      JSON.stringify({ tokenIn: native, tokenOut: token }),
    );
  }, [FLAP_TOKEN, ZERO_ADDRESS]);
  await page.goto('/');
  await expect(page.locator('[data-swap-mode="flap"]')).toBeVisible();
  await expect(page.locator('.token-button').first()).toContainText('USDT');
}

test('BSC Flap normalizes another common token to BNB and submits one exact-input Portal swap', async ({ page }) => {
  await setupFlapPage(page);

  await page.locator('.token-button').first().click();
  const dialog = page.getByRole('dialog', { name: '选择支付代币' });
  const symbols = dialog.locator('.token-list .token-symbol-line strong');
  await expect(symbols.nth(0)).toHaveText('USDT');
  await expect(symbols.nth(1)).toHaveText('FLAP');
  await expect(symbols.nth(2)).toHaveText('BNB');

  await dialog.getByLabel('搜索名称或合约地址').fill('USDC');
  await dialog.locator('.token-row').filter({ hasText: 'USDC' }).click();
  await expect(page.locator('.token-button').first()).toContainText('BNB');
  await expect(page.locator('[data-swap-mode="flap"]')).toBeVisible();

  await page.getByLabel('支付').fill('0.001');
  await expect(page.getByLabel('接收')).toHaveValue('100');
  await expect(page.getByLabel('接收')).toHaveAttribute('readonly', '');

  await connectMockWallet(page);
  await expect(page.locator('.swap-cta')).toBeEnabled();
  await page.locator('.swap-cta').click();
  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();

  const transactions = await getMockWalletTransactions(page);
  expect(transactions).toHaveLength(1);
  const swap = transactions[0];
  expect(String(swap?.to).toLowerCase()).toBe(FLAP_PORTAL);
  expect(swap?.value).toBe('0x38d7ea4c68000');
  const decoded = decodeFunctionData({ abi: flapTradeAbi, data: String(swap?.data) as `0x${string}` });
  expect(decoded.functionName).toBe('swapExactInput');
  const params = decoded.args?.[0];
  expect(params?.inputToken.toLowerCase()).toBe(ZERO_ADDRESS);
  expect(params?.outputToken.toLowerCase()).toBe(FLAP_TOKEN);
  expect(params?.permitData).toBe('0x');
});

test('BSC Flap sells the internal token to BNB through one exact-input Portal swap', async ({ page }) => {
  await setupFlapPage(page);

  await page.locator('.token-button').first().click();
  const dialog = page.getByRole('dialog', { name: '选择支付代币' });
  await dialog.getByLabel('搜索名称或合约地址').fill('BNB');
  await dialog.locator('.token-list .token-row').filter({ hasText: /^BNB/ }).first().click();
  await expect(page.locator('.token-button').first()).toContainText('BNB');
  await page.getByRole('button', { name: '切换代币' }).click();
  await expect(page.locator('.token-button').first()).toContainText('FLAP');
  await expect(page.locator('.token-button').nth(1)).toContainText('BNB');
  await expect(page.locator('[data-swap-mode="flap"]')).toBeVisible();

  await page.getByLabel('支付').fill('1');
  await expect(page.getByLabel('接收')).not.toHaveValue('');
  await connectMockWallet(page);
  await expect(page.locator('.swap-cta')).toBeEnabled();
  await page.locator('.swap-cta').click();
  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();

  const transactions = await getMockWalletTransactions(page);
  expect(transactions).toHaveLength(1);
  const swap = transactions[0];
  expect(String(swap?.to).toLowerCase()).toBe(FLAP_PORTAL);
  expect(swap?.value).toBeUndefined();
  const decoded = decodeFunctionData({ abi: flapTradeAbi, data: String(swap?.data) as `0x${string}` });
  expect(decoded.functionName).toBe('swapExactInput');
  const params = decoded.args?.[0];
  expect(params?.inputToken.toLowerCase()).toBe(FLAP_TOKEN);
  expect(params?.outputToken.toLowerCase()).toBe(ZERO_ADDRESS);
  expect(params?.permitData).toBe('0x');
});
