import { expect, test } from '@playwright/test';
import { mockBscRpc } from './mocks/bsc-rpc';
import { mockRouteFi } from './mocks/routefi';
import { connectMockWallet, installMockWallet } from './mocks/wallet';

test('pancake-style token selector supports search, balances, copy address, manage entry, and inline import', async ({ page }) => {
  await mockRouteFi(page);
  await installMockWallet(page, { mockRpc: false });
  await mockBscRpc(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'w.customTokens.v1',
      JSON.stringify({
        56: [
          {
            chainId: 56,
            address: '0x1111111111111111111111111111111111111111',
            symbol: 'W',
            name: 'W Custom',
            decimals: 18,
            imported: true,
            importedAt: 1770000000000,
          },
        ],
      }),
    );
  });

  await page.goto('/');
  await connectMockWallet(page);
  await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();
  await page.locator('.token-button').first().click();

  const dialog = page.getByRole('dialog', { name: '选择支付代币' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.dialog-panel')).toHaveAttribute('tabindex', '-1');
  await expect(dialog.locator('.dialog-panel')).toBeFocused();
  await expect(dialog.getByLabel('搜索名称或合约地址')).not.toBeFocused();
  await expect(dialog.getByText('常用代币')).toBeVisible();
  await expect(dialog.getByRole('button', { name: '管理代币' })).toBeVisible();
  await expect(dialog.locator('.token-avatar-chain').first()).toBeVisible();
  const allTokensTab = dialog.getByRole('tab', { name: '全部代币' });
  const customTokensTab = dialog.getByRole('tab', { name: '自定义' });
  await expect(dialog.getByRole('tab', { name: '币对' })).toHaveCount(0);
  await expect(allTokensTab).toHaveAttribute('aria-selected', 'true');
  await expect(allTokensTab).toHaveCSS('font-size', '12px');
  await expect(customTokensTab).toHaveCSS('font-size', '11px');

  await dialog.getByLabel('搜索名称或合约地址').fill('BNCB');
  const bncbRow = dialog.locator('.token-row').filter({ hasText: 'BNCB' });
  await expect(bncbRow).toBeVisible();
  await expect(bncbRow.locator('.token-avatar img').first()).toHaveAttribute('src', '/assets/tokens/56/bncb.webp');
  await expect(bncbRow.locator('.token-avatar img').first()).toHaveJSProperty('naturalWidth', 96);
  await dialog.getByLabel('搜索名称或合约地址').fill('');

  await customTokensTab.click();
  await expect(customTokensTab).toHaveAttribute('aria-selected', 'true');
  await expect(customTokensTab).toHaveCSS('font-size', '12px');
  await expect(allTokensTab).toHaveCSS('font-size', '11px');
  await expect(dialog.locator('.token-list .token-row').filter({ hasText: 'W' })).toBeVisible();
  await expect(dialog.locator('.token-list .token-row').filter({ hasText: 'USDT' })).toHaveCount(0);
  await allTokensTab.click();

  await dialog.getByLabel('搜索名称或合约地址').fill('USDT');
  const usdtRow = dialog.locator('.token-row').filter({ hasText: 'USDT' });
  await expect(usdtRow).toBeVisible();
  await expect(usdtRow).toContainText('0x55d3...B3197955');
  await expect(usdtRow.locator('.token-balance')).toHaveText(/\d/);
  await expect(usdtRow.getByRole('button', { name: '复制合约地址' })).toBeVisible();
  await expect(dialog.locator('.token-row strong').filter({ hasText: /^BNB$/ })).toHaveCount(0);
  await usdtRow.click();

  await expect(page.locator('.token-button').first()).toContainText('USDT');

  await page.locator('.token-button').first().click();
  await dialog.getByLabel('搜索名称或合约地址').fill('custom');
  await expect(dialog.getByAltText('W', { exact: true })).toBeVisible();
  await expect(dialog.locator('.token-row').filter({ hasText: '自定义' })).toBeVisible();
  await expect(dialog.locator('.token-row').filter({ hasText: '0x1111...11111111' })).toContainText('W');

  await dialog.getByLabel('搜索名称或合约地址').fill('0x2222222222222222222222222222222222222222');
  await expect(dialog.getByText('CYS')).toBeVisible();
  await expect(dialog.getByText('未找到代币')).toHaveCount(0);
  await dialog.getByRole('button', { name: '导入' }).click();
  await expect(page.locator('.token-button').first()).toContainText('CYS');

  await page.locator('.token-button').first().click();
  await page.mouse.click(12, 12);
  await expect(dialog).toHaveCount(0);
});

test('token selector remains usable on mobile viewport', async ({ page }) => {
  await mockRouteFi(page);
  await installMockWallet(page);
  await page.setViewportSize({ width: 390, height: 740 });

  await page.goto('/');
  await page.locator('.token-button').first().click();

  const dialog = page.getByRole('dialog', { name: '选择支付代币' });
  await expect(dialog).toBeVisible();
  const search = dialog.getByLabel('搜索名称或合约地址');
  await expect(search).toBeVisible();
  await expect(dialog.locator('.dialog-panel')).toHaveAttribute('tabindex', '-1');
  await expect(search).not.toBeFocused();
  await expect(dialog.locator('.dialog-panel')).toBeFocused();
  const box = await dialog.boundingBox();
  expect(box?.width ?? 999).toBeLessThanOrEqual(390);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(700);
});
