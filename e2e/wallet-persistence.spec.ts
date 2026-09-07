import { expect, test } from '@playwright/test';
import { connectMockWallet, installMockWallet } from './mocks/wallet';

for (const rejectSwitchChain of [false, true]) {
  test(`first connection keeps the page network when wallet reveals Ethereum (rejected: ${rejectSwitchChain})`, async ({ page }) => {
    await installMockWallet(page, { connectChainId: 1, rejectSwitchChain });
    await page.goto('/');
    await expect(page.getByRole('button', { name: '选择网络', exact: true })).toContainText('BSC');
    await connectMockWallet(page);
    await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();
    if (rejectSwitchChain) {
      await expect(page.locator('.chain-pill.mismatch')).toBeVisible();
      await expect(page.locator('.swap-cta')).toBeDisabled();
      await expect(page.getByRole('dialog', { name: '选择网络' })).toBeVisible();
    } else {
      await expect(page.getByRole('button', { name: '选择网络', exact: true })).toContainText('BSC');
    }
    expect(await page.evaluate(() => (window as unknown as { ethereum: { chainId: string } }).ethereum.chainId))
      .toBe(rejectSwitchChain ? '0x1' : '0x38');
    expect(await page.evaluate(() => (window as unknown as { __wMockWalletTransactions: unknown[] }).__wMockWalletTransactions)).toEqual([]);
  });
}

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
