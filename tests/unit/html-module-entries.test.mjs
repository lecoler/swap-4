import { describe, expect, it } from 'vitest';
import { htmlModuleEntries } from '../../scripts/performance/html-module-entries.mjs';

describe('built HTML module entries', () => {
  it('uses the HTML module source instead of similarly named lazy chunks or preload links', () => {
    const html = `<link rel="modulepreload" href="/assets/index-lazy.js">
      <script src="/assets/bootstrap.js"></script>
      <script type="module" crossorigin src="/assets/index-entry.js"></script>`;
    expect(htmlModuleEntries(html)).toEqual(['/assets/index-entry.js']);
  });
  it('supports reordered attributes, single quotes and multiple explicit module entries', () => {
    expect(htmlModuleEntries(`<script src='/assets/first.js' type='module'></script>
      <script type="module" src="/assets/second.js"></script>`)).toEqual(['/assets/first.js', '/assets/second.js']);
  });
  it('does not invent a file when no external module entry exists', () => {
    expect(htmlModuleEntries('<script type="module">import("/assets/lazy.js")</script>')).toEqual([]);
  });
});
