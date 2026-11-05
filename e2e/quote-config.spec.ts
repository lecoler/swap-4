import { expect, test } from '@playwright/test';
import { BSC_DEPLOYMENT, mockAggregator, quoteConfigFixture } from './mocks/aggregator';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { connectMockWallet, installMockWallet } from './mocks/wallet';

test('one page config request; changed adapter blocks old quotes until a reload adopts the new mapping', async ({ page }) => {
  let changed = false, configs = 0, quotes = 0;
  const updated = '0x1111111111111111111111111111111111111234';
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page, { quoteAdapter: () => changed ? updated : BSC_DEPLOYMENT.contracts.InfinityCLAdapter!, onQuoteRequest: () => quotes++ });
  await mockGeckoTerminal(page);await mockGoPlus(page);
  await page.route('**/quote/config', (route) => {
    configs++;
    const config = quoteConfigFixture();if (changed) config.chains[56].adapters.InfinityCLAdapter = updated;
    return route.fulfill({ json: config, headers: { 'cache-control': 'no-store' } });
  });
  await page.goto('/');await connectMockWallet(page);await page.getByLabel('支付').fill('100');
  await expect(page.getByLabel('接收')).toHaveValue('99');expect(configs).toBe(1);
  changed = true;await page.getByLabel('支付').fill('101');
  await expect(page.getByText('报价功能已更新，麻烦进行页面刷新，再重新报价。')).toBeVisible();
  await expect(page.getByLabel('支付')).toHaveValue('101');await expect(page.getByLabel('接收')).toHaveValue('');
  await expect(page.locator('.swap-cta')).toBeDisabled();
  const count = quotes;await page.getByLabel('支付').fill('102');
  await expect(page.getByText('报价功能已更新，麻烦进行页面刷新，再重新报价。')).toBeVisible();
  expect(quotes).toBe(count);expect(configs).toBe(1);
  await page.reload();await page.getByLabel('支付').fill('100');
  await expect(page.getByLabel('接收')).toHaveValue('99');expect(configs).toBe(2);
});

test('configuration failure cannot fall back to built-in adapter addresses', async ({ page }) => {
  let quotes = 0, configs = 0;
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page, { onQuoteRequest: () => quotes++ });await mockGeckoTerminal(page);await mockGoPlus(page);
  await page.route('**/quote/config', (route) => { configs++;return route.fulfill({ status: 503, json: { error: 'CANDIDATE_SERVICE_UNAVAILABLE' } }); });
  await page.goto('/');await connectMockWallet(page);await page.getByLabel('支付').fill('10');
  await expect(page.getByText('报价配置加载失败，麻烦刷新页面后重试。')).toBeVisible();
  await expect(page.locator('.swap-cta')).toBeDisabled();expect(quotes).toBe(0);expect(configs).toBe(1);
});

test('live deployed configuration supports local BSC EI and EO without another configuration fetch', async ({ page }) => {
  test.skip(process.env.QUOTE_CONFIG_LIVE !== '1', 'Requires the deployed public endpoint and read-only BSC RPC');
  test.setTimeout(60_000);
  await installMockWallet(page, { chainId: 56, mockRpc: false });
  await mockGeckoTerminal(page);await mockGoPlus(page);
  let configs = 0, configStatus = 0, quotes = 0;
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (path === '/quote/config') configs++;
    if (path === '/v3/quote' && r.method() === 'POST') quotes++;
  });
  page.on('response', (r) => { if (new URL(r.url()).pathname === '/quote/config') configStatus = r.status(); });
  await page.goto('/bsc');await page.getByLabel('支付').fill('0.001');
  await expect.poll(async () => Number(await page.getByLabel('接收').inputValue()), { timeout: 25_000 }).toBeGreaterThan(0);
  expect(configStatus).toBe(200);expect(configs).toBe(1);
  const ei = await page.getByLabel('接收').inputValue();
  await page.getByLabel('接收').fill('1');
  await expect(page.getByText('最大支付数量')).toBeVisible({ timeout: 25_000 });
  await expect.poll(async () => Number(await page.getByLabel('支付').inputValue()), { timeout: 25_000 }).toBeGreaterThan(0);
  expect(configs).toBe(1);expect(quotes).toBeGreaterThanOrEqual(2);
  await test.info().attach('live-quote-config', { body: JSON.stringify({ configStatus, configs, quotes, ei, eo: await page.getByLabel('支付').inputValue() }), contentType: 'application/json' });
});
