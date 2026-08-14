import { expect, test, type Page } from '@playwright/test';
import { decodeFunctionData } from 'viem';
import { cheeseTradeAbi } from '../src/ecosystems/evm/domains/quotes/internal/cheese-trade-abi';
import { mockBscRpc } from './mocks/bsc-rpc';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { connectMockWallet, getMockWalletTransactions, installMockWallet } from './mocks/wallet';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const CHEESE_TOKEN = '0xC1ECb71022d432f2DAdF40851784769491df6666';
// User-provided BSC sample, verified against the Cheese PoolManager and BSC mainnet RPC on 2026-08-14.
const CHEESE_ZERO_TAX_TOKEN = '0x6977804F1B60068Fd2F575BfD647a90739c36666';
const CHEESE_POOL_MANAGER = '0xD9CcE715619fA9082d21375B6B37A3a0d99138F4';

async function setupCheesePage(
  page: Page,
  viewport: { width: number; height: number },
  cheese: {
    token: `0x${string}`;
    tokenType: number;
    buyTaxBps?: bigint;
    sellTaxBps?: bigint;
  } = {
    token: CHEESE_TOKEN,
    tokenType: 3,
    buyTaxBps: 100n,
    sellTaxBps: 100n,
  },
) {
  await page.setViewportSize(viewport);
  await installMockWallet(page, { mockRpc: false });
  await mockBscRpc(page, {
    cheese: {
      token: cheese.token,
      quoteToken: ZERO_ADDRESS,
      tokenType: cheese.tokenType,
      buyTaxBps: cheese.buyTaxBps,
      sellTaxBps: cheese.sellTaxBps,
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
          symbol: 'CHEESE',
          name: 'Cheese Token',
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
  }, [cheese.token, ZERO_ADDRESS]);
  await page.goto('/');
  await expect(page.locator('[data-swap-mode="cheese"]')).toBeVisible();
  await page.getByLabel('支付').fill('0.001');
  await expect(page.getByLabel('接收')).toHaveValue('100');
}

test('BSC Cheese internal buy reuses shared details and submits official native calldata', async ({ page }) => {
  await setupCheesePage(page, { width: 1280, height: 900 });

  await expect(page.getByRole('strong').filter({ hasText: /^50%$/ })).toBeVisible();
  await expect(page.getByText('剩余可售')).toBeVisible();
  await expect(page.getByText('已募集数量')).toBeVisible();
  await expect(page.getByText('最小接收数量')).toBeVisible();
  await expect(page.getByLabel('接收')).toHaveAttribute('readonly', '');

  await connectMockWallet(page);
  await expect(page.locator('.swap-cta')).toHaveText('交易');
  await page.locator('.swap-cta').click();
  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();

  const transactions = await getMockWalletTransactions(page);
  const swap = transactions[transactions.length - 1];
  expect(String(swap?.to).toLowerCase()).toBe(CHEESE_POOL_MANAGER.toLowerCase());
  expect(swap?.value).toBe('0x38d7ea4c68000');
  const decoded = decodeFunctionData({
    abi: cheeseTradeAbi,
    data: String(swap?.data) as `0x${string}`,
  });
  expect(decoded.functionName).toBe('buyBondingCurveAndGraduate');
  expect(decoded.args?.slice(1)).toEqual([1_000_000_000_000_000n, 98_000_000_000_000_000_000n]);
});

test('BSC Cheese internal details remain usable on a mobile viewport', async ({ page }) => {
  await setupCheesePage(page, { width: 390, height: 844 });

  await expect(page.getByRole('strong').filter({ hasText: /^50%$/ })).toBeVisible();
  await expect(page.locator('[data-swap-mode="cheese"]')).toBeVisible();
  await expect(page.getByLabel('接收')).toHaveAttribute('readonly', '');
});

test('BSC Cheese non-tax templates keep automatic slippage active without a tax row', async ({ page }) => {
  await setupCheesePage(
    page,
    { width: 1280, height: 900 },
    { token: CHEESE_ZERO_TAX_TOKEN, tokenType: 0 },
  );

  await expect(page.getByText('1%（自动）')).toBeVisible();
  await expect(page.locator('.tax-pill')).toHaveCount(0);
});
