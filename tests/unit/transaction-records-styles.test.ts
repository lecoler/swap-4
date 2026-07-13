import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');

describe('transaction records responsive styles', () => {
  it('replaces the placeholder with the selected desktop data-panel layout', () => {
    expect(css).not.toContain('.transaction-records-placeholder');
    expect(css).toContain('.transaction-records-page');
    expect(css).toMatch(/\.transaction-records-overview\s*\{[\s\S]*?grid-template-columns:\s*repeat\(2,/);
    expect(css).toContain('.transaction-records-table-panel');
    expect(css).toContain('.transaction-records-amount-in');
    expect(css).toContain('.transaction-records-amount-out');
    expect(css).toContain('.transaction-records-metric-skeleton');
  });

  it('stacks metrics on mobile without turning the core table into a scroll area', () => {
    const mobileStart = css.indexOf('@media (max-width: 860px)');
    const narrowStart = css.indexOf('@media (max-width: 480px)', mobileStart);
    const mobile = css.slice(mobileStart, narrowStart);
    const narrow = css.slice(narrowStart);

    expect(mobile).toMatch(/\.transaction-records-overview\s*\{[\s\S]*?grid-template-columns:\s*1fr/);
    expect(mobile).toMatch(/\.transaction-records-metric \+ \.transaction-records-metric\s*\{[\s\S]*?border-top:/);
    expect(narrow).toMatch(/\.transaction-records-page\s*\{[\s\S]*?safe-area-inset-bottom/);
    expect(css).not.toMatch(/\.transaction-records-(?:page|list|table-panel)[^{]*\{[^}]*overflow-x:\s*(?:auto|scroll)/);
  });

  it('keeps record controls touch-sized and focus-visible through shared buttons', () => {
    expect(css).toMatch(/\.transaction-records-pagination \.app-button\s*\{[\s\S]*?min-height:\s*44px/);
    expect(css).toMatch(/\.transaction-records-pagination \.app-button\s*\{[\s\S]*?min-width:\s*44px/);
    expect(css).toMatch(/\.app-button:hover:not\(:disabled\),\s*\.app-button:focus-visible:not\(:disabled\)/);
  });
});
