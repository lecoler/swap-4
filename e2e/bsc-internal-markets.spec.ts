import { expect, test, type Page } from '@playwright/test';
import { decodeFunctionData, zeroAddress as native } from 'viem';
import { EXECUTOR_ABI } from '../src/ecosystems/evm/domains/swap-aggregator/abi/SwapExecutor';
import { mockAggregator, BSC_DEPLOYMENT, quoteConfigFixture } from './mocks/aggregator';
import { createBscMarketConfig } from '../src/ecosystems/evm/domains/swap-aggregator/config/bsc-markets';
import { BSC_MARKET_DEPLOYMENT } from '../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { connectMockWallet, getMockWalletTransactions, installMockWallet } from './mocks/wallet';
import type { CandidateStreamRequest } from '../src/ecosystems/evm/domains/swap-aggregator/layered-types';

const token = '0x3333333333333333333333333333333333333333';
const usdt = '0x55d398326f99059ff775485246999027b3197955';
async function preset(page: Page, brand: string, sell = false, common = native) {
  await page.addInitScript(({ token, brand, sell, common }) => {
    localStorage.setItem('w.customTokens.v1', JSON.stringify({ 56: [{ chainId: 56, address: token,
      symbol: brand.toUpperCase(), name: brand, decimals: 18, imported: true, importedAt: 1770000000000 }] }));
    localStorage.setItem('w.swapTokens.v1:56', JSON.stringify({ tokenIn: sell ? token : common, tokenOut: sell ? common : token }));
  }, { token, brand, sell, common });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);
  await page.goto('/');
}

const adapters = {
  fourmeme: BSC_DEPLOYMENT.contracts.FourMemeCurveAdapter!, openfour: BSC_DEPLOYMENT.contracts.OpenFourCurveAdapter!,
  flap: BSC_DEPLOYMENT.contracts.FlapCurveAdapter!, cheese: BSC_DEPLOYMENT.contracts.CheeseCurveAdapter!,
};
for (const brand of Object.keys(adapters) as (keyof typeof adapters)[]) for (const sell of [false, true]) {
  test(`${brand} ${sell ? 'sell' : 'buy'}: v3 fixed leg, shared details and current executor`, async ({ page }) => {
    const requests: CandidateStreamRequest[] = [];
    await installMockWallet(page, { mockRpc: false });
    await mockAggregator(page, { market: { brand, token, buyTaxBps: 300n, sellTaxBps: 500n },
      expectedAllowanceSpender: brand === 'fourmeme' && sell ? '0xf251f83e40a78868fcfa3fa4599dad6494e46034' : BSC_DEPLOYMENT.contracts.SwapExecutor,
      onQuoteRequest: request => requests.push(request) });
    await preset(page, brand, sell);
    await page.getByLabel('支付').fill(sell ? '1' : '0.001');
    await expect(page.getByLabel('接收')).not.toHaveValue('');
    await expect(page.locator('.quote-details')).toContainText('50%');
    await expect(page.locator('.quote-details')).toContainText('5 BNB / 10 BNB');
    await expect(page.locator('.quote-details')).toContainText('剩余可售');
    const request = requests.find(r => r.amount === (sell ? '1000000000000000000' : '1000000000000000'))!;
    expect(request).toBeDefined();
    expect(request[sell ? 'first' : 'last']).toMatchObject({ enabled: true, internalMarket: true,
      adapter: adapters[brand], tokenIn: sell ? token : native, tokenOut: sell ? native : token });
    await connectMockWallet(page);
    await expect(page.locator('[data-quote-source="external:swap-aggregator"][data-quote-current="true"]')).toBeVisible();
    await page.getByRole('button', { name: '展开税率明细', exact: true }).click();
    await expect(page.locator('.trade-token-tax-pills')).toContainText('买3%');
    await expect(page.locator('.trade-token-tax-pills')).toContainText('卖5%');
    await expect(page.locator('.swap-cta')).toBeEnabled();
    await page.locator('.swap-cta').click();
    await expect.poll(async () => (await getMockWalletTransactions(page)).length).toBe(1);
    const [tx] = await getMockWalletTransactions(page);
    expect(String(tx.to).toLowerCase()).toBe(BSC_DEPLOYMENT.contracts.SwapExecutor.toLowerCase());
    if (sell) expect(tx.value).toBeUndefined();
    else expect(tx.value).toBe('0x38d7ea4c68000');
    const decoded = decodeFunctionData({ abi: EXECUTOR_ABI, data: tx.data as `0x${string}` });
    expect(decoded.functionName).toBe('swapExactInput');
    if (decoded.functionName !== 'swapExactInput') throw Error('Expected exact input');
    const r = decoded.args[0], segments = r.plan.segments;
    expect(r.tokenIn.toLowerCase()).toBe(sell ? token : native);
    expect(r.tokenOut.toLowerCase()).toBe(sell ? native : token);
    expect(segments[sell ? 0 : segments.length - 1].segment.adapter.toLowerCase()).toBe(adapters[brand].toLowerCase());
  });
}

for (const sell of [false, true]) test(`Genius configurable activation supplies fixed leg, details and EI/EO (sell: ${sell})`, async ({ page }) => {
  const reader = '0x3333333333333333333333333333333333333377', adapter = '0x4444444444444444444444444444444444444488';
  const base = BSC_MARKET_DEPLOYMENT!;
  const config = createBscMarketConfig({ ...base, contracts: { ...base.contracts, GeniusReader: reader, GeniusCurveAdapter: adapter } }, true);
  const source = config.sources[config.sources.length - 1], requests: CandidateStreamRequest[] = [];
  let configs = 0;
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page, { market: { brand: 'genius-fun', token, source, buyTaxBps: 150n, sellTaxBps: 950n },
    expectedAllowanceSpender: BSC_DEPLOYMENT.contracts.SwapExecutor, onQuoteRequest: r => requests.push(r) });
  await page.route('**/quote/config', route => {
    configs++;const response = quoteConfigFixture();response.chains[56].genius = { generation: 5, reader };
    response.chains[56].adapters.GeniusCurveAdapter = adapter;
    return route.fulfill({ json: response });
  });
  await preset(page, 'genius', sell);
  await page.getByLabel('支付').fill(sell ? '1' : '0.001');
  await expect(page.getByLabel('接收')).not.toHaveValue('');
  await expect(page.locator('.quote-details')).toContainText('50%');
  const input = sell ? '1000000000000000000' : '1000000000000000';
  await expect.poll(() => requests.some(r => r.amount === input && !r.exactOutput)).toBe(true);
  const ei = requests.find(r => r.amount === input && !r.exactOutput)!;
  expect(ei[sell ? 'first' : 'last']).toMatchObject({ enabled: true, internalMarket: true, adapter });
  await page.getByLabel('接收').fill(sell ? '0.000001' : '10');
  await expect.poll(() => requests.some(r => r.exactOutput)).toBe(true);
  const eo = requests.find(r => r.exactOutput)!;
  expect(eo[sell ? 'first' : 'last'].adapter.toLowerCase()).toBe(adapter);
  expect(eo[sell ? 'first' : 'last'].data).toBe(ei[sell ? 'first' : 'last'].data);
  expect(configs).toBe(1);
});

for (const sell of [false, true]) test(`Cheese common input/output remains selectable (sell: ${sell})`, async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page, { market: { brand: 'cheese', token } });
  await preset(page, 'cheese', sell);
  await page.locator('.token-button').nth(sell ? 1 : 0).click();
  const dialog = page.getByRole('dialog', { name: sell ? '选择接收代币' : '选择支付代币' });
  await expect(dialog.getByRole('tab', { name: '币对' })).toBeVisible();
  await dialog.getByRole('tab', { name: '全部代币' }).click();
  await dialog.getByLabel('搜索名称或合约地址').fill('USDT');
  await dialog.locator('.token-row').filter({ hasText: 'USDT' }).click();
  await expect(page.locator('.token-button').nth(sell ? 1 : 0)).toContainText('USDT');
  await page.getByLabel('支付').fill('1');
  await expect(page.getByLabel('接收')).not.toHaveValue('');
  await expect(page.locator('.route-hop-badge')).toHaveCount(2);
  await connectMockWallet(page);
  await expect(page.locator('.swap-cta')).toBeEnabled();
  await page.locator('.swap-cta').click();
  await expect.poll(async () => (await getMockWalletTransactions(page)).length).toBe(1);
  const [tx] = await getMockWalletTransactions(page);
  const decoded = decodeFunctionData({ abi: EXECUTOR_ABI, data: tx.data as `0x${string}` });
  if (decoded.functionName !== 'swapExactInput') throw Error('Expected exact input');
  expect(decoded.args[0][sell ? 'tokenOut' : 'tokenIn'].toLowerCase()).toBe(usdt);
  expect(decoded.args[0].plan.segments).toHaveLength(2);
});

test('internal details may finish after the v3 quote without blocking its amount', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page, { market: { brand: 'openfour', token }, beforeDetails: () => gate });
  try {
    await preset(page, 'openfour');
    await page.getByLabel('支付').fill('0.001');
    await expect(page.getByLabel('接收')).not.toHaveValue('');
    release();
    await expect(page.locator('.quote-details')).toContainText('50%');
  } finally { release(); }
});

test('reader capabilities block unavailable internal buys instead of requesting an ordinary route', async ({ page }) => {
  const requests: CandidateStreamRequest[] = [];
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page, { market: { brand: 'openfour', token, canBuy: false }, onQuoteRequest: r => requests.push(r) });
  await preset(page, 'openfour');
  await connectMockWallet(page);
  await page.getByLabel('支付').fill('0.001');
  await expect(page.locator('.swap-cta')).toBeDisabled();
  expect(requests).toHaveLength(0);
  expect(await getMockWalletTransactions(page)).toHaveLength(0);
});

test('mobile internal details show confirmed zero taxes through the shared panel', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page, { market: { brand: 'cheese', token } });
  await preset(page, 'cheese');
  await page.getByLabel('支付').fill('0.001');
  await expect(page.getByLabel('接收')).not.toHaveValue('');
  await expect(page.locator('.quote-details')).toContainText('50%');
  await page.getByRole('button', { name: '展开税率明细' }).click();
  await expect(page.locator('.trade-token-tax-row')).toContainText('买0%卖0%');
});
