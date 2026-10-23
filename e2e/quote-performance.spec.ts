import { expect, test } from '@playwright/test';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { mockAggregator } from './mocks/aggregator';
import { installMockWallet } from './mocks/wallet';

test('slow preview keeps loading feedback and only applies the latest input', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page, { previewDelayMs: 800 });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await page.getByLabel('支付').fill('1');

  const quoteSpinner = page.locator('.amount-label-line .input-spinner');
  await expect(quoteSpinner).toBeVisible();
  const spinnerMetrics = await quoteSpinner.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      animationName: style.animationName,
      borderBox: style.boxSizing,
      borderRightWidth: style.borderRightWidth,
      borderTopWidth: style.borderTopWidth,
      height: (element as HTMLElement).offsetHeight,
      pseudoContent: getComputedStyle(element, '::before').content,
      width: (element as HTMLElement).offsetWidth,
    };
  });
  expect(spinnerMetrics).toEqual({
    animationName: 'spin',
    borderBox: 'border-box',
    borderRightWidth: '2px',
    borderTopWidth: '2px',
    height: 14,
    pseudoContent: 'none',
    width: 14,
  });

  await expect(page.locator('.swap-cta')).toHaveText(/请先连接钱包|Please connect wallet first/, { timeout: 300 });
  await expect(page.getByText('获取报价中')).toHaveCount(0);
  await page.getByLabel('支付').fill('10');

  await expect(page.getByLabel('接收')).toHaveValue('9.9');
  await expect(page.getByText('Preview quote is not signed')).toHaveCount(0);
  await expect(page.getByText('Desired-output preview uses exact-input execution')).toHaveCount(0);
});
