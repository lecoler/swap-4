import { expect, test, type Page } from '@playwright/test';
import { decodeFunctionData, type Abi } from 'viem';
import { UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI as unifiedExecutorAbiJson } from '../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { BSC_UNIFIED_V7_PROFILE } from '../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { mockBscRpc } from './mocks/bsc-rpc';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { connectMockWallet, getMockWalletTransactions, installMockWallet } from './mocks/wallet';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const USDT_ADDRESS = '0x55d398326f99059ff775485246999027b3197955';
const CHEESE_TOKEN = '0xC1ECb71022d432f2DAdF40851784769491df6666';
// User-provided BSC sample, verified against the Cheese PoolManager and BSC mainnet RPC on 2026-08-14.
const CHEESE_ZERO_TAX_TOKEN = '0x6977804F1B60068Fd2F575BfD647a90739c36666';

interface DecodedUnifiedExactInput {
  functionName: string;
  args: readonly [
    { tokenIn: string; tokenOut: string; amountIn: bigint },
    { mainRoute: { legs: Array<{ protocolType: number; tokenIn: string; tokenOut: string }> } },
    string,
    bigint,
    bigint,
  ];
}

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
  await expect(page.locator('[data-swap-mode="cheese"]')).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('支付').fill('0.001');
  await expect(page.getByLabel('接收')).toHaveValue('100.8', { timeout: 15_000 });
}

test('BSC Cheese internal buy reuses shared details and submits aggregator fixed-route calldata', async ({ page }) => {
  await setupCheesePage(page, { width: 1280, height: 900 });

  await page.locator('.token-button').first().click();
  const pairDialog = page.getByRole('dialog', { name: '选择支付代币' });
  await expect(pairDialog.getByRole('tab', { name: '币对' })).toHaveAttribute('aria-selected', 'true');
  await expect(pairDialog.getByRole('tab')).toHaveText(['常用代币', '热门代币', '全部代币', '自定义', '币对']);
  await expect(pairDialog.getByRole('button', { name: 'BNB BNB', exact: true })).toBeVisible();
  await expect(pairDialog.locator('.token-list .token-symbol-line strong')).toHaveText(['BNB', 'CHEESE']);
  await page.keyboard.press('Escape');

  await expect(page.getByRole('strong').filter({ hasText: /^50%$/ })).toBeVisible();
  await expect(page.getByText('剩余可售')).toBeVisible();
  await expect(page.getByText('已募集数量')).toBeVisible();
  await expect(page.getByText('最小接收数量')).toBeVisible();
  await expect(page.getByLabel('接收')).toHaveAttribute('readonly', '');
  await expect(page.getByRole('region', { name: '兑换路径' })).toContainText('WBNB');
  await expect(page.getByRole('region', { name: '兑换路径' })).toContainText('CHEESE');
  await expect(page.locator('.route-hop-badge')).toHaveAttribute('title', 'Cheese');

  await connectMockWallet(page);
  await expect(page.locator('.swap-cta')).toHaveText('交易');
  await page.locator('.swap-cta').click();
  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();

  const transactions = await getMockWalletTransactions(page);
  const swap = transactions[transactions.length - 1];
  expect(String(swap?.to).toLowerCase()).toBe(
    BSC_UNIFIED_V7_PROFILE.executor.toLowerCase(),
  );
  expect(swap?.value).toBe('0x38d7ea4c68000');
  const decoded = decodeFunctionData({
    abi: unifiedExecutorAbiJson as Abi,
    data: String(swap?.data) as `0x${string}`,
  }) as unknown as DecodedUnifiedExactInput;
  expect(decoded.functionName).toBe('swapExactInputV7');
  expect(decoded.args?.[0]).toMatchObject({
    tokenIn: ZERO_ADDRESS,
    tokenOut: CHEESE_TOKEN,
    amountIn: 1_000_000_000_000_000n,
  });
  const legs = decoded.args?.[1].mainRoute.legs ?? [];
  expect(legs[legs.length - 1]).toMatchObject({
    protocolType: 7,
    tokenOut: CHEESE_TOKEN,
  });
  expect(decoded.args?.[3]).toBeGreaterThan(0n);
});

test('BSC Cheese keeps USDT, reads Executor allowance and submits one ERC-20 aggregator swap', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await installMockWallet(page, { mockRpc: false });
  await mockBscRpc(page, {
    cheese: {
      token: CHEESE_TOKEN,
      quoteToken: ZERO_ADDRESS,
      tokenType: 3,
      buyTaxBps: 100n,
      sellTaxBps: 100n,
    },
    allowance: 2n ** 256n - 1n,
    expectedAllowanceSpender: BSC_UNIFIED_V7_PROFILE.executor,
  });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);
  await page.addInitScript(([token, native]) => {
    window.localStorage.setItem('w.customTokens.v1', JSON.stringify({
      56: [{
        chainId: 56,
        address: token.toLowerCase(),
        symbol: 'CHEESE',
        name: 'Cheese Token',
        decimals: 18,
        imported: true,
        importedAt: 1_770_000_000_000,
      }],
    }));
    window.localStorage.setItem(
      'w.swapTokens.v1:56',
      JSON.stringify({ tokenIn: native, tokenOut: token.toLowerCase() }),
    );
  }, [CHEESE_TOKEN, ZERO_ADDRESS]);
  await page.goto('/');
  await expect(page.locator('[data-swap-mode="cheese"]')).toBeVisible({ timeout: 15_000 });

  await page.locator('.token-button').first().click();
  const dialog = page.getByRole('dialog', { name: '选择支付代币' });
  await dialog.getByRole('tab', { name: '全部代币' }).click();
  await dialog.getByLabel('搜索名称或合约地址').fill('USDT');
  await dialog.locator('.token-row').filter({ hasText: 'USDT' }).click();
  await expect(page.locator('.token-button').first()).toContainText('USDT');
  await expect(page.locator('[data-swap-mode="cheese"]')).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('支付').fill('1');
  await expect(page.getByLabel('接收')).not.toHaveValue('');
  const buyRouteBadges = page.locator('.route-hop-badge');
  await expect(buyRouteBadges).toHaveCount(2);
  await expect(buyRouteBadges.nth(0)).toHaveAttribute('title', 'Pancake Infinity CL');
  await expect(buyRouteBadges.nth(1)).toHaveAttribute('title', 'Cheese');

  await connectMockWallet(page);
  await expect(page.locator('.swap-cta')).toHaveText('交易');
  await page.locator('.swap-cta').click();
  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();

  const transactions = await getMockWalletTransactions(page);
  expect(transactions).toHaveLength(1);
  const swap = transactions[0];
  expect(String(swap?.to).toLowerCase()).toBe(
    BSC_UNIFIED_V7_PROFILE.executor.toLowerCase(),
  );
  expect(swap?.value).toBeUndefined();
  const decoded = decodeFunctionData({
    abi: unifiedExecutorAbiJson as Abi,
    data: String(swap?.data) as `0x${string}`,
  }) as unknown as DecodedUnifiedExactInput;
  expect(decoded.functionName).toBe('swapExactInputV7');
  expect(decoded.args?.[0]).toMatchObject({
    tokenOut: CHEESE_TOKEN,
    amountIn: 1_000_000_000_000_000_000n,
  });
  expect(decoded.args?.[0].tokenIn.toLowerCase()).toBe(USDT_ADDRESS);
  expect(decoded.args?.[1].mainRoute.legs.length).toBeGreaterThan(1);
  expect(decoded.args?.[1].mainRoute.legs[decoded.args[1].mainRoute.legs.length - 1]).toMatchObject({
    protocolType: 7,
    tokenOut: CHEESE_TOKEN,
  });
});

test('BSC Cheese sells the internal token to USDT through an internal-first aggregate route', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await installMockWallet(page, { mockRpc: false });
  await mockBscRpc(page, {
    cheese: {
      token: CHEESE_TOKEN,
      quoteToken: ZERO_ADDRESS,
      tokenType: 3,
      buyTaxBps: 100n,
      sellTaxBps: 100n,
    },
    allowance: 2n ** 256n - 1n,
    expectedAllowanceSpender: BSC_UNIFIED_V7_PROFILE.executor,
  });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);
  await page.addInitScript(([token, native]) => {
    window.localStorage.setItem('w.customTokens.v1', JSON.stringify({
      56: [{
        chainId: 56,
        address: token.toLowerCase(),
        symbol: 'CHEESE',
        name: 'Cheese Token',
        decimals: 18,
        imported: true,
        importedAt: 1_770_000_000_000,
      }],
    }));
    window.localStorage.setItem(
      'w.swapTokens.v1:56',
      JSON.stringify({ tokenIn: token.toLowerCase(), tokenOut: native }),
    );
  }, [CHEESE_TOKEN, ZERO_ADDRESS]);
  await page.goto('/');
  await expect(page.locator('[data-swap-mode="cheese"]')).toBeVisible({ timeout: 15_000 });

  await page.locator('.token-button').nth(1).click();
  const dialog = page.getByRole('dialog', { name: '选择接收代币' });
  await expect(dialog.getByRole('tab', { name: '币对' })).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('tab', { name: '全部代币' }).click();
  await dialog.getByLabel('搜索名称或合约地址').fill('USDT');
  await dialog.locator('.token-row').filter({ hasText: 'USDT' }).click();
  await expect(page.locator('.token-button').nth(1)).toContainText('USDT');
  await expect(page.getByLabel('接收')).toHaveAttribute('readonly', '');
  await page.getByLabel('支付').fill('1');
  await expect(page.getByLabel('接收')).not.toHaveValue('');
  const sellRouteBadges = page.locator('.route-hop-badge');
  await expect(sellRouteBadges).toHaveCount(2);
  await expect(sellRouteBadges.nth(0)).toHaveAttribute('title', 'Cheese');
  await expect(sellRouteBadges.nth(1)).toHaveAttribute('title', 'Pancake Infinity CL');

  await connectMockWallet(page);
  await expect(page.locator('[data-quote-source="unified-v7"][data-quote-current="true"]'))
    .toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.swap-cta')).toBeEnabled({ timeout: 15_000 });
  await page.locator('.swap-cta').click();
  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交'))
    .toBeVisible({ timeout: 15_000 });

  const transactions = await getMockWalletTransactions(page);
  expect(transactions).toHaveLength(1);
  const swap = transactions[0];
  expect(String(swap?.to).toLowerCase()).toBe(
    BSC_UNIFIED_V7_PROFILE.executor.toLowerCase(),
  );
  expect(swap?.value).toBeUndefined();
  const decoded = decodeFunctionData({
    abi: unifiedExecutorAbiJson as Abi,
    data: String(swap?.data) as `0x${string}`,
  }) as unknown as DecodedUnifiedExactInput;
  expect(decoded.args?.[0]).toMatchObject({
    tokenIn: CHEESE_TOKEN,
    amountIn: 1_000_000_000_000_000_000n,
  });
  expect(decoded.args?.[0].tokenOut.toLowerCase()).toBe(USDT_ADDRESS);
  expect(decoded.args?.[1].mainRoute.legs[0]).toMatchObject({
    protocolType: 7,
    tokenIn: CHEESE_TOKEN,
  });
  expect(
    decoded.args?.[1].mainRoute.legs[decoded.args[1].mainRoute.legs.length - 1].tokenOut.toLowerCase(),
  ).toBe(USDT_ADDRESS);
});

test('BSC Cheese internal details remain usable on a mobile viewport', async ({ page }) => {
  await setupCheesePage(page, { width: 390, height: 844 });

  await expect(page.getByRole('strong').filter({ hasText: /^50%$/ })).toBeVisible();
  await expect(page.locator('[data-swap-mode="cheese"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel('接收')).toHaveAttribute('readonly', '');
});

test('BSC Cheese non-tax templates show confirmed zero tax inside the shared panel', async ({ page }) => {
  await setupCheesePage(
    page,
    { width: 1280, height: 900 },
    { token: CHEESE_ZERO_TAX_TOKEN, tokenType: 0 },
  );

  await expect(page.getByText('1%（自动）')).toBeVisible();
  await expect(page.locator('.trade-tax-total-row')).toContainText('0%');
  await page.getByRole('button', { name: '展开税率明细' }).click();
  await expect(page.locator('.trade-token-tax-row')).toContainText('买0%卖0%');
  await expect(page.locator('.trade-path-tax-help')).toHaveCount(0);
});
