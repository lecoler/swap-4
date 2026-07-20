import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function readCss(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

describe('token ranking styles', () => {
  it('keeps responsive overrides after the lazy-loaded base rules', () => {
    const rankingCss = readCss('src/shared/token-ranking/token-ranking.css');
    const baseCardIndex = rankingCss.indexOf('.token-ranking-card {');
    const compactBreakpointIndex = rankingCss.indexOf('@media (max-width: 1280px)');
    const mobileBreakpointIndex = rankingCss.indexOf('@media (max-width: 480px)');

    expect(baseCardIndex).toBeGreaterThanOrEqual(0);
    expect(compactBreakpointIndex).toBeGreaterThan(baseCardIndex);
    expect(mobileBreakpointIndex).toBeGreaterThan(compactBreakpointIndex);
    expect(rankingCss.slice(compactBreakpointIndex)).toMatch(
      /\.token-ranking-card-head\s*{[\s\S]*?grid-template-columns:\s*32px minmax\(0, 1fr\);/,
    );
    expect(rankingCss.slice(mobileBreakpointIndex)).toMatch(
      /\.token-ranking-card-head\s*{[\s\S]*?grid-template-columns:\s*28px minmax\(0, 1fr\);/,
    );
    expect(rankingCss.slice(compactBreakpointIndex)).toMatch(
      /\.token-ranking-buy-compact\s*{[\s\S]*?display:\s*inline;/,
    );
  });

  it('does not leave component-specific responsive rules in the eager stylesheet', () => {
    const componentsCss = readCss('src/styles/components.css');

    expect(componentsCss).not.toContain('.token-ranking-card-head');
    expect(componentsCss).not.toContain('.token-ranking-buy-compact');
    expect(componentsCss).not.toContain('.token-ranking-detail-info-row');
  });
});
