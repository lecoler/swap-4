import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { applyTheme, getStoredTheme, resolveTheme, storeTheme } from '../../src/shared/theme/theme';

function readGlobalCss() {
  return [
    'src/styles/index.css',
    'src/styles/tokens.css',
    'src/styles/base.css',
    'src/styles/primitives.css',
    'src/styles/components.css',
    'src/styles/dialog-extras.css',
    'src/styles/utilities.css',
    'src/shared/components/swap/swap-trade-details.css',
    'src/shared/components/tooltip.css',
    'src/ecosystems/evm/components/quote-details.css',
  ]
    .map((file) => readFileSync(resolve(process.cwd(), file), 'utf8'))
    .join('\n');
}

function readStyle(file: string) {
  return readFileSync(resolve(process.cwd(), 'src/styles', file), 'utf8');
}

describe('theme', () => {
  it('normalizes stored theme mode', () => {
    const storage = { getItem: vi.fn(() => 'unexpected') };
    expect(getStoredTheme(storage)).toBe('light');
  });

  it('stores theme mode and resolves explicit theme', () => {
    const storage = { setItem: vi.fn() };
    storeTheme('dark', storage);
    expect(storage.setItem).toHaveBeenCalledWith('w.userPreferences.v2', expect.stringContaining('"theme":"dark"'));
    expect(resolveTheme('dark')).toBe('dark');
    expect(resolveTheme('light')).toBe('light');
  });

  it('applies resolved theme to document root', () => {
    const root = document.createElement('html');
    applyTheme('light', root);
    expect(root.dataset.theme).toBe('light');
    expect(root.dataset.themeMode).toBe('light');
  });

  it('defines the technology color and motion tokens', () => {
    const css = readGlobalCss();
    expect(css).toContain('--accent: #14c8a8');
    expect(css).toContain('--tech-blue: #2f80ff');
    expect(css).toContain("--overlay: rgba(0, 0, 0, 0.62)");
    expect(css).toContain('@keyframes dialogFadeIn');
    expect(css).toContain('@keyframes sheetSlideUp');
    expect(css).toContain('--motion-normal: 200ms ease');
  });

  it('scopes DEX type icons to 16px without changing the global asset icon size', () => {
    const css = readGlobalCss();
    const dexTypeIconBlock = css.match(/\.dex-type-icon\s*{[^}]*}/)?.[0] ?? '';
    expect(css).toMatch(/\.asset-icon\s*{[\s\S]*?height:\s*24px;[\s\S]*?width:\s*24px;[\s\S]*?}/);
    expect(dexTypeIconBlock).toContain('height: 16px;');
    expect(dexTypeIconBlock).toContain('width: 16px;');
  });

  it('shows the full brand mark without cropping the logo image', () => {
    const css = readStyle('components.css');
    const brandMarkRule = css.match(/\.brand-mark\s*{[^}]+}/)?.[0] ?? '';

    expect(brandMarkRule).toContain('object-fit: contain');
    expect(brandMarkRule).not.toContain('object-fit: cover');
  });

  it('keeps the original functional loading animations when reduced motion is enabled', () => {
    const css = readStyle('components.css');
    const reducedMotionBlock = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    const tokenRankingCss = readFileSync(
      resolve(process.cwd(), 'src/shared/token-ranking/token-ranking.css'),
      'utf8',
    );
    const transactionRecordsCss = readFileSync(
      resolve(process.cwd(), 'src/shared/transaction-records/transaction-records.css'),
      'utf8',
    );

    expect(css).not.toContain('mLoaderReducedPulse');
    expect(reducedMotionBlock).toMatch(/\.swap-banner-sheen\s*{[^}]*animation:\s*bannerShimmer 2\.6s/);
    expect(reducedMotionBlock).toMatch(/\.m-loader-pulse,[\s\S]*?animation:\s*mLoaderRace 1\.7s/);
    expect(reducedMotionBlock).toMatch(/\.m-loader-dot\s*{[^}]*animation:\s*mLoaderDot 1\.7s/);
    expect(reducedMotionBlock).toMatch(/\.brand-loader-meter::before\s*{[^}]*animation:\s*mLoaderMeter 1\.7s/);
    expect(reducedMotionBlock).not.toContain('.token-ranking-refresh-button');
    expect(reducedMotionBlock).not.toContain('.transaction-records-metric-skeleton');
    expect(tokenRankingCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.token-ranking-refresh-button\.is-loading[^}]*animation:\s*spin/);
    expect(tokenRankingCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.token-ranking-skeleton span\s*{[^}]*animation:\s*tokenRankingPulse 1\.35s/);
    expect(transactionRecordsCss).toContain('@keyframes transactionRecordsPulse');
    expect(transactionRecordsCss).not.toContain('tokenRankingPulse');
    expect(transactionRecordsCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.transaction-records-metric-skeleton,[\s\S]*?animation:\s*transactionRecordsPulse 1\.4s/);
  });

  it('draws the amount quote spinner on a fixed real element for legacy WebViews', () => {
    const css = readStyle('components.css');
    const spinnerRule = css.match(/\.input-spinner\s*{[^}]+}/)?.[0] ?? '';
    const reducedMotionBlock = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));

    expect(spinnerRule).toContain('animation: spin var(--loading-spin-duration) linear infinite;');
    expect(spinnerRule).toContain('border: 2px solid var(--line);');
    expect(spinnerRule).toContain('border-radius: 999px;');
    expect(spinnerRule).toContain('border-top-color: var(--accent);');
    expect(spinnerRule).toContain('box-sizing: border-box;');
    expect(spinnerRule).toContain('height: 14px;');
    expect(spinnerRule).toContain('width: 14px;');
    expect(css).not.toContain('.input-spinner::before');
    expect(reducedMotionBlock).toMatch(/\.input-spinner,[\s\S]*?animation-duration:\s*var\(--loading-spin-duration\)/);
  });

  it('keeps the price refresh ring cycling after its first interval', () => {
    const css = readFileSync(
      resolve(process.cwd(), 'src/shared/components/swap/swap-trade-details.css'),
      'utf8',
    );
    const progressRule = [...css.matchAll(/\.price-refresh-progress-bar\s*{[^}]+}/g)]
      .map(([rule]) => rule)
      .find((rule) => rule.includes('animation:')) ?? '';

    expect(progressRule).toContain(
      'animation: price-refresh-countdown var(--price-refresh-duration, 15000ms) linear infinite;',
    );
  });

  it('draws the connected-wallet busy ring on a fixed real element for legacy WebViews', () => {
    const css = readStyle('components.css');
    const spinnerRule = css.match(/\.amount-wallet-action-spinner\s*{[^}]+}/)?.[0] ?? '';
    const reducedMotionBlock = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));

    expect(spinnerRule).toContain('animation: spin var(--loading-spin-duration) linear infinite;');
    expect(spinnerRule).toContain('border-radius: 999px;');
    expect(spinnerRule).toContain('box-sizing: border-box;');
    expect(spinnerRule).toContain('height: 22px;');
    expect(spinnerRule).toContain('width: 22px;');
    expect(css).not.toContain('.amount-wallet-action.busy::after');
    expect(reducedMotionBlock).toMatch(
      /\.amount-wallet-action-spinner,[\s\S]*?animation-duration:\s*var\(--loading-spin-duration\)/,
    );
  });

  it('centers the branded runtime loader against the viewport', () => {
    const css = readStyle('components.css');
    const loaderRule = css.match(/\.network-pending-runtime-loader\s*{[^}]+}/)?.[0] ?? '';

    expect(loaderRule).toContain('position: fixed;');
    expect(loaderRule).toContain('left: 50%;');
    expect(loaderRule).toContain('top: 50%;');
    expect(loaderRule).toContain('transform: translate(-50%, -50%);');
  });

  it('lets compact mobile select menus expand to the full option width', () => {
    const css = readStyle('components.css');
    const menuRule = css.match(/\.select-control-menu\s*{[^}]+}/)?.[0] ?? '';

    expect(menuRule).toContain('min-width: 100%;');
    expect(menuRule).toContain('width: max-content;');
  });

  it('visually disables swap actions while preserving loading feedback', () => {
    const css = readStyle('components.css');
    const disabledRule = css.match(/\.swap-cta:disabled\s*{[^}]+}/)?.[0] ?? '';
    const loadingRule = css.match(/\.swap-cta\.app-button-loading:disabled\s*{[^}]+}/)?.[0] ?? '';
    const spinnerRule = css.match(/\.swap-cta\.app-button-loading:disabled \.loading-inline\s*{[^}]+}/)?.[0] ?? '';

    expect(disabledRule).toContain('background: var(--line);');
    expect(disabledRule).toContain('color: var(--muted);');
    expect(disabledRule).toContain('cursor: not-allowed;');
    expect(disabledRule).toContain('box-shadow: none;');
    expect(loadingRule).toContain('cursor: wait;');
    expect(spinnerRule).toContain('border-color: var(--panel);');
    expect(spinnerRule).toContain('border-top-color: var(--accent);');
  });

  it('keeps one fixed CTA stage and uses compositor-friendly approval layout motion', () => {
    const css = readFileSync(
      resolve(__dirname, '../../src/ecosystems/evm/features/swap/components/swap-actions.css'),
      'utf8',
    );
    const stageRule = css.match(/\.swap-cta-stage\s*{[^}]+}/)?.[0] ?? '';
    const childRule = css.match(/\.swap-cta-stage > \.swap-cta,[\s\S]*?\.swap-cta-stage > \.swap-separated-actions\s*{[^}]+}/)?.[0] ?? '';
    const reducedMotionBlock = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));

    expect(stageRule).toContain('min-height: 60px;');
    expect(stageRule).toContain('position: relative;');
    expect(childRule).toContain('animation: swapCtaLayoutEnter 180ms ease-out both;');
    expect(css).toMatch(/@keyframes swapCtaLayoutEnter\s*{[\s\S]*?opacity:[\s\S]*?transform:/);
    expect(reducedMotionBlock).toMatch(/\.swap-cta-stage > \.swap-cta,[\s\S]*?animation:\s*none;/);
  });

  it('defines a compact themed header action without depending on dialog styles', () => {
    const componentsCss = readStyle('components.css');
    const dialogExtrasCss = readStyle('dialog-extras.css');
    const headerThemeRule = componentsCss.match(/\.button\.theme-mode-control-header\s*{[^}]+}/)?.[0] ?? '';
    const headerThemeIconRule = componentsCss.match(/\.theme-mode-control-icon\s*{[^}]+}/)?.[0] ?? '';

    expect(headerThemeRule).toContain('height: 38px;');
    expect(headerThemeRule).toContain('width: 38px;');
    expect(headerThemeRule).toContain('color: var(--accent-strong);');
    expect(headerThemeIconRule).toContain('border-radius: 999px;');
    expect(headerThemeIconRule).toContain('background: var(--theme-control-icon-bg);');
    expect(headerThemeIconRule).not.toContain('color-mix(');
    expect(componentsCss).toMatch(/\.theme-mode-control-moon\s*{[^}]*color:\s*#ffd132;/s);
    expect(componentsCss).toMatch(/\.theme-mode-control-sun\s*{[^}]*color:\s*var\(--warn\);/s);
    expect(componentsCss).toContain('.theme-mode-control-header:focus-visible');
    expect(dialogExtrasCss).not.toContain('.theme-mode-control-header');
  });

  it('keeps critical settings states visible through semantic attributes on legacy engines', () => {
    const css = readStyle('dialog-extras.css');

    expect(css).toMatch(/\.theme-switch\s*\{[^}]*background:\s*var\(--line\);/s);
    expect(css).toMatch(/\.theme-switch-thumb\s*\{[^}]*background:\s*#ffffff;[^}]*border:\s*1px solid rgba/s);
    expect(css).toMatch(/\.theme-switch\[aria-checked='true'\] \.theme-switch-thumb,[^}]*transform:\s*translateX\(26px\);/s);
    expect(css).toMatch(/\.setting-switch\s*\{[^}]*background:\s*var\(--line\);/s);
    expect(css).toMatch(/\.setting-switch\[aria-checked='true'\],[^}]*background:\s*var\(--accent\);/s);
    expect(css).toMatch(/\.setting-switch-thumb\s*\{[^}]*background:\s*#ffffff;[^}]*border:\s*1px solid rgba/s);
    expect(css).toMatch(/\.gas-speed-control,[\s\S]*?\.slippage-control\s*\{[^}]*background:\s*var\(--control-bg\);[^}]*background:\s*linear-gradient/s);
    expect(css).toMatch(/\.gas-speed-control,[\s\S]*?\.slippage-control\s*\{[^}]*box-shadow:\s*none;/s);
    expect(css).toMatch(/\.gas-speed-option\[aria-pressed='true'\],[\s\S]*?\.slippage-custom\.active\s*\{[^}]*background:\s*var\(--control-bg-strong\);[^}]*box-shadow:\s*inset 0 0 0 2px var\(--accent\);/s);
  });

  it('uses prefixed and token-based fallbacks for other critical mobile controls', () => {
    const componentsCss = readStyle('components.css');
    const liquidityCss = readFileSync(
      resolve(process.cwd(), 'src/ecosystems/evm/features/liquidity/liquidity.css'),
      'utf8',
    );

    expect(componentsCss).toMatch(/\.announcement-bell-button::before\s*\{[^}]*mask:[^}]*-webkit-mask:/s);
    expect(componentsCss).not.toContain('.network-item.selected');
    expect(componentsCss).toMatch(/\.network-kind-item\.selected\s*\{[^}]*background:\s*var\(--accent-soft\);[^}]*border-color:\s*var\(--accent\);/s);
    expect(liquidityCss).toMatch(/\.v3-add-mode-switch button\.active\s*\{[^}]*background:\s*var\(--accent-soft\);[^}]*border-color:\s*var\(--accent\);/s);
    expect(liquidityCss).toMatch(/\.liquidity-remove-shortcuts button\.active\s*\{[^}]*background:\s*var\(--accent\);/s);
  });

  it('places the recipient copy action directly after the compact address', () => {
    const css = readStyle('dialog-extras.css');
    const recipientRule = css.match(/\.tx-recipient-line\s*\{[^}]+}/)?.[0] ?? '';

    expect(recipientRule).toContain('display: flex;');
    expect(recipientRule).toContain('gap: 6px;');
    expect(recipientRule).toContain('justify-content: flex-start;');
    expect(recipientRule).not.toContain('grid-template-columns');
  });

  it('colors the token ranking icon according to its expanded state', () => {
    const componentsCss = readStyle('components.css');

    expect(componentsCss).toMatch(/\.swap-tool-icon-ranking\s*{[^}]*color:\s*var\(--legacy-mix-muted-82-text-18\)/s);
    expect(componentsCss).toMatch(
      /\.panel-action-button\[aria-pressed='true'\] \.swap-tool-icon-ranking\s*{[^}]*color:\s*var\(--accent-strong\);/s,
    );
  });

  it('defines route hop arrow and badge styles', () => {
    const css = readGlobalCss();
    expect(css).toContain('.route-hop-arrow-svg');
    expect(css).toContain('.route-hop-badge');
    expect(css).toContain('stroke-linecap: round');
  });

  it('contains long submit errors such as unbroken calldata', () => {
    const css = readStyle('components.css');
    const submitErrorRule = css.match(/\.swap-submit-error\s*{[^}]+}/)?.[0] ?? '';

    expect(submitErrorRule).toContain('max-width: 100%;');
    expect(submitErrorRule).toContain('min-width: 0;');
    expect(submitErrorRule).toContain('overflow: hidden;');
    expect(submitErrorRule).toContain('overflow-wrap: break-word;');
    expect(submitErrorRule).toContain('white-space: pre-wrap;');
    expect(submitErrorRule).toContain('word-break: break-word;');
  });

  it('keeps multi-hop routes compact, single-line, and locally scrollable', () => {
    const componentsCss = readStyle('components.css');
    const tradeDetailsCss = readFileSync(
      resolve(process.cwd(), 'src/shared/components/swap/swap-trade-details.css'),
      'utf8',
    );
    const routePathBlock = componentsCss.match(/\.route-path-with-hops\s*{[^}]*}/)?.[0] ?? '';
    const routeHopBlock = componentsCss.match(/\.route-hop\s*{[^}]*}/)?.[0] ?? '';
    const routeArrowBlock = componentsCss.match(/\.route-hop-arrow-svg\s*{[^}]*}/)?.[0] ?? '';
    const routeRowBlock = tradeDetailsCss.match(/\.detail-route-row\s*{[^}]*}/)?.[0] ?? '';
    const routeValueBlock = tradeDetailsCss.match(/\.detail-route-value\s*{[^}]*}/)?.[0] ?? '';
    const routeViewportBlock = tradeDetailsCss.match(/\.route-path-viewport\s*{[^}]*}/)?.[0] ?? '';
    const viewportPathBlock = tradeDetailsCss.match(/\.route-path-viewport > \.route-path\s*{[^}]*}/)?.[0] ?? '';
    const viewportSegmentBlock = tradeDetailsCss.match(/\.route-path-viewport > \.route-path > span\s*{[^}]*}/)?.[0] ?? '';

    expect(routePathBlock).toContain('flex-wrap: nowrap;');
    expect(routePathBlock).toContain('gap: 3px;');
    expect(routeHopBlock).toContain('min-width: 42px;');
    expect(routeArrowBlock).toContain('width: 40px;');
    expect(routeRowBlock).toContain('flex-wrap: nowrap;');
    expect(routeValueBlock).toContain('flex-wrap: nowrap;');
    expect(routeValueBlock).toContain('gap: 4px;');
    expect(routeViewportBlock).toContain('overflow-x: auto;');
    expect(routeViewportBlock).toContain('justify-content: flex-start;');
    expect(routeViewportBlock).toContain('touch-action: pan-x;');
    expect(viewportPathBlock).toContain('display: inline-flex;');
    expect(viewportPathBlock).toContain('flex-wrap: nowrap;');
    expect(viewportPathBlock).toContain('white-space: nowrap;');
    expect(viewportPathBlock).toContain('width: max-content;');
    expect(viewportPathBlock).toContain('margin-left: auto;');
    expect(viewportSegmentBlock).toContain('align-items: center;');
    expect(viewportSegmentBlock).toContain('display: inline-flex;');
    expect(viewportSegmentBlock).toContain('white-space: nowrap;');
    expect(componentsCss).toMatch(/@media \(max-width: 640px\)[\s\S]*?\.route-hop\s*{[\s\S]*?min-width:\s*34px;/);
    expect(componentsCss).toMatch(/@media \(max-width: 640px\)[\s\S]*?\.route-hop-arrow-svg\s*{[\s\S]*?width:\s*32px;/);
  });

  it('floats the route DEX icon above the arrow without a background plate', () => {
    const css = readGlobalCss();
    const routeHopBadgeBlock = css.match(/\.route-hop-badge\s*{[^}]*}/)?.[0] ?? '';
    expect(css).toMatch(/\.route-hop\s*{[\s\S]*?align-items:\s*center;[\s\S]*?display:\s*inline-flex;[\s\S]*?position:\s*relative;[\s\S]*?}/);
    expect(css).toMatch(/\.route-hop-badge\s*{[\s\S]*?left:\s*40%;[\s\S]*?position:\s*absolute;[\s\S]*?top:\s*6%;[\s\S]*?transform:\s*translate\(-50%, -50%\);[\s\S]*?}/);
    expect(routeHopBadgeBlock).not.toMatch(/background(?:-color)?:/);
    expect(routeHopBadgeBlock).not.toContain('box-shadow');
  });

  it('renders the route details trigger as an icon-only button', () => {
    const css = readGlobalCss();
    const routeDetailsButtonBlock = css.match(/\.route-details-button\s*{[^}]*}/)?.[0] ?? '';
    expect(routeDetailsButtonBlock).toContain('background: transparent;');
    expect(routeDetailsButtonBlock).toContain('border: 0;');
    expect(routeDetailsButtonBlock).toContain('color: var(--muted);');
    expect(routeDetailsButtonBlock).toContain('height: 20px;');
    expect(routeDetailsButtonBlock).toContain('padding: 0;');
    expect(routeDetailsButtonBlock).toContain('width: 20px;');
    expect(routeDetailsButtonBlock).not.toContain('color-mix');
  });

  it('renders Solana route token symbols as plain text', () => {
    const tradeDetailsCss = readFileSync(
      resolve(process.cwd(), 'src/shared/components/swap/swap-trade-details.css'),
      'utf8',
    );
    const dialogExtrasCss = readStyle('dialog-extras.css');
    const solanaRouteTokenBlock = tradeDetailsCss.match(/\.solana-route-token\s*{[^}]*}/)?.[0] ?? '';
    const solanaRoutePathBlock = tradeDetailsCss.match(/\.solana-route-path\s*{[^}]*}/)?.[0] ?? '';
    const solanaDetailRouteBlock = tradeDetailsCss.match(/\.solana-detail-route-value\s*{[^}]*}/)?.[0] ?? '';
    const solanaArrowBlock = dialogExtrasCss.match(/\.solana-route-arrow-icon\s*{[^}]*}/)?.[0] ?? '';

    expect(solanaRouteTokenBlock).toContain('display: inline;');
    expect(solanaRouteTokenBlock).not.toMatch(/background(?:-color)?:/);
    expect(solanaRouteTokenBlock).not.toContain('border:');
    expect(solanaRouteTokenBlock).not.toContain('padding:');
    expect(solanaRoutePathBlock).toContain('flex-wrap: nowrap;');
    expect(solanaRoutePathBlock).toContain('gap: 3px;');
    expect(solanaRoutePathBlock).toContain('justify-content: flex-start;');
    expect(solanaDetailRouteBlock).toContain('justify-content: flex-end;');
    expect(solanaArrowBlock).toContain('stroke-linecap: round;');
  });

  it('keeps mobile transaction toasts anchored without viewport-height stretching', () => {
    const dialogExtrasCss = readStyle('dialog-extras.css');
    const componentsCss = readStyle('components.css');
    const mobileToastCss = dialogExtrasCss.slice(dialogExtrasCss.indexOf('@media (max-width: 640px)'));

    expect(componentsCss).not.toContain('.tx-toast-region');
    expect(mobileToastCss).toContain('.tx-toast-region');
    expect(mobileToastCss).toContain('bottom: calc(14px + env(safe-area-inset-bottom));');
    expect(mobileToastCss).toContain('top: auto;');
    expect(mobileToastCss).toContain('width: min(340px, calc(100vw - 24px));');
  });
});
