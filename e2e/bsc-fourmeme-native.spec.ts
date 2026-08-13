import { expect, test, type Page } from '@playwright/test';
import { decodeFunctionData } from 'viem';
import { fourMemeHelperTradeAbi } from '../src/ecosystems/evm/domains/quotes/internal/fourmeme-trade-abi';
import { mockBscRpc } from './mocks/bsc-rpc';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { connectMockWallet, getMockWalletTransactions, installMockWallet } from './mocks/wallet';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const FOURMEME_TOKEN = '0x10e99a830a5f763a3fa16c27569ac86809964444';
const FOURMEME_HELPER = '0xf251f83e40a78868fcfa3fa4599dad6494e46034';

async function setupFourMemePage(page: Page) {
  await installMockWallet(page, { mockRpc: false });
  await mockBscRpc(page, {
    fourMeme: {
      token: FOURMEME_TOKEN,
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
          address: token.toLowerCase(),
          symbol: 'FOUR',
          name: 'FourMeme Token',
          decimals: 18,
          imported: true,
          importedAt: 1_770_000_000_000,
        }],
      }),
    );
    window.localStorage.setItem(
      'w.swapTokens.v1:56',
      JSON.stringify({ tokenIn: native, tokenOut: token.toLowerCase() }),
    );
  }, [FOURMEME_TOKEN, ZERO_ADDRESS]);
  await page.goto('/');
  await expect(page.locator('[data-swap-mode="fourmeme"]')).toBeVisible();
  await expect(page.locator('.token-button').first()).toContainText('USDT');
}

test('BSC FourMeme first normalizes to raised token, then uses one official BNB Helper swap', async ({ page }) => {
  await setupFourMemePage(page);

  await page.locator('.token-button').first().click();
  const dialog = page.getByRole('dialog', { name: '选择支付代币' });
  const symbols = dialog.locator('.token-list .token-symbol-line strong');
  await expect(symbols.nth(0)).toHaveText('USDT');
  await expect(symbols.nth(1)).toHaveText('FOUR');
  await expect(symbols.nth(2)).toHaveText('BNB');

  await dialog.getByLabel('搜索名称或合约地址').fill('WBNB');
  await dialog.locator('.token-row').filter({ hasText: 'WBNB' }).click();
  await expect(page.locator('.token-button').first()).toContainText('BNB');
  await expect(page.locator('[data-swap-mode="fourmeme"]')).toBeVisible();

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
  expect(String(swap?.to).toLowerCase()).toBe(FOURMEME_HELPER);
  expect(swap?.value).toBe('0x38d7ea4c68000');
  const decoded = decodeFunctionData({
    abi: fourMemeHelperTradeAbi,
    data: String(swap?.data) as `0x${string}`,
  });
  expect(decoded.functionName).toBe('buyWithEth');
  expect((decoded.args?.[1] as string).toLowerCase()).toBe(FOURMEME_TOKEN.toLowerCase());
});

test('BSC FourMeme sells the internal token to BNB through one official Helper swap', async ({ page }) => {
  await setupFourMemePage(page);

  await page.locator('.token-button').first().click();
  const dialog = page.getByRole('dialog', { name: '选择支付代币' });
  await dialog.getByLabel('搜索名称或合约地址').fill('BNB');
  await dialog.locator('.token-list .token-row').filter({ hasText: /^BNB/ }).first().click();
  await expect(page.locator('.token-button').first()).toContainText('BNB');
  await page.getByRole('button', { name: '切换代币' }).click();
  await expect(page.locator('.token-button').first()).toContainText('FOUR');
  await expect(page.locator('.token-button').nth(1)).toContainText('BNB');
  await expect(page.locator('[data-swap-mode="fourmeme"]')).toBeVisible();

  await page.getByLabel('支付').fill('1');
  await expect(page.getByLabel('接收')).not.toHaveValue('');
  await connectMockWallet(page);
  await expect(page.locator('.swap-cta')).toBeEnabled();
  await page.locator('.swap-cta').click();
  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();

  const transactions = await getMockWalletTransactions(page);
  expect(transactions).toHaveLength(1);
  const swap = transactions[0];
  expect(String(swap?.to).toLowerCase()).toBe(FOURMEME_HELPER);
  expect(swap?.value).toBeUndefined();
  const decoded = decodeFunctionData({
    abi: fourMemeHelperTradeAbi,
    data: String(swap?.data) as `0x${string}`,
  });
  expect(decoded.functionName).toBe('sellForEth');
  expect((decoded.args?.[1] as string).toLowerCase()).toBe(FOURMEME_TOKEN.toLowerCase());
});
