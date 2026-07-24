import { expect, test, type Page } from '@playwright/test';
import { installMockWallet } from './mocks/wallet';

const settingsButtonName = /设置|Settings/;
const announcementButtonName = /公告|Announcements/;

async function openSettings(page: Page) {
  await installMockWallet(page);
  await page.goto('/');
  await page.getByRole('button', { name: settingsButtonName }).click();
  return page.getByRole('dialog', { name: settingsButtonName });
}

for (const viewport of [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 900 },
  { width: 1280, height: 900 },
]) {
  test(`critical controls stay aligned at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await installMockWallet(page);
    await page.goto('/');

    const announcementButton = page.getByRole('button', { name: announcementButtonName });
    await expect(announcementButton).toBeVisible();
    const bellMask = await announcementButton.evaluate((element) => {
      const style = getComputedStyle(element, '::before');
      return style.maskImage || style.webkitMaskImage;
    });
    expect(bellMask).not.toBe('none');

    await page.getByRole('button', { name: settingsButtonName }).click();
    const dialog = page.getByRole('dialog', { name: settingsButtonName });
    const panel = dialog.locator('.dialog-panel');
    await expect(panel).toBeVisible();
    await expect(dialog.locator('[aria-pressed="true"]').first()).toBeVisible();

    const [panelBox, closeBox, closeIconBox] = await Promise.all([
      panel.boundingBox(),
      dialog.getByRole('button', { name: /关闭|Close/ }).boundingBox(),
      dialog.locator('.close-icon').boundingBox(),
    ]);
    expect(panelBox).not.toBeNull();
    expect(closeBox).not.toBeNull();
    expect(closeIconBox).not.toBeNull();
    expect(panelBox!.x).toBeGreaterThanOrEqual(-1);
    expect(panelBox!.y).toBeGreaterThanOrEqual(-1);
    expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(viewport.height + 1);
    expect(Math.abs(
      closeBox!.x + closeBox!.width / 2 - (closeIconBox!.x + closeIconBox!.width / 2),
    )).toBeLessThanOrEqual(1);
    expect(Math.abs(
      closeBox!.y + closeBox!.height / 2 - (closeIconBox!.y + closeIconBox!.height / 2),
    )).toBeLessThanOrEqual(1);
    await expect(page.locator('body')).toHaveCSS('overflow', 'hidden');

    await dialog.getByRole('button', { name: /关闭|Close/ }).click();
    await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
  });
}

test('mobile settings visual contract remains stable', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });

  const dialog = await openSettings(page);

  await expect(dialog.locator('.dialog-panel')).toHaveScreenshot('settings-mobile-light.png', {
    animations: 'disabled',
  });
});
