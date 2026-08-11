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

  it('uses an explicit full-card mobile hit target for old WebView engines', () => {
    const rankingCss = readCss('src/shared/token-ranking/token-ranking.css');
    const mobileRules = rankingCss.slice(rankingCss.indexOf('@media (max-width: 860px)'));

    expect(mobileRules).toMatch(
      /\.token-ranking-summary\s*\{[^}]*-webkit-appearance:\s*none;[^}]*appearance:\s*none;[^}]*height:\s*100%;[^}]*left:\s*0;[^}]*position:\s*absolute;[^}]*top:\s*0;[^}]*touch-action:\s*manipulation;[^}]*width:\s*100%;/s,
    );
    expect(mobileRules).not.toMatch(/\.token-ranking-summary\s*\{[^}]*height:\s*auto;/s);
  });

  it('keeps detail cards at their natural height inside the fixed panel', () => {
    const rankingCss = readCss('src/shared/token-ranking/token-ranking.css');

    expect(rankingCss).toMatch(
      /\.token-ranking-detail-body\s*\{[^}]*display:\s*block;/s,
    );
    expect(rankingCss).toMatch(
      /\.token-ranking-detail-info-card\s*\{[^}]*flex:\s*0 0 auto;[^}]*margin-bottom:\s*10px;[^}]*min-height:\s*50px;/s,
    );
    expect(rankingCss).toMatch(
      /\.token-ranking-detail-info-row\s*\{[^}]*display:\s*flex;[^}]*flex:\s*0 0 auto;[^}]*min-height:\s*48px;/s,
    );
    expect(rankingCss).toMatch(
      /\.token-ranking-detail-info-content\s*\{[^}]*display:\s*block;[^}]*flex:\s*1 1 auto;/s,
    );
    expect(rankingCss).not.toMatch(/\.token-ranking-detail-info-(?:row|content)\s*\{[^}]*display:\s*grid;/s);
  });
});
