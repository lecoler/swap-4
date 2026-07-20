import { chromium, devices } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const targetUrl = process.env.FIRST_SCREEN_URL ?? 'http://127.0.0.1:4173/';
const targetOrigin = new URL(targetUrl).origin;
const outputPath = resolve('.tmp/first-screen-load-latest.json');
const MULTICALL3_AGGREGATE3_SELECTOR = '0x82ad56cb';
const ecosystemResourcePatterns = [
  /EvmShell/i,
  /SwapPage/i,
  /evm-viem/i,
  /evm-runtime/i,
  /SolanaShellEntry/i,
  /SolanaShell/i,
];
const evmResourcePatterns = [/EvmShell/i, /SwapPage/i, /evm-viem/i, /evm-runtime/i];
const solanaResourcePatterns = [/SolanaShell/i];
const fast4g = {
  latency: 150,
  downloadThroughput: 1_600_000 / 8,
  uploadThroughput: 750_000 / 8,
  cpuThrottlingRate: 4,
};

function installPerformanceObservers() {
  const metrics = {
    lcpMs: null,
    cls: 0,
    longTasks: [],
  };
  window.__wFirstScreenMetrics = metrics;

  const observe = (type, callback) => {
    try {
      const observer = new PerformanceObserver((list) => callback(list.getEntries()));
      observer.observe({ type, buffered: true });
    } catch {
      // Not every browser exposes every performance entry type.
    }
  };

  observe('largest-contentful-paint', (entries) => {
    const latest = entries[entries.length - 1];
    if (latest) metrics.lcpMs = Math.round(latest.startTime);
  });
  observe('layout-shift', (entries) => {
    for (const entry of entries) {
      if (!entry.hadRecentInput) metrics.cls += entry.value;
    }
  });
  observe('longtask', (entries) => {
    metrics.longTasks.push(...entries.map((entry) => ({
      startTime: Math.round(entry.startTime),
      duration: Math.round(entry.duration),
    })));
  });

  const markSwapCoreReady = () => {
    if (!document.querySelector('[data-first-screen-state="swap-core-ready"]')) return false;
    if (!performance.getEntriesByName('swap-core-ready').length) performance.mark('swap-core-ready');
    return true;
  };
  if (!markSwapCoreReady()) {
    const observer = new MutationObserver(() => {
      if (!markSwapCoreReady()) return;
      observer.disconnect();
    });
    observer.observe(document, { childList: true, subtree: true });
  }
}

function installEvmProvider(options) {
  const account = '0x0000000000000000000000000000000000000001';
  const accounts = options.authorized ? [account] : [];
  const listeners = new Map();
  const provider = {
    chainId: '0x38',
    isMetaMask: true,
    selectedAddress: options.authorized ? account : undefined,
    accounts,
    on(event, listener) {
      const eventListeners = listeners.get(event) ?? new Set();
      eventListeners.add(listener);
      listeners.set(event, eventListeners);
    },
    removeListener(event, listener) {
      listeners.get(event)?.delete(listener);
    },
    async request({ method }) {
      if (method === 'eth_chainId') return '0x38';
      if (method === 'eth_accounts' || method === 'eth_requestAccounts') return accounts;
      if (method === 'wallet_getPermissions') {
        return options.authorized ? [{ parentCapability: 'eth_accounts' }] : [];
      }
      if (method === 'wallet_getCapabilities') return {};
      if (method === 'eth_blockNumber') return '0x1';
      if (method === 'eth_getBalance' || method === 'eth_getTransactionCount') return '0x0';
      if (method === 'eth_estimateGas') return '0x5208';
      if (method === 'eth_call' || method === 'eth_getCode') return '0x';
      return null;
    },
  };
  Object.defineProperty(window, 'ethereum', { configurable: true, value: provider });
  localStorage.setItem('w.userPreferences.v2', JSON.stringify({
    schemaVersion: 2,
    appearance: {},
    navigation: { networkKind: 'evm', selectedEvmChainId: 56 },
    swap: {},
    ui: {},
    chainSettings: {},
    walletHints: options.authorized ? { lastEvmWalletId: 'metamask' } : {},
  }));
}

function installSolanaProvider() {
  const provider = {
    name: 'Phantom',
    isPhantom: true,
    publicKey: undefined,
    connect: async () => ({ publicKey: undefined }),
    on: () => undefined,
    off: () => undefined,
  };
  Object.defineProperty(window, 'solana', { configurable: true, value: provider });
  localStorage.setItem('w.userPreferences.v2', JSON.stringify({
    schemaVersion: 2,
    appearance: {},
    navigation: { networkKind: 'solana' },
    swap: {},
    ui: {},
    chainSettings: {},
    walletHints: {},
  }));
}

function parseJsonRpc(postData) {
  if (!postData) return [];
  try {
    const body = JSON.parse(postData);
    const items = Array.isArray(body) ? body : [body];
    return items
      .filter((item) => item && typeof item === 'object' && typeof item.method === 'string')
      .map((item) => {
        const params = Array.isArray(item.params) ? item.params : [];
        const call = params[0] && typeof params[0] === 'object' ? params[0] : undefined;
        const to = typeof call?.to === 'string' ? call.to : undefined;
        const data = typeof call?.data === 'string' ? call.data : undefined;
        return {
          method: item.method,
          to,
          data,
          isAggregate3: item.method === 'eth_call' && data?.toLowerCase().startsWith(MULTICALL3_AGGREGATE3_SELECTOR),
        };
      });
  } catch {
    return [];
  }
}

function isLocalRequest(url) {
  return url.startsWith(`${targetOrigin}/`) || url === targetOrigin;
}

function isHttpApiRequest(request) {
  return !isLocalRequest(request.url()) && !parseJsonRpc(request.postData()).length;
}

function summarizePaint(paints, name) {
  return paints.find((item) => item.name === name)?.startTime ?? null;
}

async function applyThrottle(context, page, throttle) {
  if (!throttle) return;
  const session = await context.newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.setCacheDisabled', { cacheDisabled: true });
  await session.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: throttle.latency,
    downloadThroughput: throttle.downloadThroughput,
    uploadThroughput: throttle.uploadThroughput,
  });
  await session.send('Emulation.setCPUThrottlingRate', { rate: throttle.cpuThrottlingRate });
}

async function runProfile(profile) {
  console.log(`[measure:first-screen] start ${profile.name}`);
  const browser = await chromium.launch({ headless: true });
  try {
  const context = await browser.newContext(profile.contextOptions);
  await context.addInitScript(installPerformanceObservers);
  if (profile.install) await context.addInitScript(profile.install, profile.installOptions);
  const page = await context.newPage();
  await applyThrottle(context, page, profile.throttle);
  const startedAt = Date.now();
  const requests = [];
  const failed = [];
  const consoleErrors = [];

  page.on('request', (request) => {
    const rpcCalls = parseJsonRpc(request.postData());
    requests.push({
      atMs: Date.now() - startedAt,
      url: request.url(),
      method: request.method(),
      resourceType: request.resourceType(),
      isLocal: isLocalRequest(request.url()),
      isRpc: rpcCalls.length > 0,
      isHttpApi: isHttpApiRequest(request),
      rpcCalls,
    });
  });

  page.on('requestfailed', (request) => {
    failed.push({
      url: request.url(),
      failure: request.failure()?.errorText,
    });
  });
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));

  const wallStart = Date.now();
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  const domContentLoadedWallMs = Date.now() - wallStart;
  await page.waitForFunction(
    () => {
      const bodyText = document.body.textContent ?? '';
      return (
        /兑换|兌換|Swap|请用 DApp 浏览器访问|請用 DApp 瀏覽器訪問|Please open with a DApp browser|Solana 交易界面加载失败|Solana 交易介面載入失敗|Solana interface failed to load/i.test(
          bodyText,
        ) || Boolean(document.querySelector('[aria-label="Detecting wallet environment"]'))
      );
    },
    undefined,
    { timeout: 10_000 },
  );
  const firstShellVisibleWallMs = Date.now() - wallStart;
  await page.waitForLoadState('load');
  const loadWallMs = Date.now() - wallStart;
  if (profile.expectedCore) {
    await page.waitForSelector('[data-first-screen-state="swap-core-ready"]', { timeout: 10_000 });
  }
  await page.waitForTimeout(3_000);

  const performanceData = await page.evaluate(() => {
    const navigation = performance.getEntriesByType('navigation')[0];
    const paints = performance.getEntriesByType('paint');
    const resources = performance.getEntriesByType('resource');
    return {
      navigation: navigation
        ? {
            domContentLoadedEventEnd: navigation.domContentLoadedEventEnd,
            loadEventEnd: navigation.loadEventEnd,
            transferSize: navigation.transferSize,
            encodedBodySize: navigation.encodedBodySize,
          }
        : null,
      paints: paints.map((entry) => ({ name: entry.name, startTime: Math.round(entry.startTime) })),
      resources: resources.map((entry) => ({
        name: entry.name,
        initiatorType: entry.initiatorType,
        startTime: Math.round(entry.startTime),
        duration: Math.round(entry.duration),
        transferSize: entry.transferSize,
        encodedBodySize: entry.encodedBodySize,
        decodedBodySize: entry.decodedBodySize,
      })),
      bodyWidth: document.body.scrollWidth,
      viewportWidth: window.innerWidth,
      headingText: document.querySelector('h1')?.textContent?.trim() ?? '',
      ctaText:
        document.querySelector('button.swap-cta .app-button-content')?.textContent?.trim() ??
        document.querySelector('button.swap-cta')?.textContent?.trim() ??
        '',
      swapCoreReadyMs: performance.getEntriesByName('swap-core-ready')[0]?.startTime ?? null,
      metrics: window.__wFirstScreenMetrics ?? { lcpMs: null, cls: 0, longTasks: [] },
    };
  });

  const rpcRequests = requests.filter((request) => request.isRpc);
  const localRequests = requests.filter((request) => request.isLocal);
  const httpApiRequests = requests.filter((request) => request.isHttpApi);
  const localResourceByUrl = new Map(
    performanceData.resources
      .filter((item) => item.name.startsWith(`${targetOrigin}/`) || item.name === targetOrigin)
      .map((item) => [item.name, item]),
  );
  const localDetails = localRequests.map((request) => {
    const resource = localResourceByUrl.get(request.url);
    return {
      atMs: request.atMs,
      startTime: resource?.startTime ?? null,
      url: request.url,
      method: request.method,
      resourceType: request.resourceType,
      transferSize: resource?.transferSize ?? null,
      encodedBodySize: resource?.encodedBodySize ?? null,
      decodedBodySize: resource?.decodedBodySize ?? null,
    };
  });
  const forbiddenLocalResources = localDetails.filter((request) =>
    profile.forbiddenPatterns.some((pattern) => pattern.test(request.url)),
  );
  const missingRequiredResources = profile.requiredPatterns
    .filter((pattern) => !localDetails.some((request) => pattern.test(request.url)))
    .map((pattern) => pattern.source);
  const coreCutoffMs = performanceData.swapCoreReadyMs ?? Number.POSITIVE_INFINITY;
  const coreLocalDetails = localDetails.filter((request) => (
    request.startTime === null || request.startTime <= coreCutoffMs
  ));
  const coreScripts = coreLocalDetails.filter((request) => request.resourceType === 'script');
  const coreEncodedScriptBytes = coreScripts.reduce(
    (total, request) => total + (request.encodedBodySize ?? 0),
    0,
  );
  const topAssets = performanceData.resources
    .filter((item) => item.name.startsWith(`${targetOrigin}/`) || item.name === targetOrigin)
    .sort((a, b) => (b.encodedBodySize ?? 0) - (a.encodedBodySize ?? 0))
    .slice(0, 10);

  const result = {
    name: profile.name,
    ecosystem: profile.ecosystem,
    targetUrl,
    throttle: profile.throttle ?? null,
    domContentLoadedWallMs,
    firstShellVisibleWallMs,
    loadWallMs,
    paint: performanceData.paints,
    firstPaintMs: summarizePaint(performanceData.paints, 'first-paint'),
    firstContentfulPaintMs: summarizePaint(performanceData.paints, 'first-contentful-paint'),
    largestContentfulPaintMs: performanceData.metrics.lcpMs,
    cumulativeLayoutShift: Number(performanceData.metrics.cls.toFixed(4)),
    longTasks: {
      count: performanceData.metrics.longTasks.length,
      totalDurationMs: performanceData.metrics.longTasks.reduce((total, task) => total + task.duration, 0),
      details: performanceData.metrics.longTasks,
    },
    swapCoreReadyMs: performanceData.swapCoreReadyMs === null
      ? null
      : Math.round(performanceData.swapCoreReadyMs),
    coreResources: {
      local: coreLocalDetails.length,
      scripts: coreScripts.length,
      encodedScriptBytes: coreEncodedScriptBytes,
      localDetails: coreLocalDetails,
    },
    requests: {
      total: requests.length,
      local: localRequests.length,
      rpc: rpcRequests.length,
      httpApi: httpApiRequests.length,
      failed: failed.length,
      failedDetails: failed,
      rpcDetails: rpcRequests,
      localDetails,
      forbiddenLocalResources,
      missingRequiredResources,
      topAssets,
    },
    consoleErrors,
    layout: {
      bodyWidth: performanceData.bodyWidth,
      viewportWidth: performanceData.viewportWidth,
      hasHorizontalOverflow: performanceData.bodyWidth > performanceData.viewportWidth,
      headingText: performanceData.headingText,
      ctaText: performanceData.ctaText,
    },
  };
  console.log(`[measure:first-screen] complete ${profile.name}`);
  return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`[${profile.name}] ${message}`, { cause: error });
  } finally {
    await browser.close();
  }
}

const mobileDevice = devices['iPhone 13'] ?? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const profiles = [
  {
    name: 'desktop-no-wallet',
    ecosystem: 'none',
    contextOptions: { viewport: { width: 1440, height: 900 } },
    forbiddenPatterns: ecosystemResourcePatterns,
    requiredPatterns: [],
    expectedCore: false,
  },
  {
    name: 'mobile-no-wallet-fast4g',
    ecosystem: 'none',
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    forbiddenPatterns: ecosystemResourcePatterns,
    requiredPatterns: [],
    expectedCore: false,
  },
  {
    name: 'mobile-evm-unconnected-fast4g',
    ecosystem: 'evm',
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installEvmProvider,
    installOptions: { authorized: false },
    forbiddenPatterns: solanaResourcePatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-evm-authorized-fast4g',
    ecosystem: 'evm',
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installEvmProvider,
    installOptions: { authorized: true },
    forbiddenPatterns: solanaResourcePatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-solana-fast4g',
    ecosystem: 'solana',
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installSolanaProvider,
    forbiddenPatterns: evmResourcePatterns,
    requiredPatterns: [/SolanaShell/i],
    expectedCore: true,
  },
];
const results = [];
for (const profile of profiles) results.push(await runProfile(profile));

mkdirSync(resolve('.tmp'), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2)}\n`);

for (const result of results) {
  console.log(
    [
      `[${result.name}]`,
      `shell=${result.firstShellVisibleWallMs}ms`,
      `fcp=${result.firstContentfulPaintMs ?? 'n/a'}ms`,
      `lcp=${result.largestContentfulPaintMs ?? 'n/a'}ms`,
      `core=${result.swapCoreReadyMs ?? 'n/a'}ms`,
      `coreJs=${Math.round(result.coreResources.encodedScriptBytes / 1024)}KB/${result.coreResources.scripts}`,
      `load=${result.loadWallMs}ms`,
      `rpc=${result.requests.rpc}`,
      `httpApi=${result.requests.httpApi}`,
      `forbiddenLocal=${result.requests.forbiddenLocalResources.length}`,
      `missingRequired=${result.requests.missingRequiredResources.length}`,
      `consoleErrors=${result.consoleErrors.length}`,
      `overflow=${result.layout.hasHorizontalOverflow}`,
    ].join(' '),
  );
}
console.log(`Wrote ${outputPath}`);

const failedProfiles = results.filter((result) =>
  result.requests.forbiddenLocalResources.length > 0
  || result.requests.missingRequiredResources.length > 0
  || result.consoleErrors.length > 0
  || result.layout.hasHorizontalOverflow,
);
if (failedProfiles.length > 0) {
  throw new Error(`First-screen boundary failed: ${failedProfiles.map((result) => result.name).join(', ')}`);
}
