const BACKGROUND_FEATURE_PATTERNS = [
  ['announcement', /announcement-feature/i],
  ['banner', /banner-feature|\/data\/banners\//i],
  ['footer', /SiteFooter/i],
  ['ranking', /token-ranking-feature|\/data\/token-ranking\//i],
  ['token-balance-prefetch', /token-list-balance-prefetch-runtime/i],
];

export function calculateFirstQuoteDurations(marks) {
  const duration = (end) => (
    typeof marks.inputStartMs === 'number' && typeof end === 'number'
      ? Math.max(0, Math.round(end - marks.inputStartMs))
      : null
  );
  return {
    inputToFirstLocalScriptMs: duration(marks.firstLocalScriptStartMs),
    inputToFirstRpcMs: duration(marks.firstRpcStartMs),
    inputToQuoteDisplayedMs: duration(marks.quoteDisplayedMs),
    inputToActionReadyMs: duration(marks.actionReadyMs),
    quoteDisplayedToActionReadyMs:
      typeof marks.quoteDisplayedMs === 'number' && typeof marks.actionReadyMs === 'number'
        ? Math.max(0, Math.round(marks.actionReadyMs - marks.quoteDisplayedMs))
        : null,
  };
}

export function summarizeMeasuredRequestWindow(requests, startAtMs, endAtMs) {
  const details = requests.filter((request) => (
    typeof request.atMs === 'number'
    && request.atMs >= startAtMs
    && request.atMs <= endAtMs
  ));
  const local = details.filter((request) => request.isLocal);
  const scripts = local.filter((request) => request.resourceType === 'script');
  const rpc = details.filter((request) => request.isRpc);
  const httpApi = details.filter((request) => request.isHttpApi);
  return {
    total: details.length,
    local: local.length,
    scripts: scripts.length,
    rpc: rpc.length,
    httpApi: httpApi.length,
    encodedLocalScriptBytes: scripts.reduce(
      (total, request) => total + (request.encodedBodySize ?? 0),
      0,
    ),
    details,
  };
}

export function findOverlappingBackgroundFeatures(requests) {
  const labels = new Set();
  for (const request of requests) {
    for (const [label, pattern] of BACKGROUND_FEATURE_PATTERNS) {
      if (pattern.test(request.url)) labels.add(label);
    }
    if (request.rpcCalls?.length > 0 && request.rpcCalls.every((call) => call.method === 'eth_blockNumber')) {
      labels.add('full-rpc-probe');
    }
  }
  return [...labels].sort();
}
