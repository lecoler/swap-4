import { expect, test } from '@playwright/test';
import { mockBscRpc } from './mocks/bsc-rpc';
import { mockGeckoTerminal } from './mocks/geckoterminal';
import { mockGoPlus } from './mocks/goplus';
import { mockRouteFi } from './mocks/routefi';
import { connectMockWallet, installMockWallet } from './mocks/wallet';

test('seed quote enables instant local estimates while confirmation is pending', async ({ page }) => {
  let resolveSeedQuote!: () => void;
  const seedQuoteReady = new Promise<void>((resolve) => { resolveSeedQuote = resolve; });
  await installMockWallet(page, { mockRpc: false });
  await mockBscRpc(page);
  await mockRouteFi(page, { previewDelayMs: 800, onQuoteResponse: resolveSeedQuote });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await page.getByLabel('支付').fill('1');
  await seedQuoteReady;
  await expect(page.getByLabel('接收')).toHaveValue('0.99');
  await page.getByLabel('支付').fill('2');

  await expect(page.getByLabel('接收')).toHaveValue('1.98', { timeout: 5000 });
  await expect(page.locator('.swap-cta')).toHaveText('请先连接钱包');
  await expect(page.getByText('获取报价中')).toHaveCount(0);
  await expect(page.getByLabel('接收')).not.toHaveClass(/estimated/);
  await expect(page.getByText('最小接收数量')).toBeVisible();
});

test('estimated quote can be submitted after a silent exact refresh', async ({ page }) => {
  let resolveSeedQuote!: () => void;
  const seedQuoteReady = new Promise<void>((resolve) => { resolveSeedQuote = resolve; });
  await installMockWallet(page, { mockRpc: false });
  await mockBscRpc(page);
  await mockRouteFi(page, { previewDelayMs: 800, onQuoteResponse: resolveSeedQuote });
  await mockGeckoTerminal(page);
  await mockGoPlus(page);

  await page.goto('/');
  await connectMockWallet(page);
  await page.getByLabel('支付').fill('1');
  await seedQuoteReady;
  await expect(page.getByLabel('接收')).toHaveValue('0.99');
  await page.getByLabel('支付').fill('2');

  await expect(page.getByLabel('接收')).toHaveValue('1.98', { timeout: 300 });
  await expect(page.locator('.swap-cta')).toHaveText('交易');
  await page.locator('.swap-cta').click();

  await expect(page.getByRole('region', { name: '链上交易提示' }).getByText('已提交')).toBeVisible();
});
