import { describe, expect, it } from 'vitest';
import {
  checkCssSource,
  checkTsxSource,
} from '../../scripts/lib/css-compat.mjs';

describe('CSS compatibility gate', () => {
  it('requires prefixed masks and dynamic viewport fallbacks', () => {
    const violations = checkCssSource(`
      .icon { mask: url(icon.svg); }
      .dialog { height: 100dvh; }
    `);

    expect(violations.map((violation) => violation.rule)).toEqual([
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
        border-color: color-mix(in srgb, var(--line) 64%, transparent);
      }
    `);

    expect(violations).toEqual([]);
  });

  it('rejects unsupported selectors and modern colors in critical states', () => {
    const violations = checkCssSource(`
      .dialog:has(.panel) { overflow: hidden; }
      .option.active { background: color-mix(in srgb, red 50%, blue); }
    `);

    expect(violations.map((violation) => violation.rule)).toEqual([
      'selector-support',
      'critical-state-color',
    ]);
  });

  it('rejects color-mix in border shorthands that can fall back to currentColor', () => {
    const violations = checkCssSource(`
      .card { border: 1px solid color-mix(in srgb, var(--line) 64%, transparent); }
      .divider { border-top: 1px solid color-mix(in srgb, var(--line) 40%, transparent); }
    `);

    expect(violations.map((violation) => violation.rule)).toEqual([
      'border-color-fallback',
      'border-color-fallback',
    ]);
  });

  it('rejects color-mix in legacy-critical header and token switch controls', () => {
    const violations = checkCssSource(`
      .brand-mark { box-shadow: 0 0 18px color-mix(in srgb, blue 18%, transparent); }
      .theme-mode-control-header:hover { border-color: color-mix(in srgb, green 58%, gray); }
      .theme-mode-control-icon { background: color-mix(in srgb, white 96%, transparent); }
      .switch-row::before { background: color-mix(in srgb, white 96%, transparent); }
      .switch-button { box-shadow: 0 10px 26px color-mix(in srgb, green 14%, transparent); }
    `);

    expect(violations.map((violation) => violation.rule)).toEqual([
      'critical-control-color',
      'critical-control-color',
      'critical-control-color',
      'critical-control-color',
      'critical-control-color',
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
