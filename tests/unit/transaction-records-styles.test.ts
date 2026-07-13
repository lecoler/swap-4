import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');

function parseScopedColor(name: string): string {
  const pageRule = css.match(/\.transaction-records-page\s*\{([^}]*)\}/)?.[1] ?? '';
  const value = pageRule.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1];
  if (!value) throw new Error(`Missing scoped color ${name}`);
  return value;
}

function relativeLuminance(hex: string): number {
  const channels = hex.slice(1).match(/.{2}/g)?.map((value) => Number.parseInt(value, 16) / 255) ?? [];
  const linear = channels.map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return (linear[0] ?? 0) * 0.2126 + (linear[1] ?? 0) * 0.7152 + (linear[2] ?? 0) * 0.0722;
}

function contrastRatio(foreground: string, background: string): number {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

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

  it('uses scoped light-theme record colors with WCAG text contrast', () => {
    for (const color of [
      '--records-accent-strong',
      '--records-gold',
      '--records-success',
      '--records-danger',
    ]) {
      expect(contrastRatio(parseScopedColor(color), '#ffffff')).toBeGreaterThanOrEqual(4.5);
    }

    expect(css).toMatch(/\.transaction-records-table th\s*\{[^}]*color:\s*var\(--records-gold\)/s);
    expect(css).toMatch(/\.transaction-records-amount-in\s*\{[^}]*color:\s*var\(--records-success\)/s);
    expect(css).toMatch(/\.transaction-records-amount-out\s*\{[^}]*color:\s*var\(--records-danger\)/s);
    expect(css).toMatch(/html\[data-theme='dark'\] \.transaction-records-page\s*\{/);
  });
});
