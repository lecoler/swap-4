import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { installMockWallet } from './mocks/wallet';

async function seedLineup(page: Page) {
  const version = '2026-09-06.lineup';
  const updatedAt = '2026-09-06T00:00:00Z';
  const tokens = Array.from({ length: 14 }, (_, index) => ({
    address: `0x${(index + 100).toString(16).padStart(40, '0')}`,
    symbol: `SHOW${index + 1}`, decimals: 18, visible: true,
    logoUrl: `/data/token-icons/56/${'b'.repeat(64)}.png`,
  }));
  const resource = (name: string, data: object) => {
    const body = JSON.stringify(data);
    const hash = createHash('sha256').update(body).digest('hex');
    return { body, entry: { version, hash, url: `/data/${name}${hash}.json` } };
  };
  const list = resource('token-list/56.', { schemaVersion: 1, chainId: 56, version, updatedAt, tokens });
  const ranking = resource('token-ranking/56.', { schemaVersion: 2, chainId: 56, version, updatedAt,
    items: tokens.map(({ address, symbol, visible, logoUrl }) => ({ address, symbol, visible, logoUrl,
      status: 'launched', description: `Details for ${symbol}. A short introduction to this entry.` })) });
  const banners = resource('banners/', { schemaVersion: 1, version, updatedAt, banners: [] });
  const control = { holdRanking: true, holdManifest: false, failRanking: false, release: () => {} };
  let barrier = new Promise<void>((resolve) => { control.release = resolve; });
  await page.route('**/manifest.json', async (route) => {
    if (control.holdManifest) await barrier;
    await route.fulfill({ json: { schemaVersion: 2, revision: version, updatedAt,
      resources: { tokenLists: { '56': list.entry }, tokenRankings: { '56': ranking.entry }, banners: banners.entry } } });
  });
  for (const asset of [list, banners]) {
    await page.route('**' + asset.entry.url, (route) => route.fulfill({ contentType: 'application/json', body: asset.body }));
  }
  await page.route('**' + ranking.entry.url, async (route) => {
    if (control.holdRanking) await barrier;
    if (control.failRanking) await route.abort('failed');
    else await route.fulfill({ contentType: 'application/json', body: ranking.body });
  });
  await page.route('**/data/token-icons/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="38" height="38"><circle cx="19" cy="19" r="19" fill="#20bfa8"/></svg>' }));
  return {
    control,
    resetBarrier() { barrier = new Promise<void>((resolve) => { control.release = resolve; }); },
  };
}

test('lineup shows brand loading, paginates without nested scrolling, and preserves cards on refresh failure', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installMockWallet(page);
  const fixture = await seedLineup(page);
  await page.goto('/');
  const panel = page.locator('.token-ranking-panel');
  await expect(panel.locator('.brand-loader')).toBeVisible();
  await expect(panel.getByRole('heading', { name: /Musk节目单|Musk lineup/ })).toBeVisible();
  await expect(panel).toHaveCSS('overflow-y', 'visible');
  await page.screenshot({ path: testInfo.outputPath('desktop-loading.png'), fullPage: true });
  fixture.control.holdRanking = false;
  fixture.control.release();
  await expect(panel.locator('.token-ranking-card')).toHaveCount(6, { timeout: 15_000 });
  await expect(panel.locator('.brand-loader')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('desktop-lineup.png'), fullPage: true });
  await expect(panel).toHaveCSS('overflow-y', 'visible');
  await panel.getByRole('button', { name: /下一页|Next page/ }).click();
  await expect(panel.getByText('SHOW7', { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: /下一页|Next page/ }).click();
  await expect(panel.locator('.token-ranking-card')).toHaveCount(2);
  await expect(panel.getByRole('button', { name: /下一页|Next page/ })).toBeDisabled();
  fixture.control.failRanking = true;
  fixture.control.holdRanking = true;
  fixture.resetBarrier();
  await panel.getByRole('button', { name: /刷新Musk节目单|Refresh Musk lineup/ }).click();
  await expect(panel.getByRole('button', { name: /正在刷新|Refreshing/ })).toBeDisabled();
  await expect(panel.locator('.token-ranking-card')).toHaveCount(2);
  await expect(panel.locator('.brand-loader')).toHaveCount(0);
  fixture.control.release();
  await expect(panel.locator('.token-ranking-error')).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByText('SHOW13', { exact: true })).toBeVisible();
  fixture.control.failRanking = false;
  fixture.control.holdRanking = false;
  await panel.getByRole('button', { name: /重试|Retry/ }).click();
  await expect(panel.locator('.token-ranking-error')).toHaveCount(0);
  await expect(panel.getByText('SHOW13', { exact: true })).toBeVisible();
  // A new page instance must display IndexedDB data while all manifest refreshes are held.
  fixture.resetBarrier();
  fixture.control.holdManifest = true;
  await page.reload();
  await expect(panel.locator('.token-ranking-card')).toHaveCount(6, { timeout: 10_000 });
  fixture.control.release();
});

test('mobile lineup keeps pagination and details usable with reduced motion', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await installMockWallet(page);
  const fixture = await seedLineup(page);
  await page.goto('/');
  const panel = page.locator('.token-ranking-panel');
  await expect(panel.locator('.brand-loader')).toBeVisible();
  await expect(panel.locator('.m-loader-pulse')).toHaveCSS('animation-name', 'none');
  await page.screenshot({ path: testInfo.outputPath('mobile-loading.png'), fullPage: true });
  fixture.control.holdRanking = false;
  fixture.control.release();
  await expect(panel.locator('.token-ranking-card')).toHaveCount(6, { timeout: 15_000 });
  await page.screenshot({ path: testInfo.outputPath('mobile-lineup.png'), fullPage: true });
  await panel.getByRole('button', { name: /下一页|Next page/ }).click();
  await panel.getByRole('button', { name: /查看 SHOW7 详情|View SHOW7 details/ }).click();
  await expect(page.getByRole('dialog', { name: /SHOW7/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
