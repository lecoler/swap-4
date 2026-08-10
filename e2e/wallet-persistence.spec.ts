import { expect, test } from '@playwright/test';
import { connectMockWallet, installMockWallet } from './mocks/wallet';

test('authorized wallet restores after page reload', async ({ page }) => {
  await installMockWallet(page);

  await page.goto('/');
  await connectMockWallet(page);
  await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();

  await page.reload();

  await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();
});

test('mobile header keeps brand compact and shows compact connected wallet text', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installMockWallet(page);

  await page.goto('/');
  await connectMockWallet(page);

  await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();
  await expect(page.locator('.brand-name')).toBeHidden();
  await expect(page.locator('.wallet-action.connected .wallet-action-label-full')).toBeHidden();
  const mobileWalletLabel = page.locator('.wallet-action.connected .wallet-action-label-mobile');
  await expect(mobileWalletLabel).toBeVisible();
  await expect(mobileWalletLabel).toHaveText('...1111');
  expect(await mobileWalletLabel.evaluate((element) => {
    const style = getComputedStyle(element);
    return element.scrollWidth <= element.clientWidth + 1
      && style.overflow === 'visible'
      && style.textOverflow === 'clip';
  })).toBe(true);
  await expect(page.locator('.wallet-action.connected .wallet-action-icon')).toBeVisible();
  await expect(page.locator('.select-control-label-short')).toBeVisible();
  await expect(page.locator('.select-control-label-full')).toBeHidden();
  await expect
    .poll(async () =>
      page.locator('.topbar').evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= window.innerWidth && element.scrollWidth <= element.clientWidth + 1;
      }),
    )
    .toBe(true);
});
