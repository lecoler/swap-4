import { expect, test } from '@playwright/test';
import { mockAggregator } from './mocks/aggregator';
import { mockGoPlus } from './mocks/goplus';

for (const width of [390, 1280]) {
  test(`BSC limit entry, order form and return to market at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockAggregator(page);
    await mockGoPlus(page);
    await page.route('**/api/v1/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      const json = path.endsWith('/config') ? { chainId: 56, contract: '0x439a77db47f97de596d5bbc3bc6495dbc957e825', browserRpcUrls: [] }
        : path.endsWith('/status') ? { chainId: 56, apiReady: true, ready: true, executionReady: true, broadcastEnabled: true } : { tasks: [] };
      return route.fulfill({ json });
    });
    await page.goto('/bsc');
    await page.getByRole('tab', { name: '限价', exact: true }).click();
    await expect(page.getByRole('heading', { name: '限价挂单' })).toBeVisible();
    await expect(page.getByText('自动成交已启用')).toBeVisible();
    await expect(page.getByRole('button', { name: '连接钱包', exact: true }).last()).toBeVisible();
    await page.getByRole('button', { name: '有效期' }).click();
    await page.getByRole('option', { name: '7 天' }).click();
    await expect(page.getByRole('button', { name: '有效期' })).toContainText('7 天');
    const panel = await page.locator('.limit-panel').boundingBox();
    expect(panel && panel.x >= 0 && panel.x + panel.width <= width + 1).toBe(true);
    await page.getByRole('tab', { name: '市价', exact: true }).click();
    await expect(page.locator('.limit-panel')).toHaveCount(0);
    await page.goto('/base');
    await expect(page.locator('.swap-panel')).toBeVisible();
    await expect(page.getByRole('tab', { name: '限价', exact: true })).toHaveCount(0);
  });
}
