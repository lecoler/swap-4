import { expect, test } from '@playwright/test';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { mockAggregator } from './mocks/aggregator';
import { connectMockWallet, installMockWallet } from './mocks/wallet';

test('history opens as a dialog with an empty state', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await connectMockWallet(page);
  await page.getByRole('button', { name: '历史记录' }).click();

  await expect(page.getByRole('dialog', { name: '历史记录' })).toBeVisible();
  await expect(page.locator('.trade-history-empty')).toContainText('当前没有历史记录');
});

test('submitted swaps are shown in the history dialog', async ({ page }) => {
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await page.getByLabel('支付').fill('100');
  await expect(page.getByLabel('接收')).toHaveValue('99');
  await connectMockWallet(page);
  await expect(page.locator('.swap-cta')).toHaveText('交易');
  await page.locator('.swap-cta').click();
  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();

  await page.getByRole('button', { name: '历史记录' }).click();

  const dialog = page.getByRole('dialog', { name: '历史记录' });
  await expect(dialog).toBeVisible();
  await expect(page.getByText('100 BNB')).toBeVisible();
  await expect(page.getByText('99 USDT')).toBeVisible();
  await expect(dialog.getByText('0xaaaa...aaaaaaaa')).toBeVisible();
  await expect(dialog.getByRole('link', { name: '在区块浏览器查看交易' })).toHaveAttribute(
    'href',
    'https://bscscan.com/tx/0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  );
});

test('confirmed execution prices use buy and sell semantic colors while price-less records remain visible', async ({ page }) => {
  await installMockWallet(page);
  await mockAggregator(page);
  await mockGeckoTerminal(page);
  await mockGoPlus(page);
  const wallet = '0x1111111111111111111111111111111111111111';
  await page.addInitScript(({ storageKey, records }) => {
    localStorage.setItem(storageKey, JSON.stringify(records));
  }, {
    storageKey: `w:tx-history:56:${wallet}`,
    records: [
      {
        id: 'priced-swap',
        chainId: 56,
        wallet,
        type: 'swap',
        status: 'success',
        tokenInSymbol: 'USDT',
        tokenOutSymbol: 'NVDAB',
        amountIn: '1',
        amountOut: '0.005033983',
        executionPriceTokenSymbol: 'NVDAB',
        executionPriceSide: 'buy',
        executionPriceUsd: 198.65,
        routeLabel: 'PancakeSwap V3',
        txHash: `0x${'1'.repeat(64)}`,
        createdAt: Date.UTC(2026, 7, 15, 12, 0, 0),
      },
      {
        id: 'sell-priced-swap',
        chainId: 56,
        wallet,
        type: 'swap',
        status: 'success',
        tokenInSymbol: 'NVDAB',
        tokenOutSymbol: 'USDT',
        amountIn: '0.005',
        amountOut: '1',
        executionPriceTokenSymbol: 'NVDAB',
        executionPriceSide: 'sell',
        executionPriceUsd: 200,
        routeLabel: 'PancakeSwap V3',
        txHash: `0x${'2'.repeat(64)}`,
        createdAt: Date.UTC(2026, 7, 15, 11, 30, 0),
      },
      {
        id: 'price-less-swap',
        chainId: 56,
        wallet,
        type: 'swap',
        status: 'success',
        tokenInSymbol: 'USDT',
        tokenOutSymbol: 'OTHER',
        amountIn: '2',
        amountOut: '3',
        routeLabel: 'PancakeSwap V3',
        txHash: `0x${'3'.repeat(64)}`,
        createdAt: Date.UTC(2026, 7, 15, 11, 0, 0),
      },
    ],
  });

  await page.goto('/');
  await connectMockWallet(page);
  await page.getByRole('button', { name: '历史记录' }).click();

  const dialog = page.getByRole('dialog', { name: '历史记录' });
  const rows = dialog.locator('.trade-history-row');
  await expect(rows).toHaveCount(3);
  const buyPrice = rows.nth(0).getByText('NVDAB 买入价 $198.65');
  const sellPrice = rows.nth(1).getByText('NVDAB 卖出价 $200');
  await expect(buyPrice).toBeVisible();
  await expect(sellPrice).toBeVisible();
  await expect(rows.nth(2).getByText('3 OTHER')).toBeVisible();
  await expect(rows.nth(2).locator('.trade-history-execution-price')).toHaveCount(0);

  const semanticColors = await page.evaluate(() => {
    const probe = document.createElement('span');
    document.body.append(probe);
    probe.style.color = 'var(--success)';
    const buy = getComputedStyle(probe).color;
    probe.style.color = 'var(--danger)';
    const sell = getComputedStyle(probe).color;
    probe.remove();
    return { buy, sell };
  });
  expect(await buyPrice.evaluate((element) => getComputedStyle(element).color)).toBe(semanticColors.buy);
  expect(await sellPrice.evaluate((element) => getComputedStyle(element).color)).toBe(semanticColors.sell);

  const priceBox = await buyPrice.boundingBox();
  const poolBox = await rows.nth(0).locator('.trade-history-route-meta').boundingBox();
  expect(priceBox).not.toBeNull();
  expect(poolBox).not.toBeNull();
  if (!priceBox || !poolBox) throw new Error('Execution price or pool icon is not visible');
  expect(priceBox.x + priceBox.width).toBeLessThanOrEqual(poolBox.x);
});
