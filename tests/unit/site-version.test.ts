import { describe, expect, it, vi } from 'vitest';
import { loadSiteVersion } from '../../src/shared/release/site-version';

describe('loadSiteVersion', () => {
  it('reads a valid release version without using the HTTP cache', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      version: 'v20260813.4',
    }), { status: 200 }));

    await expect(loadSiteVersion(fetcher)).resolves.toBe('v20260813.4');
    expect(fetcher).toHaveBeenCalledWith('/version.json', { cache: 'no-store' });
  });

  it('falls back safely for failed requests and invalid payloads', async () => {
    const invalidPayloadFetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      version: '20260813.4',
    }), { status: 200 }));
    const failedFetcher = vi.fn().mockResolvedValue(new Response('', { status: 503 }));
    const rejectedFetcher = vi.fn().mockRejectedValue(new Error('offline'));

    await expect(loadSiteVersion(invalidPayloadFetcher)).resolves.toBeUndefined();
    await expect(loadSiteVersion(failedFetcher)).resolves.toBeUndefined();
    await expect(loadSiteVersion(rejectedFetcher)).resolves.toBeUndefined();
  });
});
