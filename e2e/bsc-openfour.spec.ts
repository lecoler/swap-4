import { expect, test } from '@playwright/test';
import { decodeFunctionData, toFunctionSelector } from 'viem';
import { UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI } from '../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { BSC_UNIFIED_V7_PROFILE } from '../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { mockBscRpc } from './mocks/bsc-rpc';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { connectMockWallet, getMockWalletTransactions, installMockWallet } from './mocks/wallet';

const token = '0x3333333333333333333333333333333333333333';
const native = '0x0000000000000000000000000000000000000000';

for (const submitBeforeMeasurement of [true, false]) {
  test(`internal details and dynamic tax run independently (submit early: ${submitBeforeMeasurement})`, async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  let releaseDetails!: () => void;
  let releaseSimulation!: () => void;
  const detailsGate = new Promise<void>((resolve) => { releaseDetails = resolve; });
  const simulationGate = new Promise<void>((resolve) => { releaseSimulation = resolve; });
  let detailsStarted = false;
  let simulationStarted = false;
  const estimateSelectors = [
    'estimateBuyByBudget(address,address,uint256,uint256,bytes)',
    'estimateSell(address,address,uint256,uint256,bytes)',
  ].map(toFunctionSelector);
  let estimateCalls = 0;
  await mockBscRpc(page, {
    openFour: { token, raisedToken: native, allowance: 2n ** 256n - 1n },
    simulatedOutputBps: 9800n,
    beforeCall: async ({ to, data }) => {
      if (estimateSelectors.some((selector) => data.startsWith(selector))) estimateCalls++;
      if (data.includes(toFunctionSelector('buyFeeRate()').slice(2))) {
        detailsStarted = true;
        await detailsGate;
      }
      if (to.toLowerCase() === BSC_UNIFIED_V7_PROFILE.executor.toLowerCase()) {
        simulationStarted = true;
        await simulationGate;
      }
    },
  });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);
  await page.addInitScript(({ token, native }) => {
    localStorage.setItem('w.customTokens.v1', JSON.stringify({ 56: [{ chainId: 56, address: token,
      symbol: 'OPEN', name: 'OpenFour Token', decimals: 18, imported: true, importedAt: 1770000000000 }] }));
    localStorage.setItem('w.swapTokens.v1:56', JSON.stringify({ tokenIn: native, tokenOut: token }));
  }, { token, native });
  try {
    await page.goto('/');
    await expect.poll(() => detailsStarted).toBe(true);
    await expect(page.getByLabel('支付')).toHaveValue('');
    await page.getByLabel('支付').fill('0.001');
    await expect(page.getByLabel('接收')).not.toHaveValue('');
    // 详情仍被挂起时，报价数量已经显示。
    releaseDetails();
    await connectMockWallet(page);
    await expect.poll(() => simulationStarted).toBe(true);
    await expect(page.locator('.trade-tax-total-row')).toContainText('3%');
    await expect(page.locator('.quote-details')).toContainText('4%');
    await expect(page.locator('.swap-cta')).toBeEnabled();
    if (submitBeforeMeasurement) {
      await page.locator('.swap-cta').click();
      await expect.poll(async () => (await getMockWalletTransactions(page)).length).toBe(1);
      const [transaction] = await getMockWalletTransactions(page);
      const decoded = decodeFunctionData({ abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI, data: transaction.data as `0x${string}` });
      expect((decoded.args![0] as { slippageBps: number }).slippageBps).toBe(400);
    } else {
      releaseSimulation();
      await expect(page.locator('.trade-tax-total-row')).toContainText('4.94%');
      await expect(page.locator('.quote-details')).toContainText('5.94%');
      await expect(page.locator('.swap-cta')).toBeEnabled();
      expect(await getMockWalletTransactions(page)).toHaveLength(0);
    }
    expect(estimateCalls).toBe(0);
  } finally {
    releaseDetails();
    releaseSimulation();
  }
  });
}

test('an OpenFour Vault transfer failure stays blocked after connecting and never falls back to an ordinary trade', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockBscRpc(page, { openFour: { token, raisedToken: native, transferable: false } });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);
  await page.addInitScript(({ token, native }) => {
    localStorage.setItem('w.customTokens.v1', JSON.stringify({ 56: [{ chainId: 56, address: token,
      symbol: 'OPEN', name: 'OpenFour Token', decimals: 18, imported: true, importedAt: 1770000000000 }] }));
    localStorage.setItem('w.swapTokens.v1:56', JSON.stringify({ tokenIn: native, tokenOut: token }));
  }, { token, native });
  await page.goto('/');
  await expect(page.locator('[data-swap-mode="openfour"]')).toBeVisible();
  await page.getByLabel('支付').fill('0.001');
  await expect(page.getByLabel('接收')).not.toHaveValue('');
  await connectMockWallet(page);
  await expect(page.getByRole('alert').filter({ hasText: /此OPEN暂不可交易。|This OPEN is currently unavailable for trading\./ })).toBeVisible();
  await expect(page.locator('.swap-cta')).toBeDisabled();
  await expect(page.locator('[data-swap-mode="openfour"]')).toBeVisible();
  expect(await getMockWalletTransactions(page)).toHaveLength(0);
});

for (const sell of [false, true]) {
  test(`OpenFour shared internal details and Unified wallet request (sell: ${sell})`, async ({ page }) => {
    await installMockWallet(page, { mockRpc: false });
    await mockBscRpc(page, { openFour: { token, raisedToken: native, allowance: 2n ** 256n - 1n } });
    await mockGeckoTerminal(page);
    await mockGoPlus(page);
    await page.addInitScript(({ token, native, sell }) => {
      localStorage.setItem('w.customTokens.v1', JSON.stringify({ 56: [{ chainId: 56, address: token,
        symbol: 'OPEN', name: 'OpenFour Token', decimals: 18, imported: true, importedAt: 1770000000000 }] }));
      localStorage.setItem('w.swapTokens.v1:56', JSON.stringify({ tokenIn: sell ? token : native, tokenOut: sell ? native : token }));
    }, { token, native, sell });
    await page.goto('/');
    await expect(page.locator('[data-swap-mode="openfour"]')).toBeVisible();
    await page.getByLabel('支付').fill(sell ? '1' : '0.001');
    await expect(page.getByLabel('接收')).not.toHaveValue('');
    await expect(page.locator('.quote-details')).toContainText('50%');
    await expect(page.locator('.quote-details')).toContainText('剩余可售');
    await expect(page.locator('.quote-details')).toContainText('5 BNB / 10 BNB');
    await connectMockWallet(page);
    await expect(page.locator('[data-quote-source="unified-v7"][data-quote-current="true"]')).toBeVisible();
    await expect(page.locator('[data-swap-mode="openfour"]')).toBeVisible();
    await expect(page.locator('.quote-details')).toContainText('5 BNB / 10 BNB');
    await expect(page.locator('.swap-cta')).toBeEnabled();
    await expect(page.locator('.trade-tax-total-row')).toBeVisible();
    await page.getByRole('button', { name: '展开税率明细' }).click();
    await expect(page.locator('.trade-path-tax-help')).toHaveCount(0);
    await expect(page.locator('.trade-tax-breakdown')).toContainText('代币交易附加税0%');
    await expect(page.locator('.trade-token-tax-row')).toContainText('OPEN');
    await expect(page.locator('.trade-token-tax-pills')).toContainText('买3%');
    await expect(page.locator('.trade-token-tax-pills')).toContainText('卖5%');
    await expect(page.locator('.trade-token-tax-pills')).not.toContainText('转');
    await expect(page.locator('.trade-tax-total-row')).toContainText(sell ? '5%' : '3%');
    await page.locator('.swap-cta').click();
    await expect.poll(async () => (await getMockWalletTransactions(page)).length).toBe(1);
    const [transaction] = await getMockWalletTransactions(page);
    expect(String(transaction.to).toLowerCase()).toBe(BSC_UNIFIED_V7_PROFILE.executor.toLowerCase());
    const decoded = decodeFunctionData({ abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI, data: transaction.data as `0x${string}` });
    expect(decoded.functionName).toBe('swapExactInputV7');
    const request = decoded.args?.[0] as { tokenIn: string; tokenOut: string };
    expect(request.tokenIn.toLowerCase()).toBe(sell ? token : native);
    expect(request.tokenOut.toLowerCase()).toBe(sell ? native : token);
  });
}
