import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function listSourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const fullPath = join(directory, entry);
    return statSync(fullPath).isDirectory() ? listSourceFiles(fullPath) : [fullPath];
  });
}

describe('browser UX settings', () => {
  it('disables browser zoom on mobile through the static viewport policy', () => {
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');

    expect(html).toContain('width=device-width');
    expect(html).toContain('maximum-scale=1.0');
    expect(html).toContain('user-scalable=no');
  });

  it('opts every JSX input out of browser autocomplete history', () => {
    const inputBlocks = listSourceFiles(join(process.cwd(), 'src'))
      .filter((file) => file.endsWith('.tsx'))
      .flatMap((file) => {
        const content = readFileSync(file, 'utf8');
        return [...content.matchAll(/<input\b[\s\S]*?\/>/g)].map((match) => ({ file, source: match[0] }));
      });

    expect(inputBlocks.length).toBeGreaterThan(0);
    for (const block of inputBlocks) {
      expect(block.source, `${block.file} input must disable browser input history`).toContain('autoComplete="off"');
    }
  });
});
