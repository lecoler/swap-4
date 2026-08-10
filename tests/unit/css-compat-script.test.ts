import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  checkCssSource,
  checkTsxSource,
  findFlexGapRequirements,
} from '../../scripts/lib/css-compat.mjs';

const indexSource = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');

describe('CSS compatibility gate', () => {
  it('requires vendor pairs and dynamic viewport fallbacks', () => {
    const violations = checkCssSource(`
      .icon { mask: url(icon.svg); }
      .control { appearance: none; }
      .locked { user-select: none; }
      .dialog { height: 100dvh; }
    `);

    expect(violations.map((violation) => violation.rule)).toEqual([
      'vendor-pair',
      'vendor-pair',
      'vendor-pair',
      'viewport-fallback',
    ]);
  });

  it('accepts progressive fallbacks in declaration order', () => {
    const violations = checkCssSource(`
      .icon {
        -webkit-mask: url(icon.svg);
        mask: url(icon.svg);
      }
      .dialog {
        height: 100vh;
        height: 100dvh;
      }
      .page {
        overflow-x: hidden;
        overflow-x: clip;
      }
      .card {
        border: 1px solid var(--line);
        border-color: rgba(var(--line-rgb), 0.64);
      }
      .toolbar {
        --legacy-flex-row-gap: 8px;
        --legacy-flex-column-gap: 8px;
        display: flex;
        gap: 8px;
      }
    `);

    expect(violations).toEqual([]);
  });

  it('rejects unsupported selectors and modern color functions everywhere', () => {
    const violations = checkCssSource(`
      .dialog:has(.panel) { overflow: hidden; }
      .option.active { background: color-mix(in srgb, red 50%, blue); }
      .badge { color: oklch(70% 0.1 160); }
    `);

    expect(violations.map((violation) => violation.rule)).toEqual([
      'selector-support',
      'color-function-support',
      'color-function-support',
    ]);
  });

  it('rejects CSS properties and values outside the browser baseline', () => {
    const violations = checkCssSource(`
      .card {
        aspect-ratio: 4 / 3;
        inset: 0;
        overflow-wrap: anywhere;
      }
      .label { margin-inline-start: auto; }
      .measure { width: 1cqw; }
      .rounded { width: round(10px, 1px); }
    `);

    expect(violations.map((violation) => violation.rule)).toEqual([
      'property-support',
      'property-support',
      'value-support',
      'property-support',
      'value-support',
      'value-support',
    ]);
  });

  it('requires a flex-gap fallback and preserves a basic button focus ring', () => {
    const violations = checkCssSource(`
      .toolbar { display: flex; gap: 8px; }
      button:focus { outline: 0; }
      .button:hover, .button:focus-visible { color: red; }
    `);

    expect(violations.map((violation) => violation.rule)).toEqual([
      'flex-gap-fallback',
      'focus-fallback',
      'selector-list-fallback',
    ]);
  });

  it('keeps the pointer and keyboard modality bootstrap for old focus engines', () => {
    expect(indexSource).toContain("classList.add('pointer-input')");
    expect(indexSource).toContain("classList.remove('pointer-input')");
    expect(indexSource).toContain("addEventListener('touchstart'");
    expect(indexSource).toContain("addEventListener('mousedown'");
    expect(indexSource).toContain("addEventListener('keydown'");
  });

  it('rejects modern at-rules', () => {
    const violations = checkCssSource(`
      @container card (min-width: 320px) {
        .card { display: grid; }
      }
    `);

    expect(violations.map((violation) => violation.rule)).toContain('at-rule-support');
  });

  it('classifies row, column, and wrapped flex-gap fallbacks', () => {
    const requirements = findFlexGapRequirements(`
      .row { display: flex; gap: 4px; }
      .column { display: flex; flex-direction: column; gap: 8px; }
      .wrapped { display: flex; flex-wrap: wrap; gap: 6px 10px; }
    `);

    expect(requirements).toEqual([
      { selector: '.column', layout: 'column' },
      { selector: '.row', layout: 'row' },
      { selector: '.wrapped', layout: 'wrap' },
    ]);
  });
});

describe('semantic interaction-state gate', () => {
  it('requires semantic state on active buttons', () => {
    expect(checkTsxSource('<button class={`pill${active ? " active" : ""}`}>A</button>'))
      .toHaveLength(1);
  });

  it('accepts aria-backed interaction states', () => {
    expect(checkTsxSource(`
      <button class={active ? 'active' : ''} aria-pressed={active}>A</button>
      <button role="switch" aria-checked={active}>B</button>
    `)).toEqual([]);
  });
});
