import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('project build policy', () => {
  it('runs the complete unit regression suite before every production build', async () => {
    const packageJson = JSON.parse(await readFile('package.json', 'utf8'));
    const buildScript = packageJson.scripts?.build;
    const checkScript = packageJson.scripts?.check;

    expect(buildScript).toMatch(/^pnpm run test:unit && /);
    expect(checkScript).toContain('pnpm run build');
    expect(checkScript).not.toContain('pnpm run test:unit');
  });
});
