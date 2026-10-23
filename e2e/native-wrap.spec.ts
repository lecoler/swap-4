import { expect, test, type Page } from '@playwright/test';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { mockAggregator } from './mocks/aggregator';
import { connectMockWallet, getMockWalletTransactions, installMockWallet } from './mocks/wallet';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const WBNB = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';

async function presetPair(page: Page, tokenIn: string, tokenOut: string) {
  await page.addInitScript(
    ([input, output]) => {
      window.localStorage.setItem(
        'w.swapTokens.v1:56',
        JSON.stringify({ tokenIn: input.toLowerCase(), tokenOut: output.toLowerCase() }),
      );
    },
    [tokenIn, tokenOut],
  );
}

async function setupNativeWrapPage(page: Page, tokenIn: string, tokenOut: string) {
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page);
  await presetPair(page, tokenIn, tokenOut);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);
  await page.goto('/');
}

test('user can wrap BNB into WBNB without an aggregator quote', async ({ page }) => {
  await page.setViewportSize({ width: 438, height: 601 });
  await setupNativeWrapPage(page, ZERO_ADDRESS, WBNB);

  await expect(page.locator('.token-button').first()).toContainText('BNB');
  await expect(page.locator('.token-button').nth(1)).toContainText('WBNB');
  await page.getByLabel('支付').fill('1');
  await expect(page.getByLabel('接收')).toHaveValue('1');
  await expect(page.locator('.route-hop-badge')).toHaveCount(0);
  await expect(page.getByText('DEX 类型')).toHaveCount(0);
  await expect(page.getByText('滑点')).toHaveCount(0);
  await expect(page.locator('.detail-route-row .route-path')).toHaveCSS('white-space', 'nowrap');
  const routeLayout = await page.locator('.detail-route-row .route-path').evaluate((route) => {
    const tokenTops = Array.from(route.querySelectorAll('.route-token-node'))
      .map((token) => token.getBoundingClientRect().top);
    return {
      tokenTopSpread: Math.max(...tokenTops) - Math.min(...tokenTops),
    };
  });
  expect(routeLayout.tokenTopSpread).toBeLessThanOrEqual(1);
  await connectMockWallet(page);
  await expect(page.locator('.swap-cta')).toHaveText('兑换');
  await page.locator('.swap-cta').click();

  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();
  const [tx] = await getMockWalletTransactions(page);
  expect(String(tx.to).toLowerCase()).toBe(WBNB);
  expect(tx.data).toBe('0xd0e30db0');
  expect(tx.value).toBe('0xde0b6b3a7640000');
});

test('user can unwrap WBNB into BNB without an aggregator quote', async ({ page }) => {
  await setupNativeWrapPage(page, WBNB, ZERO_ADDRESS);

  await expect(page.locator('.token-button').first()).toContainText('WBNB');
  await expect(page.locator('.token-button').nth(1)).toContainText('BNB');
  await page.getByLabel('支付').fill('2');
  await expect(page.getByLabel('接收')).toHaveValue('2');
  await expect(page.getByText('滑点')).toHaveCount(0);
  await connectMockWallet(page);
  await expect(page.locator('.swap-cta')).toHaveText('兑换');
  await page.locator('.swap-cta').click();

  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();
  const [tx] = await getMockWalletTransactions(page);
  expect(String(tx.to).toLowerCase()).toBe(WBNB);
  expect(tx.data).toBe(`0x2e1a7d4d${(2_000_000_000_000_000_000n).toString(16).padStart(64, '0')}`);
  expect(tx.value).toBeUndefined();
});
