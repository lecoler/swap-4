interface BrowserFeatureScope {
  BigInt?: unknown;
  fetch?: unknown;
  Promise?: unknown;
  URL?: unknown;
  AbortController?: unknown;
  crypto?: {
    getRandomValues?: unknown;
  };
}

export interface BrowserSupportReport {
  supported: boolean;
  missing: string[];
}

export function getBrowserSupportReport(scope: BrowserFeatureScope): BrowserSupportReport {
  const missing: string[] = [];
  if (typeof scope.BigInt !== 'function') missing.push('BigInt');
  if (typeof scope.fetch !== 'function') missing.push('Fetch');
  if (typeof scope.Promise !== 'function') missing.push('Promise');
  if (typeof scope.URL !== 'function') missing.push('URL');
  if (typeof scope.AbortController !== 'function') missing.push('AbortController');
  if (typeof scope.crypto?.getRandomValues !== 'function') missing.push('crypto.getRandomValues');

  return {
    supported: missing.length === 0,
    missing,
  };
}
