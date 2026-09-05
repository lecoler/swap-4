import { expect, test, type Page } from '@playwright/test';
import { decodeFunctionData, type Abi } from 'viem';
import { UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI as unifiedExecutorAbiJson } from '../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { BSC_UNIFIED_V7_PROFILE } from '../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { mockBscRpc } from './mocks/bsc-rpc';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { connectMockWallet, getMockWalletTransactions, installMockWallet } from './mocks/wallet';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const FLAP_TOKEN = '0xf2e5af875a262b50ed7724f3da903689239f7777';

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
  await expect(page.locator('.token-button').first()).toContainText('BNB');
}

test('BSC Flap keeps a common token and submits one native aggregator fixed-route swap', async ({ page }) => {
  await setupFlapPage(page);

  await page.locator('.token-button').first().click();
  const dialog = page.getByRole('dialog', { name: '选择支付代币' });
  await dialog.getByRole('tab', { name: '全部代币' }).click();
  await dialog.getByLabel('搜索名称或合约地址').fill('USDC');
  await dialog.locator('.token-row').filter({ hasText: 'USDC' }).click();
  await expect(page.locator('.token-button').first()).toContainText('USDC');
  await page.locator('.token-button').first().click();
  const nativeDialog = page.getByRole('dialog', { name: '选择支付代币' });
  await nativeDialog.getByRole('tab', { name: '全部代币' }).click();
  await nativeDialog.getByLabel('搜索名称或合约地址').fill('BNB');
  await nativeDialog.locator('.token-list .token-row').filter({ hasText: /^BNB/ }).first().click();
  await expect(page.locator('.token-button').first()).toContainText('BNB');
  await expect(page.locator('[data-swap-mode="flap"]')).toBeVisible();

  await page.getByLabel('支付').fill('0.001');
  await expect(page.getByLabel('接收')).toHaveValue('100.8');
  await expect(page.getByLabel('支付')).toHaveValue('0.001');
  await expect(page.getByLabel('接收')).toHaveAttribute('readonly', '');
  const routeBadges = page.locator('.route-hop-badge');
  await expect(routeBadges).toHaveCount(2);
  await expect(routeBadges.nth(0)).toHaveAttribute('title', 'Pancake Infinity CL');
  await expect(routeBadges.nth(1)).toHaveAttribute('title', 'Flap');

  await connectMockWallet(page);
  await expect(page.locator('.swap-cta')).toBeEnabled();
  await page.locator('.swap-cta').click();
  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交'))
    .toBeVisible({ timeout: 15_000 });

  const transactions = await getMockWalletTransactions(page);
  expect(transactions).toHaveLength(1);
  const swap = transactions[0];
  expect(String(swap?.to).toLowerCase()).toBe(
    BSC_UNIFIED_V7_PROFILE.executor.toLowerCase(),
  );
  expect(swap?.value).toBe('0x38d7ea4c68000');
  const decoded = decodeFunctionData({
    abi: unifiedExecutorAbiJson as Abi,
    data: String(swap?.data) as `0x${string}`,
  }) as unknown as DecodedUnifiedExactInput;
  expect(decoded.functionName).toBe('swapExactInputV7');
  expect(decoded.args?.[0]).toMatchObject({ tokenIn: ZERO_ADDRESS });
  expect(decoded.args?.[0].tokenOut.toLowerCase()).toBe(FLAP_TOKEN);
  const legs = decoded.args?.[1].mainRoute.legs ?? [];
  expect(legs[legs.length - 1]?.protocolType).toBe(7);
  expect(legs[legs.length - 1]?.tokenOut.toLowerCase()).toBe(FLAP_TOKEN);
});

test('BSC Flap sells the internal token to BNB through one aggregate fixed-route swap', async ({ page }) => {
  await setupFlapPage(page);

  await page.locator('.token-button').first().click();
  const dialog = page.getByRole('dialog', { name: '选择支付代币' });
  await dialog.getByRole('tab', { name: '全部代币' }).click();
  await dialog.getByLabel('搜索名称或合约地址').fill('BNB');
  await dialog.locator('.token-list .token-row').filter({ hasText: /^BNB/ }).first().click();
  await expect(page.locator('.token-button').first()).toContainText('BNB');
  await page.getByRole('button', { name: '切换代币' }).click();
  await expect(page.locator('.token-button').first()).toContainText('FLAP');
  await expect(page.locator('.token-button').nth(1)).toContainText('BNB');
  await expect(page.locator('[data-swap-mode="flap"]')).toBeVisible();

  await page.getByLabel('支付').fill('1');
  await expect(page.getByLabel('接收')).not.toHaveValue('', { timeout: 10_000 });
  await connectMockWallet(page);
  await expect(page.locator('[data-quote-source="unified-v7"][data-quote-current="true"]'))
    .toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.swap-cta')).toBeEnabled();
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
  expect(decoded.functionName).toBe('swapExactInputV7');
  expect(decoded.args?.[0].tokenIn.toLowerCase()).toBe(FLAP_TOKEN);
  expect(decoded.args?.[0].tokenOut.toLowerCase()).toBe(ZERO_ADDRESS);
  expect(decoded.args?.[1].mainRoute.legs[0]?.protocolType).toBe(7);
  expect(decoded.args?.[1].mainRoute.legs[0]?.tokenIn.toLowerCase()).toBe(FLAP_TOKEN);
});
