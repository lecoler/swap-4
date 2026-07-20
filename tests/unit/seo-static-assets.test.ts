import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

function readPngHeader(path: string) {
  const png = readFileSync(path);
  return {
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    colorType: png[25],
  };
}

function paethPredictor(left: number, above: number, upperLeft: number): number {
  const prediction = left + above - upperLeft;
  const leftDistance = Math.abs(prediction - left);
  const aboveDistance = Math.abs(prediction - above);
  const upperLeftDistance = Math.abs(prediction - upperLeft);
  if (leftDistance <= aboveDistance && leftDistance <= upperLeftDistance) return left;
  if (aboveDistance <= upperLeftDistance) return above;
  return upperLeft;
}

function readPngAlphaBounds(path: string, threshold = 240) {
  const png = readFileSync(path);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const idatChunks: Buffer[] = [];
  let offset = 8;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') idatChunks.push(png.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
    if (type === 'IEND') break;
  }

  const source = inflateSync(Buffer.concat(idatChunks));
  const stride = width * 4;
  const pixels = Buffer.alloc(stride * height);
  let sourceOffset = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = source[sourceOffset];
    sourceOffset += 1;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= 4 ? pixels[y * stride + x - 4] : 0;
      const above = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const upperLeft = x >= 4 && y > 0 ? pixels[(y - 1) * stride + x - 4] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      if (filter === 2) predictor = above;
      if (filter === 3) predictor = Math.floor((left + above) / 2);
      if (filter === 4) predictor = paethPredictor(left, above, upperLeft);
      pixels[y * stride + x] = (source[sourceOffset] + predictor) & 0xff;
      sourceOffset += 1;
    }
  }

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[y * stride + x * 4 + 3] < threshold) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return { width: maxX - minX + 1, height: maxY - minY + 1 };
}

describe('domain-neutral SEO static assets', () => {
  it('allows crawling without declaring a host-bound sitemap', () => {
    const robotsPath = resolve(process.cwd(), 'public/robots.txt');
    expect(existsSync(robotsPath)).toBe(true);

    const robots = readFileSync(robotsPath, 'utf8');

    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Allow: /');
    expect(robots).not.toMatch(/^\s*Sitemap:/im);
  });

  it('does not ship a sitemap with an unknown canonical host', () => {
    expect(existsSync(resolve(process.cwd(), 'public/sitemap.xml'))).toBe(false);
  });

  it('ships renamed production navigation and swap tool icons', () => {
    for (const icon of [
      'chart.svg',
      'token-ranking.svg',
      'nav-swap.svg',
      'nav-liquidity.svg',
      'nav-transactions.svg',
    ]) {
      expect(existsSync(resolve(process.cwd(), 'public/assets/icons', icon))).toBe(true);
    }

    const rankingIcon = readFileSync(resolve(process.cwd(), 'public/assets/icons/token-ranking.svg'), 'utf8');
    expect(rankingIcon.match(/<path\b/g)).toHaveLength(1);
    expect(rankingIcon).not.toContain('M515.2256 508.8768m-460.8 0');
  });

  it('ships normalized alpha PNG icons for token ranking details', () => {
    for (const icon of ['x.png', 'telegram.png', 'other-link.png', 'qq.png', 'contract.png']) {
      const path = resolve(process.cwd(), 'public/assets/icons/token-ranking-detail', icon);
      expect(existsSync(path), `${icon} should exist`).toBe(true);
      expect(readPngHeader(path)).toEqual({ width: 48, height: 48, colorType: 6 });
      expect(readPngAlphaBounds(path).width, `${icon} visible width`).toBeGreaterThanOrEqual(45);
      expect(readPngAlphaBounds(path).height, `${icon} visible height`).toBeGreaterThanOrEqual(45);
    }
  });

  it('ships the sanitized external action icon supplied for ranking details', () => {
    const path = resolve(
      process.cwd(),
      'public/assets/icons/token-ranking-detail/open-external.svg',
    );
    expect(existsSync(path)).toBe(true);
    const svg = readFileSync(path, 'utf8');
    expect(svg).toContain('viewBox="0 0 24 24"');
    expect(svg).toContain('M 5 3 C 3.9069372 3 3 3.9069372');
    expect(svg).toContain('fill="currentColor"');
    expect(svg).not.toMatch(/<script|<foreignObject|javascript:/i);
  });

  it('defines the desktop and mobile token ranking layout contracts', () => {
    const styles = [
      readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8'),
      readFileSync(resolve(process.cwd(), 'src/shared/token-ranking/token-ranking.css'), 'utf8'),
      readFileSync(resolve(process.cwd(), 'src/shared/transaction-records/transaction-records.css'), 'utf8'),
    ].join('\n');
    const baseStyles = readFileSync(resolve(process.cwd(), 'src/styles/base.css'), 'utf8');
    const baseTopbar = styles.slice(styles.indexOf('.topbar'), styles.indexOf('.brand'));

    expect(baseStyles).toMatch(/html,\s*body,\s*#app\s*\{[^}]*overflow-x:\s*clip;/s);
    expect(baseTopbar).not.toContain('max-width: 1120px');
    expect(styles).toMatch(
      /@media \(min-width:\s*861px\)[\s\S]*?\.topbar\s*\{[^}]*max-width:\s*none;[^}]*width:\s*calc\(100% - 16px\);/s,
    );
    expect(styles).toContain('"ranking main"');
    expect(styles).toContain('"main" "ranking"');
    expect(styles).toContain('.swap-main-column');
    expect(styles).toContain('repeat(3, minmax(0, 1fr))');
    expect(styles).toContain('.token-ranking-panel');
    expect(styles).toContain('.transaction-records-page');
    expect(styles).toMatch(/\.transaction-records-overview\s*\{[^}]*grid-template-columns:\s*repeat\(2,/s);
    expect(styles).toContain('.transaction-records-table-panel');
    expect(styles).toContain('.route-nav-icon-swap');
    expect(styles).toContain('.swap-tool-icon-ranking');
    expect(styles).toContain('.mobile-bottom-nav');
    expect(styles).not.toContain('.mobile-nav-drawer');
    expect(styles).toMatch(
      /@media \(max-width:\s*860px\)[\s\S]*?\.topbar\s*\{[^}]*position:\s*sticky;[^}]*top:\s*0;[^}]*z-index:\s*30;/s,
    );
    expect(styles).toMatch(
      /\.mobile-bottom-nav\s*\{[^}]*bottom:\s*0;[^}]*display:\s*grid;[^}]*grid-auto-columns:\s*minmax\(0,\s*1fr\);[^}]*grid-auto-flow:\s*column;[^}]*left:\s*0;[^}]*max-width:\s*none;[^}]*position:\s*fixed;[^}]*right:\s*0;[^}]*width:\s*100%;[^}]*z-index:\s*35;/s,
    );
    expect(styles).toMatch(
      /\.app-shell\s*\{[^}]*padding:\s*12px 12px calc\(61px \+ env\(safe-area-inset-bottom\)\);/s,
    );
    expect(styles).toContain(
      'padding: 2px max(8px, env(safe-area-inset-right)) calc(2px + env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left));',
    );
    expect(styles).toContain('height: calc(49px + env(safe-area-inset-bottom));');
    expect(styles).toMatch(/\.mobile-bottom-nav-item\s*\{[^}]*min-height:\s*44px;/s);
    expect(styles).toMatch(
      /\.mobile-bottom-nav-item\.active\s*\{[^}]*background:\s*transparent;[^}]*border-color:\s*transparent;[^}]*color:\s*var\(--accent-strong\);/s,
    );
    expect(styles).toMatch(/\.dialog-backdrop\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*100;/s);
    expect(styles).toMatch(/\.swap-tool-icon-chart,\s*\.swap-tool-icon-ranking\s*\{[^}]*mask-size:\s*28px;/s);
    expect(styles).toMatch(/\.token-ranking-summary\s*\{[^}]*height:\s*32px;[^}]*max-height:\s*32px;/s);
    expect(styles).toMatch(
      /\.token-ranking-summary-copy\s*\{[^}]*display:\s*-webkit-box;[^}]*-webkit-line-clamp:\s*2;[^}]*-webkit-box-orient:\s*vertical;[^}]*white-space:\s*normal;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-summary-expand\s*\{[^}]*color:\s*var\(--accent\);[^}]*position:\s*absolute;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-buy\s*\{[^}]*background:\s*var\(--panel\);[^}]*color:\s*var\(--accent-strong\);/s,
    );
    expect(styles).toMatch(
      /@media \(max-width:\s*860px\)[\s\S]*?\.token-ranking-summary\s*\{[^}]*inset:\s*0;[^}]*position:\s*absolute;[^}]*z-index:\s*1;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-summary-copy,\s*\.token-ranking-summary-expand,\s*\.token-ranking-buy-full\s*\{[^}]*display:\s*none;/s,
    );
    expect(styles).toContain('.token-ranking-internal-badge');
    expect(styles).toMatch(
      /\.token-ranking-detail-info-card\s*\{[^}]*background:[^}]*border:[^}]*border-radius:[^}]*overflow:\s*hidden;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-detail-info-row\s*\{[^}]*grid-template-columns:\s*32px minmax\(0, 1fr\) auto;[^}]*min-height:\s*48px;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-detail-info-icon\s*\{[^}]*height:\s*24px;[^}]*width:\s*24px;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-detail-status-badge\s*\{[^}]*left:\s*-1px;[^}]*position:\s*absolute;[^}]*top:\s*-1px;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-status-pending_launch\s*\{[^}]*var\(--tech-blue\)/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-status-presale\s*\{[^}]*var\(--warn\)/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-detail-dialog \.dialog-header\s*\{[^}]*padding-top:\s*8px;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-detail-dialog \.dialog-header h2\s*\{[^}]*font-size:\s*16px;[^}]*line-height:\s*20px;[^}]*-webkit-line-clamp:\s*2;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-detail-info-actions\s*\{[^}]*display:\s*inline-flex;[^}]*gap:\s*2px;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-detail-open-icon\s*\{[^}]*mask:\s*url\('\/assets\/icons\/token-ranking-detail\/open-external\.svg'\) center \/ contain no-repeat;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-detail-info-row\[data-kind='contract'\] \.token-ranking-detail-info-value\s*\{[^}]*font-size:\s*11px;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-detail-info-row \+ \.token-ranking-detail-info-row\s*\{[^}]*border-top:[^;]*20%[^;]*transparent/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-description-panel\s*\{[^}]*background:[^}]*border:[^}]*border-radius:[^}]*padding:\s*12px;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-description-panel\s*\{[^}]*background:[^}]*var\(--accent\)[^}]*var\(--panel\)/s,
    );
    expect(styles).toMatch(
      /@media \(max-width:\s*640px\)[\s\S]*\.token-ranking-detail-info-row\[data-kind='contract'\] \.token-ranking-detail-info-value\s*\{[^}]*font-size:\s*10px;/s,
    );
  });
});
