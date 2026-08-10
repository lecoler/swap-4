import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('static image budget script', () => {
  it('keeps test fixtures out of public and accepts the optimized asset set', () => {
    const root = process.cwd();
    expect(existsSync(resolve(root, 'public/testResources'))).toBe(false);
    const output = execFileSync(process.execPath, ['scripts/assert-static-image-budget.mjs'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(output).toContain('Static image budget check passed.');
  }, 15_000);
});
