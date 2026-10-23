import { expect, test } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { installMockWallet } from './mocks/wallet';

test('Ethereum 带金额切换未缓存代币后完成报价', async ({ page }) => {
  test.skip(process.env.ETHEREUM_LIVE_QUOTE !== '1', 'Requires live read-only Ethereum RPC and v3 service');
  test.setTimeout(60_000);
  await installMockWallet(page, { chainId: 1, mockRpc: false });
  await page.addInitScript(() => {
    localStorage.setItem('w.customTokens.v1', JSON.stringify({ 1: [{ chainId: 1,
      address: '0x2ce17d91b9fcdd59bb26a3f4f835d3640881eb18', symbol: 'SAMPLE', name: 'Cold quote sample',
      decimals: 18, imported: true, importedAt: Date.now() }] }));
  });
  const started = Date.now(), events: unknown[] = [];
  let sampleQuoteRequests = 0;
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/v3/quote' && request.method() === 'POST'
      && request.postDataJSON().tokenOut?.toLowerCase() === '0x2ce17d91b9fcdd59bb26a3f4f835d3640881eb18') sampleQuoteRequests++;
  });
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.pathname === '/v3/quote')
      events.push({ path: url.pathname, status: response.status(), ms: Date.now() - started });
  });
  page.on('requestfailed', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/v3/quote')
      events.push({ path: url.pathname, failed: request.failure()?.errorText, ms: Date.now() - started });
  });
  try {
    await page.goto(process.env.ETHEREUM_LIVE_URL ?? '/eth');
    await expect(page.locator('.token-button').first()).toContainText('ETH');
    await page.getByLabel('支付', { exact: true }).fill('0.001');
    await page.locator('.token-button').nth(1).click();
    const dialog = page.getByRole('dialog', { name: '选择接收代币' });
    await dialog.getByRole('tab', { name: '自定义' }).click();
    await dialog.locator('.token-row').filter({ hasText: 'SAMPLE' }).click();
    await expect(page.locator('.token-button').nth(1)).toContainText('SAMPLE');
    await page.getByLabel('支付', { exact: true }).fill('0.001');
    await expect.poll(async () => Number(await page.getByLabel('接收', { exact: true }).inputValue()), { timeout: 35_000 }).toBeGreaterThan(0);
    events.push({ quoteMs: Date.now() - started, amount: await page.getByLabel('接收', { exact: true }).inputValue() });
    // Observe a fixed-route refresh after the server's first quote.
    await page.waitForTimeout(6_000);
    expect(Number(await page.getByLabel('接收', { exact: true }).inputValue())).toBeGreaterThan(0);
    await expect(page.locator('.swap-cta')).not.toContainText('报价确认中');
    expect(sampleQuoteRequests).toBeGreaterThanOrEqual(1);
  } finally {
    await mkdir('.tmp/ethereum-subgraph', { recursive: true });
    await page.screenshot({ path: '.tmp/ethereum-subgraph/cold-quote.png' });
    await writeFile('.tmp/ethereum-subgraph/cold-quote-ui.json', JSON.stringify({ events, sampleQuoteRequests, status: await page.locator('.swap-cta').textContent() }, null, 2));
  }
});
