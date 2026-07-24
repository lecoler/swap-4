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
