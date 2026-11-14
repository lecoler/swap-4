import { expect, test, type Page } from '@playwright/test';
import { SWAP_CACHE_DB_NAME, SWAP_CACHE_AGGREGATOR_ROUTES_STORE } from '../src/ecosystems/evm/domains/quotes/cache/swap-cache-database';
import type { AggregatorRouteRecord } from '../src/ecosystems/evm/domains/swap-aggregator/route-cache';
import { mockAggregator } from './mocks/aggregator';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { getMockWalletTransactions, installMockWallet } from './mocks/wallet';

const cache = { name: SWAP_CACHE_DB_NAME, store: SWAP_CACHE_AGGREGATOR_ROUTES_STORE };
const oneBnb = '1000000000000000000';

async function inspectCache(page: Page, corrupt?: 'main' | 'amount') {
  return page.evaluate(async ({ cache, corrupt, oneBnb }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(cache.name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<boolean>((resolve, reject) => {
        const tx = db.transaction(cache.store, corrupt ? 'readwrite' : 'readonly');
        const store = tx.objectStore(cache.store), request = store.getAll();
        let valid = false;
        request.onsuccess = () => {
          const rows = request.result as AggregatorRouteRecord[];
          valid = rows.length > 0 && rows.every((row) => [row.plan, ...(row.amountRoutes ?? []).map((v) => v.plan)]
            .every((plan) => plan.segments.every((step) => Array.isArray(step.segment?.params?.tokens))));
          if (!corrupt) return;
          for (const row of rows) {
            const broken = structuredClone(row.plan);
            delete (broken.segments[0].segment as Partial<typeof broken.segments[number]['segment']>).params;
            if (corrupt === 'main') row.plan = broken;
            else row.amountRoutes = [{ amount: oneBnb, plan: broken, searchedAt: Date.now(), diagnostics: row.diagnostics }];
            store.put(row);
          }
        };
        tx.oncomplete = () => resolve(valid);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, { cache, corrupt, oneBnb });
}

for (const corrupt of ['main', 'amount'] as const) {
  test(`BSC 1 BNB → USDT recovers a broken ${corrupt} cache across repeated page navigation`, async ({ page }) => {
    test.setTimeout(60_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let requests = 0;
    await installMockWallet(page, { mockRpc: false });
    await mockAggregator(page, { onQuoteRequest: (request) => {
      if (request.amount === oneBnb) requests++;
    } });
    await mockGeckoTerminal(page);
    await mockGoPlus(page);

    const checkQuote = async () => {
      await page.getByLabel('支付').fill('1');
      await expect(page.getByLabel('接收')).toHaveValue('0.99');
      await expect(page.locator('[data-quote-source="external:swap-aggregator"][data-quote-current="true"]')).toBeVisible();
      await expect(page.locator('.amount-box').first()).toContainText('BNB');
      await expect(page.locator('.amount-box').nth(1)).toContainText('USDT');
    };
    await page.goto('/');
    await checkQuote();
    await expect.poll(() => inspectCache(page)).toBe(true);

    // A fresh document discards the memory cache, reproducing restoration of an old IndexedDB record.
    await page.goto('/transactions/');
    await expect(page.locator('.transaction-records-page')).toBeVisible();
    expect(await inspectCache(page, corrupt)).toBe(true);
    expect(await inspectCache(page)).toBe(false);
    const previousRequests = requests;
    await page.locator('.desktop-nav a[href="/"]').click();
    await checkQuote();
    await expect.poll(() => requests).toBeGreaterThan(previousRequests);
    await expect.poll(() => inspectCache(page)).toBe(true);

    for (const route of ['liquidity', 'transactions', 'liquidity', 'transactions']) {
      await page.locator(`.desktop-nav a[href="/${route}"]`).click();
      await expect(page.locator(route === 'liquidity' ? '.liquidity-page' : '.transaction-records-page')).toBeVisible();
      await page.locator('.desktop-nav a[href="/"]').click();
      await checkQuote();
    }
    await page.reload();
    await checkQuote();
    expect(await inspectCache(page)).toBe(true);
    expect(errors).toEqual([]);
    expect(await getMockWalletTransactions(page)).toEqual([]);
  });
}
