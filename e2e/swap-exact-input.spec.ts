import { expect, test } from '@playwright/test';
import { decodeFunctionData } from 'viem';
import { SWAP_EXECUTOR_ABI } from '../src/ecosystems/evm/domains/routefi/onchain/abi';
import { FeeMode } from '../src/ecosystems/evm/domains/routefi/onchain/fee-mode';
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

  await expect(page.getByLabel('接收')).toHaveValue('99.792');
  await expect(page.locator('.route-hop-badge[title="Pancake Infinity CL"]')).toBeVisible();
  await expect(page.getByText('最小接收数量')).toBeVisible();
  await page.getByRole('button', { name: '详情' }).click();
  await expect(page.getByText('高级路线详情')).toBeVisible();
  await expect(page.getByText('Pancake Infinity CL')).toBeVisible();
  await expect(page.getByText('Pool ID')).toBeVisible();
  await expect(page.getByText('Hooks')).toBeVisible();
  await page.getByRole('dialog', { name: '高级路线详情' }).getByRole('button', { name: '关闭' }).click();
  await expect(page.getByText('Preview quote is not signed')).toHaveCount(0);
  await expect(page.getByText('Preview quote is bucketed')).toHaveCount(0);
  await expect(page.getByText('Fast route mode returned early')).toHaveCount(0);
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
    gasPrice: '0x3b9aca00',
  });
});

test('fast exact-input leaves all gas fields to the wallet', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockRouteFi(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await connectMockWallet(page);
  await page.getByRole('button', { name: '设置' }).click();
  await page.getByRole('switch', { name: '极速模式' }).click();
  await page.getByRole('button', { name: '关闭设置' }).click();
  await page.getByLabel('支付').fill('100');

  await expect(page.getByLabel('接收')).toHaveValue('99.792');
  await page.locator('.swap-cta').click();
  await expect.poll(async () => (await getMockWalletTransactions(page)).length).toBe(1);

  const submitted = (await getMockWalletTransactions(page))[0];
  const decoded = decodeFunctionData({ abi: SWAP_EXECUTOR_ABI, data: submitted.data as `0x${string}` });
  expect(decoded.functionName).toBe('swapBestExactInput');
  expect(decoded.args?.[0]).toMatchObject({ feeMode: FeeMode.FROM_OUTPUT });
  expect(submitted).not.toHaveProperty('gas');
  expect(submitted).not.toHaveProperty('gasLimit');
  expect(submitted).not.toHaveProperty('gasPrice');
  expect(submitted).not.toHaveProperty('maxFeePerGas');
  expect(submitted).not.toHaveProperty('maxPriorityFeePerGas');
});
