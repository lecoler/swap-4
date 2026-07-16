import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const transactionCss = readFileSync(
  resolve(process.cwd(), 'src/shared/transaction-records/transaction-records.css'),
  'utf8',
);
const css = `${readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8')}\n${transactionCss}`;
const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');

function parseLightToken(name: string): string {
  const rootRule = tokens.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  const value = rootRule.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1];
  if (!value) throw new Error(`Missing light theme token ${name}`);
  return value;
}

function mixHex(first: string, firstPercentage: number, second: string): string {
  const firstChannels = first.slice(1).match(/.{2}/g)?.map((value) => Number.parseInt(value, 16)) ?? [];
  const secondChannels = second.slice(1).match(/.{2}/g)?.map((value) => Number.parseInt(value, 16)) ?? [];
  const ratio = firstPercentage / 100;
  return `#${firstChannels.map((value, index) => (
    Math.round(value * ratio + (secondChannels[index] ?? 0) * (1 - ratio)).toString(16).padStart(2, '0')
  )).join('')}`;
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

function ruleBody(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const body = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1];
  if (!body) throw new Error(`Missing CSS rule ${selector}`);
  return body;
}

function lastRuleBody(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = [...css.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'g'))];
  const body = matches[matches.length - 1]?.[1];
  if (!body) throw new Error(`Missing CSS rule ${selector}`);
  return body;
}

describe('transaction records responsive styles', () => {
  it('replaces the placeholder with the selected desktop data-panel layout', () => {
    const pageSource = readFileSync(
      resolve(process.cwd(), 'src/shared/transaction-records/TransactionRecordsPage.tsx'),
      'utf8',
    );
    expect(pageSource).toContain("import './transaction-records.css'");
    expect(css).not.toContain('.transaction-records-placeholder');
    expect(css).toContain('.transaction-records-page');
    expect(css).toMatch(/\.transaction-records-overview\s*\{[\s\S]*?grid-template-columns:\s*repeat\(2,/);
    expect(css).toContain('.transaction-records-table-panel');
    expect(css).toContain('.transaction-records-amount-in');
    expect(css).toContain('.transaction-records-amount-out');
    expect(css).toContain('.transaction-records-metric-skeleton');
  });

  it('stacks metrics on mobile without turning the core table into a scroll area', () => {
    const mobileStart = transactionCss.indexOf('@media (max-width: 860px)');
    const narrowStart = transactionCss.indexOf('@media (max-width: 480px)', mobileStart);
    const mobile = transactionCss.slice(mobileStart, narrowStart);
    const narrow = transactionCss.slice(narrowStart);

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

  it('wraps between amount items without truncating or splitting an item', () => {
    const list = ruleBody('.transaction-records-amount-list');
    const item = ruleBody('.transaction-records-amount-item');
    const amount = ruleBody('.transaction-records-amount');

    expect(list).toMatch(/display:\s*flex/);
    expect(list).toMatch(/flex-wrap:\s*wrap/);
    expect(list).toMatch(/gap:/);
    expect(list).toMatch(/list-style:\s*none/);
    expect(list).toMatch(/margin:\s*0/);
    expect(list).toMatch(/max-width:\s*100%/);
    expect(list).toMatch(/overflow-x:\s*auto/);
    expect(list).toMatch(/overscroll-behavior-inline:\s*contain/);
    expect(list).toMatch(/padding:\s*0/);
    expect(item).toMatch(/flex:\s*0 0 auto/);
    expect(item).not.toMatch(/overflow:\s*hidden|text-overflow:\s*ellipsis/);
    expect(amount).toMatch(/display:\s*inline-block/);
    expect(amount).toMatch(/white-space:\s*nowrap/);
    expect(amount).not.toMatch(/overflow:\s*hidden|text-overflow:\s*ellipsis/);
  });

  it('keeps date truncation while allowing the amount cell to grow vertically without clipping', () => {
    const dateCell = lastRuleBody('.transaction-records-table td:first-child');
    const amountCell = ruleBody('.transaction-records-table td:last-child');

    expect(dateCell).toMatch(/overflow:\s*hidden/);
    expect(dateCell).toMatch(/text-overflow:\s*ellipsis/);
    expect(amountCell).toMatch(/overflow:\s*visible/);
    expect(amountCell).toMatch(/text-overflow:\s*clip/);
  });

  it('derives accessible record colors directly from the shared theme tokens', () => {
    const text = parseLightToken('--text');
    const mixes = [
      ['--muted', 80],
      ['--accent-strong', 70],
      ['--gold', 65],
      ['--success', 65],
      ['--danger', 80],
    ] as const;

    for (const [token, percentage] of mixes) {
      const mixed = mixHex(parseLightToken(token), percentage, text);
      expect(contrastRatio(mixed, parseLightToken('--panel'))).toBeGreaterThanOrEqual(4.5);
    }

    expect(css).not.toContain('--records-');
    expect(css).toMatch(/html:not\(\[data-theme='dark'\]\) \.transaction-records-page\s*\{[^}]*color:\s*color-mix\(in srgb, var\(--muted\) 80%, var\(--text\)\)/s);
    expect(css).toMatch(/\.transaction-records-metric dd\s*\{[^}]*color:\s*color-mix\(in srgb, var\(--accent-strong\) 70%, var\(--text\)\)/s);
    expect(css).toMatch(/\.transaction-records-table th\s*\{[^}]*color:\s*color-mix\(in srgb, var\(--gold\) 65%, var\(--text\)\)/s);
    expect(css).toMatch(/\.transaction-records-amount-in\s*\{[^}]*color:\s*color-mix\(in srgb, var\(--success\) 65%, var\(--text\)\)/s);
    expect(css).toMatch(/\.transaction-records-amount-out\s*\{[^}]*color:\s*color-mix\(in srgb, var\(--danger\) 80%, var\(--text\)\)/s);
  });
});
