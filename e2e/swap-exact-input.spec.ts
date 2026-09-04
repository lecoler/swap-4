import { expect, test } from '@playwright/test';
import { decodeFunctionData, type Abi } from 'viem';
import { UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI as unifiedExecutorAbiJson } from '../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { mockRouteFi } from './mocks/routefi';
import { connectMockWallet, getMockWalletTransactions, installMockWallet } from './mocks/wallet';

test('user can quote and submit an exact-input swap', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockRouteFi(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await page.getByLabel('支付').fill('100');

  await expect(page.getByLabel('接收')).toHaveValue('99');
  await expect(page.locator('.route-hop-badge[title="Pancake Infinity CL"]')).toBeVisible();
  await expect(page.getByText('最小接收数量')).toBeVisible();
  await expect(page.getByText('总税率', { exact: true })).toBeVisible();
  const taxBreakdownToggle = page.getByRole('button', { name: '展开税率明细' });
  await expect(taxBreakdownToggle).toHaveAttribute('aria-expanded', 'false');
  await taxBreakdownToggle.click();
  await expect(page.getByRole('button', { name: '收起税率明细' })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.unified-tax-breakdown')).toContainText('BNB → USDT');
  await expect(page.locator('.unified-tax-breakdown')).toContainText('代币交易附加税');
  await page.getByRole('button', { name: '详情' }).click();
  await expect(page.getByText('高级路线详情')).toBeVisible();
  await expect(page.getByText('Pancake Infinity CL')).toBeVisible();
  await expect(page.getByText('Pool ID')).toBeVisible();
  await expect(page.getByText('Hooks')).toBeVisible();
  await page.getByRole('dialog', { name: '高级路线详情' }).getByRole('button', { name: '关闭' }).click();
  await expect(page.getByText('Preview quote is not signed')).toHaveCount(0);
  await expect(page.getByText('Preview quote is bucketed')).toHaveCount(0);
  await expect(page.getByText('Desired-output preview uses exact-input execution')).toHaveCount(0);
  await expect(page.getByText('antiAbuseRiskLevel=LOW')).toHaveCount(0);
  await expect(page.getByText('报价来源')).toHaveCount(0);
  await expect(page.getByText('缓存状态')).toHaveCount(0);

  await connectMockWallet(page);
  await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();
  await expect(page.locator('.swap-cta')).toHaveText('交易');
  await page.locator('.swap-cta').click();
  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();
  await expect(page.getByRole('link', { name: '在区块浏览器查看交易' }).first()).toHaveAttribute(
    'href',
    'https://bscscan.com/tx/0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  );
  await expect.poll(async () => (await getMockWalletTransactions(page)).length).toBe(1);
  expect((await getMockWalletTransactions(page))[0]).toMatchObject({
    gas: '0x3a980',
    gasPrice: '0x3d648d80',
  });
});

test('a resolved zero input balance disables the swap and never submits a transaction', async ({ page }) => {
  await installMockWallet(page);
  await mockRouteFi(page, { nativeBalance: 0n });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await connectMockWallet(page);
  await page.getByLabel('支付').fill('1');

  await expect(page.getByLabel('接收')).toHaveValue('0.99');
  await expect(page.locator('.swap-cta')).toHaveText('余额不足');
  await expect(page.locator('.swap-cta')).toBeDisabled();
  await expect.poll(async () => (await getMockWalletTransactions(page)).length).toBe(0);
});

test('a full-precision quick amount can be shortened to the manual input limit', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockRouteFi(page, { nativeBalance: 1_234_567_891_234_567_890n });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await connectMockWallet(page);
  await expect(page.locator('.amount-box').first().locator('.amount-balance-value')).not.toHaveText('--');
  await page.getByRole('button', { name: '25%' }).click();

  const amountInput = page.getByLabel('支付');
  await expect(amountInput).toHaveValue('0.308641972808641972');
  const invalidDrafts = [
    '0.30864197280864197',
    '0.3086419728086419',
    '0.308641972808641',
    '0.30864197280864',
    '0.3086419728086',
    '0.308641972808',
    '0.30864197280',
    '0.3086419728',
  ];
  await amountInput.press('End');
  await page.keyboard.press('Backspace');
  await expect(amountInput).toHaveValue(invalidDrafts[0]);
  await expect(page.getByText('小数部分最多支持 9 个有效数字')).toBeVisible();
  for (const draft of invalidDrafts.slice(1)) {
    await page.keyboard.press('Backspace');
    await expect(amountInput).toHaveValue(draft);
  }
  await expect(page.locator('.swap-cta')).toHaveText('请输入有效金额');
  await expect(page.locator('.swap-cta')).toBeDisabled();

  await page.keyboard.press('Backspace');
  await expect(amountInput).toHaveValue('0.308641972');
  await expect(page.getByText('小数部分最多支持 9 个有效数字')).toHaveCount(0);
});

test('fixed-route exact-input estimates gas with a 120% buffer', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockRouteFi(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await connectMockWallet(page);
  await page.getByLabel('支付').fill('100');

  await expect(page.getByLabel('接收')).toHaveValue('99');
  await page.locator('.swap-cta').click();
  await expect.poll(async () => (await getMockWalletTransactions(page)).length).toBe(1);

  const submitted = (await getMockWalletTransactions(page))[0];
  const decoded = decodeFunctionData({
    abi: unifiedExecutorAbiJson as Abi,
    data: submitted.data as `0x${string}`,
  });
  expect(decoded.functionName).toBe('swapExactInputV7');
  expect(decoded.args?.[0]).toMatchObject({ amountIn: 100n * 10n ** 18n });
  expect(decoded.args?.[1]).toMatchObject({ mainRoute: { legs: expect.any(Array) } });
  expect(submitted).toMatchObject({
    gas: '0x3a980',
    gasPrice: '0x3d648d80',
  });
  expect(submitted).not.toHaveProperty('maxFeePerGas');
  expect(submitted).not.toHaveProperty('maxPriorityFeePerGas');
});

test('wallet rejection exits loading and keeps the quoted trade retryable', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false, rejectSendTransaction: true });
  await mockRouteFi(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await connectMockWallet(page);
  await page.getByLabel('支付').fill('100');

  await expect(page.getByLabel('接收')).toHaveValue('99');
  await expect(page.locator('.swap-cta')).toHaveText('交易');
  await page.locator('.swap-cta').click();

  await expect(page.getByRole('alert')).toHaveText('用户已取消');
  await expect(page.locator('.swap-cta')).toHaveText('交易');
  await expect(page.locator('.swap-cta')).toBeEnabled();
  await expect(page.getByLabel('支付')).toHaveValue('100');
  await expect(page.getByLabel('接收')).toHaveValue('99');
  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toHaveCount(0);
  await expect.poll(async () => (await getMockWalletTransactions(page)).length).toBe(0);
});
