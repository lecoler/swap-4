import { expect, test } from '@playwright/test';
import { decodeFunctionData } from 'viem';
import { EXECUTOR_ABI } from '../src/ecosystems/evm/domains/swap-aggregator/abi/SwapExecutor';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { BSC_DEPLOYMENT, mockAggregator } from './mocks/aggregator';
import { connectMockWallet, getMockWalletTransactions, installMockWallet } from './mocks/wallet';

test('user can quote a desired receive amount', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await page.getByLabel('接收').fill('100');

  // Display follows the existing significant-digit limit; calldata below retains full precision.
  await expect(page.getByLabel('支付')).toHaveValue('102.0202020202');
  await expect(page.getByText('最大支付数量')).toBeVisible();

  await connectMockWallet(page);
  await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();
  await expect(page.locator('.swap-cta')).toHaveText('交易');
  await page.locator('.swap-cta').click();
  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();
  const transactions = await getMockWalletTransactions(page);
  expect(transactions).toHaveLength(1);
  expect(String(transactions[0].to).toLowerCase()).toBe(BSC_DEPLOYMENT.contracts.SwapExecutor.toLowerCase());
  const decoded = decodeFunctionData({ abi: EXECUTOR_ABI, data: transactions[0].data as `0x${string}` });
  expect(decoded.functionName).toBe('swapExactOutput');
  if (decoded.functionName !== 'swapExactOutput') throw Error('Expected exact output');
  expect(decoded.args[0].amount).toBe(100n * 10n ** 18n);
  expect(decoded.args[0].limit).toBe(102020202020202020204n);
});
