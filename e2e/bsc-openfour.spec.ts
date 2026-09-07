import { expect, test } from '@playwright/test';
import { decodeFunctionData } from 'viem';
import { UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI } from '../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { BSC_UNIFIED_V7_PROFILE } from '../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { mockBscRpc } from './mocks/bsc-rpc';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { connectMockWallet, getMockWalletTransactions, installMockWallet } from './mocks/wallet';

const token = '0x3333333333333333333333333333333333333333';
const native = '0x0000000000000000000000000000000000000000';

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
    await expect(page.locator('.swap-cta')).toBeEnabled();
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
