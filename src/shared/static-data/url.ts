function assertRootPath(value: string): void {
  if (!value.startsWith('/') || value.startsWith('//') || /[?#%\\]/.test(value) || value.split('/').includes('..')) {
    throw new Error('Invalid static data resource path');
  }
}

export function resolveStaticDataUrl(baseUrl: string, rootPath: string, origin = globalThis.location?.origin): string {
  assertRootPath(rootPath);
  if (/^https?:\/\//i.test(baseUrl)) return `${baseUrl}${rootPath}`;
  if (!origin) throw new Error('Static data origin is unavailable');
  return new URL(`${baseUrl === '/' ? '' : baseUrl}${rootPath}`, `${origin}/`).toString();
}
