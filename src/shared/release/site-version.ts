const SITE_VERSION_PATTERN = /^v\d{8}\.[1-9]\d*$/;

interface SiteVersionPayload {
  version: string;
}

function isSiteVersionPayload(value: unknown): value is SiteVersionPayload {
  return Boolean(
    value
    && typeof value === 'object'
    && !Array.isArray(value)
    && typeof (value as { version?: unknown }).version === 'string'
    && SITE_VERSION_PATTERN.test((value as { version: string }).version),
  );
}

export async function loadSiteVersion(fetcher: typeof fetch = fetch): Promise<string | undefined> {
  try {
    const response = await fetcher('/version.json', { cache: 'no-store' });
    if (!response.ok) return undefined;
    const payload: unknown = await response.json();
    return isSiteVersionPayload(payload) ? payload.version : undefined;
  } catch {
    return undefined;
  }
}
