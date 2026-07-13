import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function readPngHeader(path: string) {
  const png = readFileSync(path);
  return {
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    colorType: png[25],
  };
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
    }
  });

  it('defines the desktop and mobile token ranking layout contracts', () => {
    const styles = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');

    expect(styles).toContain('"ranking main"');
    expect(styles).toContain('"main" "ranking"');
    expect(styles).toContain('.swap-main-column');
    expect(styles).toContain('repeat(3, minmax(0, 1fr))');
    expect(styles).toContain('.token-ranking-panel');
    expect(styles).toContain('.transaction-records-placeholder');
    expect(styles).toContain('.route-nav-icon-swap');
    expect(styles).toContain('.swap-tool-icon-ranking');
    expect(styles).toMatch(/\.swap-tool-icon-chart,\s*\.swap-tool-icon-ranking\s*\{[^}]*mask-size:\s*28px;/s);
    expect(styles).toMatch(/\.token-ranking-summary\s*\{[^}]*height:\s*32px;[^}]*max-height:\s*32px;/s);
    expect(styles).toMatch(
      /\.token-ranking-summary-copy\s*\{[^}]*display:\s*-webkit-box;[^}]*-webkit-line-clamp:\s*2;[^}]*-webkit-box-orient:\s*vertical;[^}]*white-space:\s*normal;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-summary-expand\s*\{[^}]*color:\s*var\(--accent\);[^}]*position:\s*absolute;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-summary-copy,\s*\.token-ranking-summary-expand,\s*\.token-ranking-buy-full\s*\{[^}]*display:\s*none;/s,
    );
    expect(styles).toContain('.token-ranking-internal-badge');
    expect(styles).toMatch(
      /\.token-ranking-detail-info-card\s*\{[^}]*background:[^}]*border:[^}]*border-radius:[^}]*overflow:\s*hidden;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-detail-info-row\s*\{[^}]*grid-template-columns:\s*32px minmax\(0, 1fr\) 24px;[^}]*min-height:\s*48px;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-detail-info-icon\s*\{[^}]*height:\s*24px;[^}]*width:\s*24px;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-detail-token-copy\s*\{[^}]*display:\s*grid;[^}]*justify-items:\s*start;/s,
    );
    expect(styles).toMatch(
      /\.token-ranking-description-panel\s*\{[^}]*background:[^}]*border:[^}]*border-radius:[^}]*padding:\s*12px;/s,
    );
  });
});
