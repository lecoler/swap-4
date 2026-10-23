import { expect, test } from '@playwright/test';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockAggregator } from './mocks/aggregator';
import { connectMockWallet, getMockWalletTransactions, installMockWallet } from './mocks/wallet';

test('valuation panel renders current TokenPriceLens USD data', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page);
  await mockGeckoTerminal(page);

  await page.goto('/');
  await page.getByLabel('支付').fill('100');

  await expect(page.getByText('$99')).toBeVisible();
  await expect(page.getByRole('button', { name: '切换价格代币' })).toContainText('1 USDT = $1');
});

test('BNB never inherits the taxed token buy and sell rates across repeated reversals', async ({ page }) => {
  const token = '0x26bfefbad1bc1f6979ad92e544171f0b600c8888';
  const native = '0x0000000000000000000000000000000000000000';
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page);
  await mockGeckoTerminal(page);
  await page.route('**/token_security/**', (route) => route.fulfill({ json: {
    code: 1,
    result: { [token]: { buy_tax: '0.03', sell_tax: '0.031', is_honeypot: '0', is_blacklisted: '0' } },
  } }));
  await page.route('**/v2/IsHoneypot?**', (route) => route.fulfill({ json: null }));
  await page.addInitScript(({ token, native }) => {
    localStorage.setItem('w.customTokens.v1', JSON.stringify({ 56: [{ chainId: 56, address: token,
      symbol: '钻石', name: '钻石', decimals: 18, imported: true, importedAt: 1770000000000 }] }));
    localStorage.setItem('w.swapTokens.v1:56', JSON.stringify({ tokenIn: native, tokenOut: token }));
  }, { token, native });
  await page.goto('/');
  await connectMockWallet(page);
  await page.getByLabel('支付').fill('0.001');
  await expect(page.getByLabel('接收')).not.toHaveValue('');

  for (let direction = 0; direction < 4; direction += 1) {
    await page.getByRole('button', { name: '展开税率明细', exact: true }).click();
    const rows = page.locator('.trade-token-tax-row');
    await expect(rows.filter({ hasText: '钻石' })).toContainText('钻石买3%卖3.1%');
    await expect(rows.filter({ hasText: 'BNB' })).toHaveCount(0);
    await expect(rows).toHaveCount(1);
    if (direction < 3) await page.getByRole('button', { name: '切换代币', exact: true }).click();
  }
  expect(await getMockWalletTransactions(page)).toHaveLength(0);
});
