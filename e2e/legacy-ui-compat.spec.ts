import { createHash } from 'node:crypto';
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

async function seedTokenRanking(page: Page, description: string) {
  const version = '2026-09-06.e2e.1';
  const payload = JSON.stringify({
    schemaVersion: 2, chainId: 56, version, updatedAt: '2026-09-06T00:00:00Z',
    items: [{ address: '0x55d398326f99059ff775485246999027b3197955',
      logoUrl: '/data/token-icons/56/' + 'b'.repeat(64) + '.png', symbol: 'USDT',
      status: 'launched', descriptionI18n: { 'en-US': description }, visible: true }],
  });
  const hash = createHash('sha256').update(payload).digest('hex');
  const url = '/data/token-ranking/56.' + hash + '.json';
  const banners = JSON.stringify({ schemaVersion: 1, version,
    updatedAt: '2026-09-06T00:00:00Z', banners: [] });
  const bannerHash = createHash('sha256').update(banners).digest('hex');
  const bannerUrl = '/data/banners/' + bannerHash + '.json';
  await page.route('**/manifest.json', (route) => route.fulfill({ json: {
    schemaVersion: 2, revision: version, updatedAt: '2026-09-06T00:00:00Z',
    resources: { tokenLists: {}, tokenRankings: { '56': { version, hash, url } },
      banners: { version, hash: bannerHash, url: bannerUrl } },
  } }));
  await page.route('**' + bannerUrl, (route) => route.fulfill({ contentType: 'application/json', body: banners }));
  await page.route('**' + url, (route) => route.fulfill({ contentType: 'application/json', body: payload }));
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

    const [brandBox, themeButtonBox, switchButtonBox] = await Promise.all([
      page.locator('.brand-mark').boundingBox(),
      page.locator('.theme-mode-control-header').boundingBox(),
      page.locator('.switch-button').boundingBox(),
    ]);
    expect(brandBox).not.toBeNull();
    expect(themeButtonBox).not.toBeNull();
    expect(switchButtonBox).not.toBeNull();
    const expectedBrandSize = viewport.width <= 480 ? 32 : 36;
    expect(brandBox!.width).toBeCloseTo(expectedBrandSize, 1);
    expect(brandBox!.height).toBeCloseTo(expectedBrandSize, 1);
    expect(themeButtonBox!.width).toBeCloseTo(38, 1);
    expect(themeButtonBox!.height).toBeCloseTo(38, 1);
    expect(switchButtonBox!.width).toBeCloseTo(28, 1);
    expect(switchButtonBox!.height).toBeCloseTo(28, 1);
    await expect(page.locator('.theme-mode-control-icon')).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );

    await page.getByRole('button', { name: settingsButtonName }).click();
    const dialog = page.getByRole('dialog', { name: settingsButtonName });
    const panel = dialog.locator('.dialog-panel');
    const motionFrame = dialog.locator('.dialog-motion-frame');
    await expect(panel).toBeVisible();
    await expect(dialog.locator('[aria-pressed="true"]').first()).toBeVisible();

    // 可见只代表入场动画已开始；动画中的面板仍被外层裁剪，不能当成最终布局测量。
    await expect.poll(() => motionFrame.evaluate((element) => (
      element.getAnimations().every((animation) => animation.playState === 'finished')
    ))).toBe(true);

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
    if (viewport.width <= 640) {
      expect(panelBox!.x).toBeCloseTo(0, 1);
      expect(panelBox!.width).toBeCloseTo(viewport.width, 1);
      expect(panelBox!.y + panelBox!.height).toBeCloseTo(viewport.height, 1);
      await expect(motionFrame).toHaveCSS('animation-name', 'dialogHeightOpen');
      await expect(panel).toHaveCSS('animation-name', 'none');
    }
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

test('mobile centered dialogs and pointer focus states keep their intended shape', async ({ page }) => {
  const viewport = { width: 390, height: 844 };
  await page.setViewportSize(viewport);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await installMockWallet(page);
  await page.goto('/');

  await page.getByRole('button', { name: announcementButtonName }).click();
  const announcementBackdrop = page.locator('.dialog-backdrop-centered');
  const announcementPanel = announcementBackdrop.locator('.announcement-dialog');
  await expect(announcementPanel).toBeVisible();
  const [backdropBox, announcementBox] = await Promise.all([
    announcementBackdrop.boundingBox(),
    announcementPanel.boundingBox(),
  ]);
  expect(backdropBox).not.toBeNull();
  expect(announcementBox).not.toBeNull();
  expect(backdropBox!.x).toBeCloseTo(0, 1);
  expect(backdropBox!.y).toBeCloseTo(0, 1);
  expect(backdropBox!.width).toBeCloseTo(viewport.width, 1);
  expect(backdropBox!.height).toBeCloseTo(viewport.height, 1);
  expect(announcementBox!.x + announcementBox!.width / 2).toBeCloseTo(viewport.width / 2, 1);
  expect(announcementBox!.y + announcementBox!.height / 2).toBeCloseTo(viewport.height / 2, 1);
  await expect(announcementPanel).toHaveCSS('outline-style', 'none');
  const announcementTitleSpacing = await announcementPanel.locator('.dialog-title-group').evaluate((element) => ({
    gap: getComputedStyle(element).gap,
    barMarginRight: getComputedStyle(element, '::before').marginRight,
  }));
  expect(announcementTitleSpacing).toEqual({ gap: '0px', barMarginRight: '8px' });
  await announcementBackdrop.getByRole('button', { name: /关闭|Close/ }).click();

  const tokenButton = page.locator('.token-button').first();
  await tokenButton.click();
  const tokenDialog = page.locator('.token-dialog');
  await expect(tokenDialog).toBeVisible();
  await expect(tokenDialog).toHaveCSS('outline-style', 'none');
  await tokenDialog.locator('.dialog-close-button').click();
  await expect(tokenButton).toBeFocused();

  const tokenButtonStyle = await tokenButton.evaluate((element) => {
    const style = getComputedStyle(element);
    return { borderRadius: style.borderRadius, outlineStyle: style.outlineStyle };
  });
  await expect(page.locator('html')).toHaveClass(/pointer-input/);
  expect(tokenButtonStyle.outlineStyle).toBe('none');
  expect(Number.parseFloat(tokenButtonStyle.borderRadius)).toBeGreaterThan(0);

  await page.getByRole('button', { name: settingsButtonName }).click();
  const themeSwitch = page.getByRole('switch', { name: /深色模式|Dark mode/ });
  await themeSwitch.click();
  const themeSwitchStyle = await themeSwitch.evaluate((element) => {
    const style = getComputedStyle(element);
    return { borderRadius: style.borderRadius, outlineStyle: style.outlineStyle };
  });
  expect(themeSwitchStyle.outlineStyle).toBe('none');
  expect(Number.parseFloat(themeSwitchStyle.borderRadius)).toBeGreaterThan(0);
});

test('mobile settings visual contract remains stable', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });

  const dialog = await openSettings(page);

  await expect(dialog.locator('.gas-speed-control')).toHaveCSS('box-shadow', 'none');
  await expect(dialog.locator('.slippage-control')).toHaveCSS('box-shadow', 'none');
  await expect(dialog.locator('.dialog-panel')).toHaveScreenshot('settings-mobile-light.png', {
    animations: 'disabled',
  });
});

test('mobile header and token switch keep legacy-safe dark theme colors', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await installMockWallet(page);
  await page.goto('/');

  await page.locator('.theme-mode-control-header').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const styles = await page.evaluate(() => {
    const rootStyle = getComputedStyle(document.documentElement);
    const readStyle = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) throw new Error(`Missing critical control: ${selector}`);
      const style = getComputedStyle(element);
      return {
        backgroundColor: style.backgroundColor,
        boxShadow: style.boxShadow,
      };
    };
    return {
      brand: readStyle('.brand-mark'),
      themeIcon: readStyle('.theme-mode-control-icon'),
      switchButton: readStyle('.switch-button'),
      tokens: [
        rootStyle.getPropertyValue('--brand-mark-glow'),
        rootStyle.getPropertyValue('--theme-control-icon-bg'),
        rootStyle.getPropertyValue('--switch-control-glow'),
      ],
    };
  });

  expect(styles.themeIcon.backgroundColor).toBe('rgb(23, 36, 43)');
  expect(styles.brand.boxShadow).not.toBe('none');
  expect(styles.switchButton.boxShadow).not.toBe('none');
  expect(styles.tokens.every((value) => value.trim() && !value.includes('color-mix('))).toBe(true);
});

test('mobile network selector keeps the last networks reachable inside the dialog body', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 568 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await installMockWallet(page);
  await page.goto('/');

  await page.getByRole('button', { name: /选择网络|Select network/ }).click();
  const dialog = page.getByRole('dialog', { name: /选择网络|Select network/ });
  const body = dialog.locator('.network-selection-body');
  const lastNetwork = dialog.getByRole('button', { name: /Solana/ });

  await expect(dialog).toBeVisible();
  await expect(lastNetwork).not.toBeInViewport();
  const initialMetrics = await body.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }));
  expect(initialMetrics.clientHeight).toBeGreaterThan(0);
  expect(initialMetrics.scrollHeight).toBeGreaterThan(initialMetrics.clientHeight);

  await body.hover();
  await page.mouse.wheel(0, initialMetrics.scrollHeight);

  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(lastNetwork).toBeInViewport();
});

test('mobile token selector keeps long token lists scrollable inside the shared dialog body', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 568 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await installMockWallet(page);
  await page.goto('/');

  await page.locator('.token-button').first().click();
  const dialog = page.locator('.token-dialog');
  const body = dialog.locator('.dialog-body');
  await expect(dialog).toBeVisible();
  await expect.poll(() => body.evaluate((element) => (
    element.scrollHeight > element.clientHeight
  ))).toBe(true);

  const initialMetrics = await body.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    flexGrow: getComputedStyle(element).flexGrow,
    overflowY: getComputedStyle(element).overflowY,
  }));
  expect(initialMetrics.clientHeight).toBeGreaterThan(0);
  expect(initialMetrics.scrollHeight).toBeGreaterThan(initialMetrics.clientHeight);
  expect(initialMetrics.flexGrow).toBe('1');
  expect(initialMetrics.overflowY).toBe('auto');

  await body.hover();
  await page.mouse.wheel(0, initialMetrics.scrollHeight);
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
});

test('mobile token selector keeps one anchored shell while lazy views load and switch', async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 932 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await installMockWallet(page);

  let releaseSelector: () => void = () => undefined;
  let releaseManage: () => void = () => undefined;
  const selectorGate = new Promise<void>((resolve) => {
    releaseSelector = resolve;
  });
  const manageGate = new Promise<void>((resolve) => {
    releaseManage = resolve;
  });
  await page.route(/\/assets\/TokenSelector(?:WithBalances)?-[^/]+\.js$/, async (route) => {
    await selectorGate;
    await route.continue();
  });
  await page.route(/\/assets\/ManageTokensDialog-[^/]+\.js$/, async (route) => {
    await manageGate;
    await route.continue();
  });
  await page.goto('/');

  const selectorRequest = page.waitForRequest((request) => (
    /\/assets\/TokenSelector(?:WithBalances)?-[^/]+\.js$/.test(request.url())
  ));
  await page.locator('.token-button').first().click();
  await selectorRequest;

  const selectorDialog = page.getByRole('dialog', { name: /选择支付代币|Select pay token/ });
  const panel = selectorDialog.locator('.dialog-panel');
  const motionFrame = selectorDialog.locator('.dialog-motion-frame');
  await expect(panel).toBeVisible();
  await expect(selectorDialog.locator('.token-dialog-loading-state')).toBeVisible();
  await expect(panel).not.toHaveClass(/token-dialog-flow/);
  await expect(motionFrame).toHaveCSS('animation-name', 'dialogHeightOpen');
  await expect(panel).toHaveCSS('animation-name', 'none');
  await expect(panel).toHaveCSS('padding-top', '18px');
  const entryMetrics = await motionFrame.evaluate(async (element) => {
    const animation = element.getAnimations()[0];
    if (!animation) return null;
    animation.pause();
    animation.currentTime = 0;
    await new Promise(requestAnimationFrame);
    const panel = element.querySelector<HTMLElement>('.dialog-panel')!;
    const backdrop = element.parentElement!;
    const backdropRect = backdrop.getBoundingClientRect();
    const frameHeightAtStart = element.getBoundingClientRect().height;
    const panelRectAtStart = panel.getBoundingClientRect();
    const backdropAlignItems = getComputedStyle(backdrop).alignItems;
    const panelTransform = getComputedStyle(panel).transform;
    const targetHeight = getComputedStyle(backdrop).getPropertyValue('--dialog-target-height');
    animation.finish();
    await new Promise(requestAnimationFrame);
    const frameRectAtEnd = element.getBoundingClientRect();
    const panelRectAtEnd = panel.getBoundingClientRect();
    return {
      backdropAlignItems,
      backdropBottom: backdropRect.bottom,
      frameHeightAtEnd: frameRectAtEnd.height,
      frameHeightAtStart,
      panelBottomAtEnd: panelRectAtEnd.bottom,
      panelHeight: panelRectAtStart.height,
      panelTransform,
      targetHeight,
    };
  });
  expect(entryMetrics).not.toBeNull();
  expect(entryMetrics!.backdropAlignItems).toBe('flex-end');
  expect(entryMetrics!.targetHeight).toBe('792px');
  expect(entryMetrics!.frameHeightAtStart).toBeCloseTo(0, 0);
  expect(entryMetrics!.panelHeight).toBeCloseTo(792, 0);
  expect(entryMetrics!.panelTransform).toBe('none');
  expect(entryMetrics!.frameHeightAtEnd).toBeCloseTo(792, 0);
  expect(entryMetrics!.panelBottomAtEnd).toBeCloseTo(entryMetrics!.backdropBottom, 0);
  await panel.evaluate((element) => element.setAttribute('data-e2e-token-shell', 'stable'));
  await expect(page.locator('html')).toHaveClass(/dialog-open/);

  const selectorResponse = page.waitForResponse((response) => (
    /\/assets\/TokenSelector(?:WithBalances)?-[^/]+\.js$/.test(response.url())
  ));
  const manageRequest = page.waitForRequest((request) => (
    /\/assets\/ManageTokensDialog-[^/]+\.js$/.test(request.url())
  ));
  releaseSelector();
  await selectorResponse;
  await expect(selectorDialog.locator('.token-search')).toBeVisible();
  await expect(selectorDialog.locator('.token-search')).toBeInViewport();
  await manageRequest;

  const panelBox = await panel.boundingBox();
  const searchBox = await selectorDialog.locator('.token-search').boundingBox();
  expect(panelBox).not.toBeNull();
  expect(searchBox).not.toBeNull();
  expect(panelBox!.y).toBeGreaterThanOrEqual(-1);
  expect(searchBox!.y).toBeGreaterThanOrEqual(panelBox!.y);
  expect(searchBox!.y + searchBox!.height).toBeLessThanOrEqual(932);

  await selectorDialog.getByRole('button', { name: /管理代币|Manage Tokens/ }).click();
  const manageDialog = page.getByRole('dialog', { name: /管理代币|Manage Tokens/ });
  await expect(manageDialog.locator('.dialog-panel')).toHaveAttribute('data-e2e-token-shell', 'stable');
  await expect(manageDialog.locator('.token-dialog-loading-state')).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/dialog-open/);

  const manageResponse = page.waitForResponse((response) => (
    /\/assets\/ManageTokensDialog-[^/]+\.js$/.test(response.url())
  ));
  releaseManage();
  await manageResponse;
  await expect(manageDialog.getByText(/暂无自定义代币|No custom tokens yet/)).toBeVisible();
  await manageDialog.getByRole('button', { name: /返回选择代币|Back to token selector/ }).click();

  const returnedSelector = page.getByRole('dialog', { name: /选择支付代币|Select pay token/ });
  await expect(returnedSelector.locator('.dialog-panel')).toHaveAttribute('data-e2e-token-shell', 'stable');
  await expect(returnedSelector.locator('.token-search')).toBeInViewport();
  expect(await returnedSelector.locator('.dialog-body').evaluate((element) => element.scrollTop)).toBe(0);
  await expect(page.locator('html')).toHaveClass(/dialog-open/);
});

test('mobile topbar remains attached to the visual top while the page scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 568 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await installMockWallet(page);
  await page.goto('/');

  const topbar = page.locator('.topbar');
  await expect(topbar).toBeVisible();
  await expect(page.locator('.token-ranking-panel')).toBeVisible();
  const pageMetrics = await page.evaluate(() => ({
    clientHeight: document.documentElement.clientHeight,
    scrollHeight: document.documentElement.scrollHeight,
  }));
  expect(pageMetrics.scrollHeight).toBeGreaterThan(pageMetrics.clientHeight);
  await page.locator('.swap-panel').hover();
  await page.mouse.wheel(0, 900);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expect.poll(async () => (await topbar.boundingBox())?.y ?? Number.POSITIVE_INFINITY)
    .toBeLessThanOrEqual(1);
});

test('mobile dialogs keep their first frame and node stable during normal motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await installMockWallet(page);
  await seedTokenRanking(page, 'Delayed portal continuity details.');

  let releasePortal: () => void = () => undefined;
  const portalGate = new Promise<void>((resolve) => {
    releasePortal = resolve;
  });
  await page.route(/\/assets\/tooltip-portal-[^/]+\.js$/, async (route) => {
    await portalGate;
    await route.continue();
  });
  await page.goto('/');

  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const dialog = document.querySelector<HTMLElement>('.swap-settings-dialog')
        ?.closest<HTMLElement>('.dialog-backdrop');
      if (!dialog) return;
      document.documentElement.dataset.e2eInitialDialogViewport = JSON.stringify({
        height: dialog.style.getPropertyValue('--dialog-viewport-height'),
        left: dialog.style.getPropertyValue('--dialog-viewport-left'),
        targetHeight: dialog.style.getPropertyValue('--dialog-target-height'),
        top: dialog.style.getPropertyValue('--dialog-viewport-top'),
        width: dialog.style.getPropertyValue('--dialog-viewport-width'),
      });
      observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await page.getByRole('button', { name: settingsButtonName }).click();
  const settingsDialog = page.getByRole('dialog', { name: settingsButtonName });
  const settingsPanel = settingsDialog.locator('.dialog-panel');
  await expect(settingsPanel).toBeVisible();
  const initialViewport = await page.locator('html').getAttribute('data-e2e-initial-dialog-viewport');
  expect(JSON.parse(initialViewport ?? '{}')).toEqual({
    height: '844px',
    left: '0px',
    targetHeight: '600px',
    top: '0px',
    width: '390px',
  });
  const settingsMotionFrame = settingsDialog.locator('.dialog-motion-frame');
  await expect(settingsMotionFrame).toHaveCSS('animation-name', 'dialogHeightOpen');
  await expect(settingsPanel).toHaveCSS('animation-name', 'none');
  const animationDuration = await settingsMotionFrame.evaluate((element) => (
    Number.parseFloat(getComputedStyle(element).animationDuration) * 1000
  ));
  expect(animationDuration).toBeGreaterThanOrEqual(100);
  await settingsDialog.getByRole('button', { name: /关闭|Close/ }).click();

  const summary = page.locator('.token-ranking-summary').first();
  await expect(summary).toBeVisible({ timeout: 15_000 });
  const portalRequest = page.waitForRequest((request) => (
    /\/assets\/tooltip-portal-[^/]+\.js$/.test(request.url())
  ));
  await summary.click();
  await portalRequest;

  const detailsBackdrop = page.getByRole('dialog', { name: /USDT details|USDT 详情/ });
  await expect(detailsBackdrop).toBeVisible();
  const detailsPanel = detailsBackdrop.locator('.token-ranking-detail-dialog');
  await expect(detailsPanel).toHaveCSS('max-width', '100%');
  await expect(detailsPanel).toHaveCSS('width', '390px');
  await expect(detailsPanel).toHaveCSS('height', '278px');
  await expect(detailsPanel).toHaveCSS('max-height', '278px');
  const detailsMotionFrame = detailsBackdrop.locator('.dialog-motion-frame');
  await expect.poll(() => detailsMotionFrame.evaluate((element) => (
    element.getAnimations().every((animation) => animation.playState === 'finished')
  ))).toBe(true);
  const [infoCardBox, descriptionBox] = await Promise.all([
    detailsPanel.locator('.token-ranking-detail-info-card').boundingBox(),
    detailsPanel.locator('.token-ranking-description-panel').boundingBox(),
  ]);
  expect(infoCardBox).not.toBeNull();
  expect(descriptionBox).not.toBeNull();
  expect(infoCardBox!.height).toBeGreaterThanOrEqual(50);
  expect(infoCardBox!.height).toBeLessThanOrEqual(52);
  expect(descriptionBox!.y - (infoCardBox!.y + infoCardBox!.height)).toBeCloseTo(10, 0);
  await detailsBackdrop.evaluate((element) => element.setAttribute('data-e2e-dialog-instance', 'first'));
  expect(await detailsBackdrop.evaluate((element) => element.parentElement === document.body)).toBe(false);
  expect(await detailsBackdrop.evaluate((element) => element.closest('.token-ranking-panel') === null)).toBe(true);
  expect(await page.locator('.mobile-bottom-nav').evaluate((nav) => {
    const rect = nav.getBoundingClientRect();
    const topElement = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 2);
    return topElement !== nav && !nav.contains(topElement);
  })).toBe(true);

  const portalResponse = page.waitForResponse((response) => (
    /\/assets\/tooltip-portal-[^/]+\.js$/.test(response.url())
  ));
  releasePortal();
  await portalResponse;
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));

  await expect(detailsBackdrop).toHaveCount(1);
  await expect(detailsBackdrop).toBeVisible();
  await expect(detailsBackdrop).toHaveAttribute('data-e2e-dialog-instance', 'first');
  expect(await detailsBackdrop.evaluate((element) => element.parentElement === document.body)).toBe(false);

  await detailsBackdrop.getByRole('button', { name: /关闭|Close/ }).click();
  await summary.click();
  const nextDetailsBackdrop = page.getByRole('dialog', { name: /USDT details|USDT 详情/ });
  await expect.poll(() => nextDetailsBackdrop.evaluate((element) => (
    element.parentElement === document.body
  ))).toBe(true);
  await expect(nextDetailsBackdrop.locator('.token-ranking-detail-dialog')).toHaveCSS('width', '390px');
});

test('mobile lineup details expand by drag without exceeding the visual viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 568 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await installMockWallet(page);
  await seedTokenRanking(page, Array.from({ length: 48 }, (_, index) => (
    `Expandable lineup detail line ${index + 1}.`
  )).join('\n'));
  await page.goto('/');

  const summary = page.locator('.token-ranking-summary').first();
  await expect(summary).toBeVisible({ timeout: 15_000 });
  await summary.click();

  const detailsBackdrop = page.getByRole('dialog', { name: /USDT details|USDT 详情/ });
  const detailsPanel = detailsBackdrop.locator('.token-ranking-detail-dialog');
  const detailsBody = detailsBackdrop.locator('.dialog-body');
  await expect(detailsBackdrop).toHaveAttribute('data-dialog-drag-expand-ready', 'true');
  await expect(detailsBackdrop).toHaveAttribute('data-dialog-entry-complete', 'true');
  await expect.poll(() => detailsBackdrop.evaluate((element) => (
    element.style.getPropertyValue('--dialog-max-height')
  ))).toBe('560px');
  await expect(detailsPanel).toHaveCSS('height', '278px');
  await expect(detailsPanel).toHaveCSS('max-height', '560px');

  const bodyBox = await detailsBody.boundingBox();
  expect(bodyBox).not.toBeNull();
  const startY = bodyBox!.y + Math.max(24, bodyBox!.height - 24);
  await detailsBody.dispatchEvent('pointerdown', {
    bubbles: true,
    button: 0,
    clientX: 195,
    clientY: startY,
    isPrimary: true,
    pointerId: 1,
    pointerType: 'touch',
  });
  await detailsBody.dispatchEvent('pointermove', {
    bubbles: true,
    button: 0,
    clientX: 195,
    clientY: 0,
    isPrimary: true,
    pointerId: 1,
    pointerType: 'touch',
  });
  await detailsBody.dispatchEvent('pointerup', {
    bubbles: true,
    button: 0,
    clientX: 195,
    clientY: 0,
    isPrimary: true,
    pointerId: 1,
    pointerType: 'touch',
  });

  await expect(detailsBackdrop).toHaveAttribute('data-dialog-expanded', 'true');
  await expect(detailsPanel).toHaveCSS('height', '560px');
  const panelBox = await detailsPanel.boundingBox();
  expect(panelBox).not.toBeNull();
  expect(panelBox!.height).toBeLessThanOrEqual(560);
  expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(568);
});

test('mobile lineup details remain usable when the optional portal chunk fails', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await installMockWallet(page);
  await seedTokenRanking(page, 'Portal failure fallback details.');
  await page.route(/\/assets\/tooltip-portal-[^/]+\.js$/, (route) => route.abort());
  await page.goto('/');

  const summary = page.locator('.token-ranking-summary').first();
  await expect(summary).toBeVisible({ timeout: 15_000 });
  const card = page.locator('.token-ranking-card').first();
  const [cardBox, summaryBox] = await Promise.all([card.boundingBox(), summary.boundingBox()]);
  expect(cardBox).not.toBeNull();
  expect(summaryBox).not.toBeNull();
  expect(Math.abs(summaryBox!.width - cardBox!.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(summaryBox!.height - cardBox!.height)).toBeLessThanOrEqual(2);
  const portalFailure = page.waitForEvent('requestfailed', {
    predicate: (request) => /\/assets\/tooltip-portal-[^/]+\.js$/.test(request.url()),
  });
  await page.mouse.click(cardBox!.x + cardBox!.width / 2, cardBox!.y + cardBox!.height / 2);
  await portalFailure;

  const details = page.locator('.token-ranking-detail-dialog');
  await expect(details).toBeVisible();
  await expect(details.locator('.token-ranking-description-panel')).toBeVisible();
});

test('loads the flex-gap fallback only when the layout capability probe fails', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 568 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const scrollHeight = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight');
    if (!scrollHeight?.get) return;
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get() {
        if (this.style.gap === '1px' && this.children.length === 2) return 2;
        return scrollHeight.get!.call(this) as number;
      },
    });
  });
  await installMockWallet(page);
  await page.goto('/');

  await expect(page.locator('html')).toHaveClass(/no-flex-gap/);
  const fallbackStylesheet = page.locator(
    'link[href^="/assets/flex-gap-fallback-"][href$=".css"]',
  );
  await expect(fallbackStylesheet).toHaveCount(1);
  await expect(fallbackStylesheet).toHaveAttribute(
    'href',
    /^\/assets\/flex-gap-fallback-[0-9a-f]{12}\.css$/,
  );
  await expect(page.locator('.top-actions > *').nth(1)).toHaveCSS('margin-left', '4px');
  await expect(page.locator('.mobile-bottom-nav-item').first().locator(':scope > *').nth(1))
    .toHaveCSS('margin-top', '1px');

  await page.locator('.token-button').first().click();
  const dialog = page.locator('.token-dialog');
  const header = dialog.locator('.dialog-header');
  const body = dialog.locator('.dialog-body');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.token-row').first()).toBeVisible();

  const initialMetrics = await dialog.evaluate((root) => {
    const panelElement = root as HTMLElement;
    const bodyElement = root.querySelector<HTMLElement>('.dialog-body')!;
    const panelRect = panelElement.getBoundingClientRect();
    const bodyRect = bodyElement.getBoundingClientRect();
    const panelStyle = getComputedStyle(panelElement);
    const style = getComputedStyle(bodyElement);
    return {
      bodyClientHeight: bodyElement.clientHeight,
      bodyScrollHeight: bodyElement.scrollHeight,
      bodyBottom: bodyRect.bottom,
      flexBasis: style.flexBasis,
      flexGrow: style.flexGrow,
      frameHeight: panelElement.parentElement!.getBoundingClientRect().height,
      panelBottom: panelRect.bottom,
      panelHeight: panelRect.height,
      panelPaddingBottom: Number.parseFloat(panelStyle.paddingBottom),
    };
  });
  expect(initialMetrics.bodyClientHeight).toBeGreaterThan(0);
  expect(initialMetrics.bodyScrollHeight).toBeGreaterThan(initialMetrics.bodyClientHeight);
  expect(initialMetrics.flexBasis).toBe('auto');
  expect(initialMetrics.flexGrow).toBe('1');
  expect(initialMetrics.frameHeight).toBeCloseTo(482, 0);
  expect(initialMetrics.panelHeight).toBeCloseTo(482, 0);
  expect(initialMetrics.panelBottom).toBeCloseTo(568, 0);
  expect(initialMetrics.panelBottom - initialMetrics.bodyBottom)
    .toBeLessThanOrEqual(initialMetrics.panelPaddingBottom + 2);

  const headerTop = (await header.boundingBox())?.y;
  await body.hover();
  await page.mouse.wheel(0, initialMetrics.bodyScrollHeight);
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect((await header.boundingBox())?.y).toBeCloseTo(headerTop ?? 0, 1);
});
