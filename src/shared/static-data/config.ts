export function normalizeStaticDataBaseUrl(value: string | null | undefined): string | undefined {
  const input = value?.trim();
  if (!input) return undefined;
  if (input.startsWith('/')) {
    if (input.startsWith('//') || /[?#%\\]/.test(input) || input.split('/').includes('..')) {
      throw new Error('Invalid root-relative static data base URL');
    }
    return input === '/' ? '/' : input.replace(/\/+$/, '');
  }
  const url = new URL(input);
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !localHttp) throw new Error('Static data base URL must use HTTPS');
  if (url.username || url.password || url.search || url.hash) throw new Error('Invalid static data base URL');
  return input.replace(/\/+$/, '');
}

export function resolveRuntimeStaticDataBaseUrl(input: {
  development: boolean;
  developmentBaseUrl?: string;
}): string | undefined {
  if (!input.development) return '/';
  return normalizeStaticDataBaseUrl(input.developmentBaseUrl);
}

export function getStaticDataBaseUrl(): string | undefined {
  return resolveRuntimeStaticDataBaseUrl({
    development: import.meta.env.DEV,
    developmentBaseUrl: import.meta.env.VITE_STATIC_DATA_BASE_URL,
  });
}
