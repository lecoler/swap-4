import { expect, test } from '@playwright/test';
import { mockRouteFi } from './mocks/routefi';

test('pancake-style token selector supports search, selected state, avatars, and import hint', async ({ page }) => {
  await mockRouteFi(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'routefi.customTokens.v1',
      JSON.stringify({
        56: [
          {
            chainId: 56,
            address: '0x1111111111111111111111111111111111111111',
            symbol: 'MOMO',
            name: 'Momo Custom',
            decimals: 18,
            imported: true,
          },
        ],
      }),
    );
  });

  await page.goto('/');
  await page.locator('.token-button').first().click();

  const dialog = page.getByRole('dialog', { name: '选择支付代币' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('搜索名称或合约地址')).toBeFocused();
  await expect(dialog.getByText('网络：BNB Chain')).toBeVisible();
  await expect(dialog.getByText('热门代币')).toBeVisible();
  await expect(dialog.getByText('已选择')).toBeVisible();
  await expect(dialog.locator('.token-avatar-chain').first()).toBeVisible();

  await dialog.getByLabel('搜索名称或合约地址').fill('USDT');
  await expect(dialog.locator('.token-row').filter({ hasText: 'USDT' })).toBeVisible();
  await expect(dialog.locator('.token-row strong').filter({ hasText: /^BNB$/ })).toHaveCount(0);
  await dialog.locator('.token-row').filter({ hasText: 'USDT' }).click();

  await expect(page.locator('.token-button').first()).toContainText('USDT');

  await page.locator('.token-button').first().click();
  await expect(dialog.getByText('已选择')).toBeVisible();
  await dialog.getByLabel('搜索名称或合约地址').fill('MOMO');
  await expect(dialog.getByAltText('MOMO')).toBeVisible();
  await expect(dialog.locator('.token-row').filter({ hasText: '自定义' })).toBeVisible();

  await dialog.getByLabel('搜索名称或合约地址').fill('0x2222222222222222222222222222222222222222');
  await expect(dialog.getByText('导入 0x2222...2222')).toBeVisible();

  await page.mouse.click(12, 12);
  await expect(dialog).toHaveCount(0);
});

test('token selector remains usable on mobile viewport', async ({ page }) => {
  await mockRouteFi(page);
  await page.setViewportSize({ width: 390, height: 740 });

  await page.goto('/');
  await page.locator('.token-button').first().click();

  const dialog = page.getByRole('dialog', { name: '选择支付代币' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('搜索名称或合约地址')).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box?.width ?? 999).toBeLessThanOrEqual(390);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(700);
});
