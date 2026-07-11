import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const description =
  'MuskSwap is a multi-chain aggregated swap platform for fast, efficient, and secure crypto token swaps.';

describe('domain-neutral homepage SEO metadata', () => {
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
  const parsed = new DOMParser().parseFromString(html, 'text/html');

  it('uses the MuskSwap brand title and English description', () => {
    expect(parsed.title).toBe('MuskSwap');
    expect(parsed.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(description);
  });

  it('does not bind the shared build to a deployment host', () => {
    expect(parsed.querySelector('link[rel="canonical"]')).toBeNull();
    expect(parsed.querySelector('meta[property="og:url"]')).toBeNull();
    expect(parsed.querySelector('meta[property="og:image"]')).toBeNull();
    expect(parsed.querySelector('meta[name="twitter:image"]')).toBeNull();
    expect(parsed.querySelector('script[type="application/ld+json"]')).toBeNull();
  });
});
