import { chromium, devices } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  calculateFirstQuoteDurations,
  findOverlappingBackgroundFeatures,
  summarizeMeasuredRequestWindow,
} from './performance/first-quote-measurement.mjs';

const targetUrl = process.env.FIRST_SCREEN_URL ?? 'http://127.0.0.1:4173/';
const targetOrigin = new URL(targetUrl).origin;
const firstQuoteMeasurement = process.argv.includes('--first-quote');
const outputPath = resolve(
  firstQuoteMeasurement
    ? '.tmp/first-quote-load-latest.json'
    : '.tmp/first-screen-load-latest.json',
);
const requestedSampleCount = Number.parseInt(
  (firstQuoteMeasurement ? process.env.FIRST_QUOTE_RUNS : process.env.FIRST_SCREEN_RUNS) ?? '1',
  10,
);
const sampleCount = Number.isInteger(requestedSampleCount) && requestedSampleCount > 0
  ? requestedSampleCount
  : 1;
const requestedProfileName = (
  firstQuoteMeasurement ? process.env.FIRST_QUOTE_PROFILE : process.env.FIRST_SCREEN_PROFILE
)?.trim();
const MULTICALL3_AGGREGATE3_SELECTOR = '0x82ad56cb';
const LARGE_BACKGROUND_RUNTIME_MIN_BYTES = 20 * 1024;
const LARGE_BACKGROUND_RUNTIME_WINDOW_MS = 100;
const EVM_CHAIN_NAMES = {
  1: 'Ethereum',
  56: 'BSC',
  196: 'X Layer',
  4663: 'Robinhood',
  8453: 'Base',
  42161: 'Arbitrum One',
  860621: 'PGP',
};
const ecosystemResourcePatterns = [
  /EvmShell/i,
  /SwapPage/i,
  /evm-viem/i,
  /evm-crypto/i,
  /evm-runtime/i,
  /SolanaShellEntry/i,
  /SolanaShell/i,
];
const userIntentResourcePatterns = [/\/Tooltip-/i, /tooltip-portal/i];
const solanaResourcePatterns = [/SolanaShell/i];
const solanaColdForbiddenPatterns = [
  /EvmShell/i,
  /SwapPage/i,
  /evm-viem/i,
  /evm-runtime/i,
  ...userIntentResourcePatterns,
];
const nativeDefaultEvmForbiddenPatterns = [
  ...solanaResourcePatterns,
  ...userIntentResourcePatterns,
  /allowance-preload-runtime/i,
];
const routeFiOnlyColdForbiddenPatterns = [
  ...nativeDefaultEvmForbiddenPatterns,
  /bsc-selection-capability/i,
  /handler-(?:detect|pool-types)/i,
  /internal-raised-tokens/i,
  /(?:fourmeme|openfour|flap)-mode/i,
];
const pgpColdForbiddenPatterns = [
  ...routeFiOnlyColdForbiddenPatterns,
  /goplus/i,
  /honeypot/i,
  /geckoterminal/i,
  /kline/i,
];
const xLayerColdForbiddenPatterns = [
  ...routeFiOnlyColdForbiddenPatterns,
  /goplus/i,
  /honeypot/i,
  /geckoterminal/i,
  /kline/i,
];
const chainColdForbiddenPatterns = (chainId) => {
  if (chainId === 860621) return pgpColdForbiddenPatterns;
  if (chainId === 196) return xLayerColdForbiddenPatterns;
  return [];
};
const viemRuntimePatterns = [/evm-viem/i, /evm-crypto/i];
const fast4g = {
  latency: 150,
  downloadThroughput: 1_600_000 / 8,
  uploadThroughput: 750_000 / 8,
  cpuThrottlingRate: 4,
};
const slow4g = {
  latency: 300,
  downloadThroughput: 800_000 / 8,
  uploadThroughput: 300_000 / 8,
  cpuThrottlingRate: 6,
};
const FIRST_QUOTE_TIMEOUT_MS = 20_000;
const FIRST_QUOTE_POST_OBSERVATION_MS = 8_000;

function installPerformanceObservers() {
  const metrics = {
    lcpMs: null,
    cls: 0,
    layoutShifts: [],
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
      if (entry.hadRecentInput) continue;
      metrics.cls += entry.value;
      metrics.layoutShifts.push({
        startTime: Math.round(entry.startTime),
        value: Number(entry.value.toFixed(4)),
        sources: Array.from(entry.sources ?? []).map((source) => {
          const node = source.node;
          return {
            node: node instanceof Element
              ? `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}${node.classList.length ? `.${Array.from(node.classList).join('.')}` : ''}`
              : null,
            previousRect: source.previousRect?.toJSON?.() ?? source.previousRect ?? null,
            currentRect: source.currentRect?.toJSON?.() ?? source.currentRect ?? null,
          };
        }),
      });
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

function installWalletProviders(options) {
  if (options.includeEvm !== false) {
    const account = '0x0000000000000000000000000000000000000001';
    const accounts = options.evmAuthorized ? [account] : [];
    const listeners = new Map();
    let currentChainHex = `0x${options.chainId.toString(16)}`;
    const emit = (event, value) => {
      for (const listener of listeners.get(event) ?? []) listener(value);
    };
    const provider = {
      chainId: currentChainHex,
      isMetaMask: true,
      selectedAddress: options.evmAuthorized ? account : undefined,
      accounts,
      on(event, listener) {
        const eventListeners = listeners.get(event) ?? new Set();
        eventListeners.add(listener);
        listeners.set(event, eventListeners);
      },
      removeListener(event, listener) {
        listeners.get(event)?.delete(listener);
      },
      async request({ method, params }) {
        if (method === 'eth_chainId') return currentChainHex;
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') return accounts;
        if (method === 'wallet_getPermissions') {
          return options.evmAuthorized ? [{ parentCapability: 'eth_accounts' }] : [];
        }
        if (method === 'wallet_getCapabilities') return {};
        if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') {
          const requestedChainId = params?.[0]?.chainId;
          if (typeof requestedChainId === 'string') {
            currentChainHex = requestedChainId.toLowerCase();
            provider.chainId = currentChainHex;
            emit('chainChanged', currentChainHex);
          }
          return null;
        }
        if (method === 'eth_blockNumber') return '0x1';
        if (method === 'eth_getBalance' || method === 'eth_getTransactionCount') return '0x0';
        if (method === 'eth_estimateGas') return '0x5208';
        if (method === 'eth_call' || method === 'eth_getCode') return '0x';
        return null;
      },
    };
    Object.defineProperty(window, 'ethereum', { configurable: true, value: provider });
  }
  if (options.includeSolana) {
    const address = '11111111111111111111111111111111';
    const publicKey = options.solanaAuthorized
      ? { toBase58: () => address }
      : undefined;
    const provider = {
      name: 'Phantom',
      isPhantom: true,
      isConnected: options.solanaAuthorized,
      publicKey,
      connect: async () => ({ publicKey }),
      on: () => undefined,
      off: () => undefined,
    };
    Object.defineProperty(window, 'solana', { configurable: true, value: provider });
  }
  localStorage.setItem('w.userPreferences.v2', JSON.stringify({
    schemaVersion: 2,
    appearance: {},
    navigation: {
      networkKind: options.networkKind,
      selectedEvmChainId: options.chainId,
    },
    swap: {},
    ui: {},
    chainSettings: {},
    walletHints: {
      ...(options.evmAuthorized ? { lastEvmWalletId: 'metamask' } : {}),
      ...(options.solanaAuthorized ? { lastSolanaWalletId: 'phantom' } : {}),
    },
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

function median(values) {
  const sorted = values.filter((value) => typeof value === 'number').sort((left, right) => left - right);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

function summarizeProfileSamples(profileResults) {
  const metric = (selector) => median(profileResults.map(selector));
  return {
    name: profileResults[0].name,
    ecosystem: profileResults[0].ecosystem,
    chainId: profileResults[0].chainId,
    measurementMode: profileResults[0].measurementMode,
    samples: profileResults.length,
    median: {
      firstShellVisibleWallMs: metric((result) => result.firstShellVisibleWallMs),
      firstContentfulPaintMs: metric((result) => result.firstContentfulPaintMs),
      largestContentfulPaintMs: metric((result) => result.largestContentfulPaintMs),
      swapCoreReadyMs: metric((result) => result.swapCoreReadyMs),
      coreEncodedScriptBytes: metric((result) => result.coreResources.encodedScriptBytes),
      coreScriptRequests: metric((result) => result.coreResources.scripts),
      coreToLcpEncodedScriptBytes: metric((result) => result.resourcePhases.coreToLcp.encodedScriptBytes),
      postLcpEncodedScriptBytes: metric((result) => result.resourcePhases.postLcp.encodedScriptBytes),
      viemCryptoBeforeLcp: metric((result) => result.viemCryptoBeforeLcp.length),
      chainSwitchEncodedScriptBytes: metric((result) => result.chainSwitch?.encodedScriptBytes),
      chainSwitchScriptRequests: metric((result) => result.chainSwitch?.scripts),
      rpcRequests: metric((result) => result.requests.rpc),
      httpApiRequests: metric((result) => result.requests.httpApi),
      longTaskCount: metric((result) => result.longTasks.count),
      longTaskDurationMs: metric((result) => result.longTasks.totalDurationMs),
      postCoreLargeRuntimeBurstCount: metric((result) => result.postCoreLargeRuntime.bursts.length),
      inputToFirstLocalScriptMs: metric((result) => result.firstQuote?.durations.inputToFirstLocalScriptMs),
      inputToFirstRpcMs: metric((result) => result.firstQuote?.durations.inputToFirstRpcMs),
      inputToQuoteDisplayedMs: metric((result) => result.firstQuote?.durations.inputToQuoteDisplayedMs),
      inputToActionReadyMs: metric((result) => result.firstQuote?.durations.inputToActionReadyMs),
      quoteWindowEncodedScriptBytes: metric(
        (result) => result.firstQuote?.requestWindows.inputToQuoteDisplayed.encodedLocalScriptBytes,
      ),
      quoteWindowRpcRequests: metric(
        (result) => result.firstQuote?.requestWindows.inputToQuoteDisplayed.rpc,
      ),
      postQuoteEncodedScriptBytes: metric(
        (result) => result.firstQuote?.requestWindows.postQuote.encodedLocalScriptBytes,
      ),
    },
  };
}

async function applyThrottle(context, page, throttle, cacheDisabled = true) {
  if (!throttle) return;
  const session = await context.newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.setCacheDisabled', { cacheDisabled });
  await session.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: throttle.latency,
    downloadThroughput: throttle.downloadThroughput,
    uploadThroughput: throttle.uploadThroughput,
  });
  await session.send('Emulation.setCPUThrottlingRate', { rate: throttle.cpuThrottlingRate });
}

function summarizeLocalResources(localDetails, predicate) {
  const details = localDetails.filter((request) => request.startTime !== null && predicate(request.startTime));
  const scripts = details.filter((request) => request.resourceType === 'script');
  return {
    local: details.length,
    scripts: scripts.length,
    encodedScriptBytes: scripts.reduce((total, request) => total + (request.encodedBodySize ?? 0), 0),
    localDetails: details,
  };
}

function summarizePostCoreLargeRuntime(localDetails, coreReadyMs) {
  if (coreReadyMs === null) return { starts: [], bursts: [] };
  const starts = localDetails
    .filter((request) => (
      request.resourceType === 'script'
      && request.startTime !== null
      && request.startTime > coreReadyMs
      && (request.encodedBodySize ?? 0) > LARGE_BACKGROUND_RUNTIME_MIN_BYTES
    ))
    .sort((left, right) => left.startTime - right.startTime);
  const bursts = [];
  for (let index = 0; index < starts.length; index += 1) {
    const concurrent = starts.slice(index + 1).filter((request) => (
      request.startTime - starts[index].startTime <= LARGE_BACKGROUND_RUNTIME_WINDOW_MS
    ));
    if (concurrent.length > 0) bursts.push([starts[index], ...concurrent]);
  }
  return { starts, bursts };
}

async function switchNetwork(page, target) {
  const targetName = target.name ?? EVM_CHAIN_NAMES[target.chainId];
  if (!targetName) throw new Error(`Unsupported switch target ${target.chainId ?? 'unknown'}`);
  await page.locator('button.chain-pill').click();
  const targetButton = page.locator('button.network-selection-item').filter({ hasText: targetName });
  await targetButton.waitFor({ state: 'visible', timeout: 5_000 });
  await targetButton.click();
  await page.waitForFunction(
    (name) => document.querySelector('button.chain-pill')?.textContent?.includes(name),
    targetName,
    { timeout: 5_000 },
  );
}

async function runFirstQuoteInteraction(page, profile, setRequestPhase, startedAt) {
  const inputName = profile.firstQuote.inputName;
  const outputName = profile.firstQuote.outputName;
  const amount = profile.firstQuote.amount;
  const input = page.locator(`input[name="${inputName}"]`);
  await input.waitFor({ state: 'visible', timeout: FIRST_QUOTE_TIMEOUT_MS });

  setRequestPhase('amount-intent');
  const inputStart = await page.evaluate(() => {
    performance.mark('first-quote-input-start');
    return {
      performanceMs: Math.round(performance.now()),
      mode: document.querySelector('[data-swap-mode]')?.getAttribute('data-swap-mode') ?? null,
      selectionReady:
        document.querySelector('[data-selection-ready]')?.getAttribute('data-selection-ready') === 'true',
    };
  });
  const inputStartWallMs = Date.now() - startedAt;
  await input.click();
  setRequestPhase('quote-window');
  await input.fill(amount);

  await page.waitForFunction(
    ({ expectedAmount, inputSelector, outputSelector }) => {
      const payInput = document.querySelector(inputSelector);
      const receiveInput = document.querySelector(outputSelector);
      const layout = document.querySelector('[data-swap-mode]');
      const outputValue = receiveInput instanceof HTMLInputElement ? receiveInput.value.trim() : '';
      return payInput instanceof HTMLInputElement
        && payInput.value === expectedAmount
        && outputValue !== ''
        && Number(outputValue.replace(',', '.')) > 0
        && layout?.getAttribute('data-quote-current') === 'true';
    },
    {
      expectedAmount: amount,
      inputSelector: `input[name="${inputName}"]`,
      outputSelector: `input[name="${outputName}"]`,
    },
    { timeout: FIRST_QUOTE_TIMEOUT_MS },
  );
  const quoteDisplayed = await page.evaluate(({ outputSelector }) => {
    const output = document.querySelector(outputSelector);
    performance.mark('first-quote-displayed');
    return {
      performanceMs: Math.round(performance.now()),
      outputAmount: output instanceof HTMLInputElement ? output.value : '',
      mode: document.querySelector('[data-swap-mode]')?.getAttribute('data-swap-mode') ?? null,
      quoteSource: document.querySelector('[data-quote-source]')?.getAttribute('data-quote-source') ?? null,
      status: document.querySelector('[data-swap-status]')?.getAttribute('data-swap-status') ?? null,
      selectionReady:
        document.querySelector('[data-selection-ready]')?.getAttribute('data-selection-ready') === 'true',
    };
  }, { outputSelector: `input[name="${outputName}"]` });
  const quoteDisplayedWallMs = Date.now() - startedAt;
  setRequestPhase('action-readiness');

  await page.waitForFunction(
    () => {
      const action = document.querySelector('button.swap-cta');
      return action instanceof HTMLButtonElement && action.getAttribute('aria-busy') !== 'true';
    },
    undefined,
    { timeout: FIRST_QUOTE_TIMEOUT_MS },
  );
  const actionReady = await page.evaluate(() => {
    const action = document.querySelector('button.swap-cta');
    performance.mark('first-quote-action-ready');
    return {
      performanceMs: Math.round(performance.now()),
      text: action?.textContent?.trim() ?? '',
      disabled: action instanceof HTMLButtonElement ? action.disabled : null,
      status: document.querySelector('[data-swap-status]')?.getAttribute('data-swap-status') ?? null,
    };
  });
  const actionReadyWallMs = Date.now() - startedAt;

  setRequestPhase('post-quote');
  await page.waitForTimeout(profile.firstQuote.postObservationMs ?? FIRST_QUOTE_POST_OBSERVATION_MS);
  return {
    amount,
    inputName,
    outputName,
    inputStart,
    inputStartWallMs,
    quoteDisplayed,
    quoteDisplayedWallMs,
    actionReady,
    actionReadyWallMs,
  };
}

async function runProfile(profile) {
  console.log(`[measure:first-screen] start ${profile.name}`);
  const browser = await chromium.launch({ headless: true });
  try {
  const context = await browser.newContext(profile.contextOptions);
  await context.addInitScript(installPerformanceObservers);
  if (profile.install) await context.addInitScript(profile.install, profile.installOptions);
  const page = await context.newPage();
  await applyThrottle(context, page, profile.throttle, profile.cacheDisabled ?? Boolean(profile.throttle));
  const startedAt = Date.now();
  const requests = [];
  const requestEntries = new WeakMap();
  const failed = [];
  const consoleErrors = [];
  let requestPhase = 'startup';
  const setRequestPhase = (phase) => {
    requestPhase = phase;
  };

  page.on('request', (request) => {
    const rpcCalls = parseJsonRpc(request.postData());
    const entry = {
      atMs: Date.now() - startedAt,
      finishedAtMs: null,
      phase: requestPhase,
      url: request.url(),
      method: request.method(),
      resourceType: request.resourceType(),
      isLocal: isLocalRequest(request.url()),
      isRpc: rpcCalls.length > 0,
      isHttpApi: isHttpApiRequest(request),
      rpcCalls,
    };
    requests.push(entry);
    requestEntries.set(request, entry);
  });
  page.on('requestfinished', (request) => {
    const entry = requestEntries.get(request);
    if (entry) entry.finishedAtMs = Date.now() - startedAt;
  });

  page.on('requestfailed', (request) => {
    const entry = requestEntries.get(request);
    if (entry) entry.finishedAtMs = Date.now() - startedAt;
    failed.push({
      url: request.url(),
      failure: request.failure()?.errorText,
    });
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    const sourceUrl = message.location().url;
    const isExternalResourceFailure = text.startsWith('Failed to load resource:')
      && sourceUrl
      && !isLocalRequest(sourceUrl);
    if (!isExternalResourceFailure) consoleErrors.push(text);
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
  let switchStartMs = null;
  if (profile.switchTarget) {
    await page.waitForTimeout(1_000);
    switchStartMs = await page.evaluate(() => {
      performance.mark('evm-chain-switch-start');
      return Math.round(performance.now());
    });
    await switchNetwork(page, profile.switchTarget);
  }
  const firstQuoteInteraction = profile.firstQuote
    ? await runFirstQuoteInteraction(page, profile, setRequestPhase, startedAt)
    : null;
  if (!firstQuoteInteraction) await page.waitForTimeout(3_000);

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
      observedAtMs: Math.round(performance.now()),
      metrics: window.__wFirstScreenMetrics ?? { lcpMs: null, cls: 0, longTasks: [] },
    };
  });

  const rpcRequests = requests.filter((request) => request.isRpc);
  const localRequests = requests.filter((request) => request.isLocal);
  const httpApiRequests = requests.filter((request) => request.isHttpApi);
  const localResourceQueues = new Map();
  for (const resource of performanceData.resources) {
    if (!resource.name.startsWith(`${targetOrigin}/`) && resource.name !== targetOrigin) continue;
    const queue = localResourceQueues.get(resource.name) ?? [];
    queue.push(resource);
    localResourceQueues.set(resource.name, queue);
  }
  const localDetails = localRequests.map((request) => {
    const resource = localResourceQueues.get(request.url)?.shift();
    return {
      atMs: request.atMs,
      finishedAtMs: request.finishedAtMs,
      phase: request.phase,
      startTime: resource?.startTime ?? null,
      url: request.url,
      method: request.method,
      resourceType: request.resourceType,
      transferSize: resource?.transferSize ?? null,
      encodedBodySize: resource?.encodedBodySize ?? null,
      decodedBodySize: resource?.decodedBodySize ?? null,
    };
  });
  const forbiddenLocalResources = localDetails.filter((request) => {
    if (profile.firstQuote && request.phase !== 'startup') return false;
    if (profile.forbiddenPatterns.some((pattern) => pattern.test(request.url))) return true;
    if (switchStartMs === null || request.startTime === null) return false;
    const scopedPatterns = request.startTime < switchStartMs
      ? profile.beforeSwitchForbiddenPatterns ?? []
      : profile.switchForbiddenPatterns ?? [];
    return scopedPatterns.some((pattern) => pattern.test(request.url));
  });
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
  const lcpCutoffMs = performanceData.metrics.lcpMs;
  const coreToLcpResources = performanceData.swapCoreReadyMs !== null
    && lcpCutoffMs !== null
    && lcpCutoffMs >= performanceData.swapCoreReadyMs
    ? summarizeLocalResources(
        localDetails,
        (startTime) => startTime > performanceData.swapCoreReadyMs && startTime <= lcpCutoffMs,
      )
    : summarizeLocalResources([], () => false);
  const postLcpStartMs = Math.max(
    performanceData.swapCoreReadyMs ?? 0,
    lcpCutoffMs ?? performanceData.swapCoreReadyMs ?? 0,
  );
  const postLcpResources = summarizeLocalResources(
    localDetails,
    (startTime) => startTime > postLcpStartMs && startTime <= performanceData.observedAtMs,
  );
  const viemCryptoBeforeLcp = lcpCutoffMs === null
    ? []
    : localDetails.filter((request) => (
        request.startTime !== null
        && request.startTime <= lcpCutoffMs
        && viemRuntimePatterns.some((pattern) => pattern.test(request.url))
      ));
  const switchResources = switchStartMs === null
    ? null
    : summarizeLocalResources(
        localDetails,
        (startTime) => startTime >= switchStartMs && startTime <= performanceData.observedAtMs,
      );
  const postCoreLargeRuntime = summarizePostCoreLargeRuntime(
    localDetails,
    performanceData.swapCoreReadyMs,
  );
  let firstQuote = null;
  if (firstQuoteInteraction) {
    const localDetailsByUrl = new Map();
    for (const detail of localDetails) {
      const queue = localDetailsByUrl.get(detail.url) ?? [];
      queue.push(detail);
      localDetailsByUrl.set(detail.url, queue);
    }
    const measuredRequests = requests.map((request) => {
      const localDetail = request.isLocal ? localDetailsByUrl.get(request.url)?.shift() : undefined;
      return {
        ...request,
        encodedBodySize: localDetail?.encodedBodySize ?? null,
        transferSize: localDetail?.transferSize ?? null,
      };
    });
    const inputStartWallMs = firstQuoteInteraction.inputStartWallMs;
    const quoteDisplayedWallMs = firstQuoteInteraction.quoteDisplayedWallMs;
    const actionReadyWallMs = firstQuoteInteraction.actionReadyWallMs;
    const firstLocalScript = measuredRequests.find((request) => (
      request.atMs >= inputStartWallMs
      && request.isLocal
      && request.resourceType === 'script'
    ));
    const firstRpc = measuredRequests.find((request) => (
      request.atMs >= inputStartWallMs && request.isRpc
    ));
    const inputToQuoteDisplayed = summarizeMeasuredRequestWindow(
      measuredRequests,
      inputStartWallMs,
      quoteDisplayedWallMs,
    );
    const inputToActionReady = summarizeMeasuredRequestWindow(
      measuredRequests,
      inputStartWallMs,
      actionReadyWallMs,
    );
    const postQuote = summarizeMeasuredRequestWindow(
      measuredRequests,
      quoteDisplayedWallMs,
      Date.now() - startedAt,
    );
    const navigationRequestStartMs = measuredRequests.find(
      (request) => request.resourceType === 'document',
    )?.atMs ?? 0;
    const postLcpRequestStartMs = navigationRequestStartMs + (performanceData.metrics.lcpMs ?? 0);
    const postLcp = summarizeMeasuredRequestWindow(
      measuredRequests,
      postLcpRequestStartMs,
      Date.now() - startedAt,
    );
    firstQuote = {
      amount: firstQuoteInteraction.amount,
      inputName: firstQuoteInteraction.inputName,
      outputName: firstQuoteInteraction.outputName,
      initialMode: firstQuoteInteraction.inputStart.mode,
      displayedMode: firstQuoteInteraction.quoteDisplayed.mode,
      quoteSource: firstQuoteInteraction.quoteDisplayed.quoteSource,
      outputAmount: firstQuoteInteraction.quoteDisplayed.outputAmount,
      selectionReadyAtInput: firstQuoteInteraction.inputStart.selectionReady,
      selectionReadyAtDisplay: firstQuoteInteraction.quoteDisplayed.selectionReady,
      statusAtDisplay: firstQuoteInteraction.quoteDisplayed.status,
      action: firstQuoteInteraction.actionReady,
      marks: {
        inputStartMs: firstQuoteInteraction.inputStart.performanceMs,
        firstLocalScriptStartMs: firstLocalScript
          ? firstQuoteInteraction.inputStart.performanceMs + firstLocalScript.atMs - inputStartWallMs
          : null,
        firstRpcStartMs: firstRpc
          ? firstQuoteInteraction.inputStart.performanceMs + firstRpc.atMs - inputStartWallMs
          : null,
        quoteDisplayedMs: firstQuoteInteraction.quoteDisplayed.performanceMs,
        actionReadyMs: firstQuoteInteraction.actionReady.performanceMs,
      },
      durations: calculateFirstQuoteDurations({
        inputStartMs: firstQuoteInteraction.inputStart.performanceMs,
        firstLocalScriptStartMs: firstLocalScript
          ? firstQuoteInteraction.inputStart.performanceMs + firstLocalScript.atMs - inputStartWallMs
          : null,
        firstRpcStartMs: firstRpc
          ? firstQuoteInteraction.inputStart.performanceMs + firstRpc.atMs - inputStartWallMs
          : null,
        quoteDisplayedMs: firstQuoteInteraction.quoteDisplayed.performanceMs,
        actionReadyMs: firstQuoteInteraction.actionReady.performanceMs,
      }),
      requestWindows: {
        inputToQuoteDisplayed,
        inputToActionReady,
        postQuote,
        postLcp,
      },
      overlappingBackgroundFeatures: findOverlappingBackgroundFeatures(
        inputToActionReady.details,
      ),
    };
  }

  const result = {
    name: profile.name,
    ecosystem: profile.ecosystem,
    chainId: profile.chainId ?? null,
    measurementMode: profile.firstQuote
      ? 'first-quote'
      : profile.switchTarget ? 'warm-network-switch' : 'cold-start',
    targetUrl,
    throttle: profile.throttle ?? null,
    cacheDisabled: profile.cacheDisabled ?? Boolean(profile.throttle),
    domContentLoadedWallMs,
    firstShellVisibleWallMs,
    loadWallMs,
    paint: performanceData.paints,
    firstPaintMs: summarizePaint(performanceData.paints, 'first-paint'),
    firstContentfulPaintMs: summarizePaint(performanceData.paints, 'first-contentful-paint'),
    largestContentfulPaintMs: performanceData.metrics.lcpMs,
    cumulativeLayoutShift: Number(performanceData.metrics.cls.toFixed(4)),
    layoutShifts: performanceData.metrics.layoutShifts,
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
    resourcePhases: {
      coreToLcp: coreToLcpResources,
      postLcp: postLcpResources,
    },
    viemCryptoBeforeLcp,
    postCoreLargeRuntime,
    firstQuote,
    chainSwitch: switchResources
      ? {
          fromNetwork: profile.networkName,
          toNetwork: profile.switchTarget.name ?? EVM_CHAIN_NAMES[profile.switchTarget.chainId],
          fromChainId: profile.chainId ?? null,
          toChainId: profile.switchTarget.chainId ?? null,
          cacheMode: 'warm',
          startTimeMs: switchStartMs,
          ...switchResources,
        }
      : null,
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
    forbiddenPatterns: [...ecosystemResourcePatterns, ...userIntentResourcePatterns],
    requiredPatterns: [],
    expectedCore: false,
  },
  {
    name: 'mobile-no-wallet-fast4g',
    ecosystem: 'none',
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    forbiddenPatterns: [...ecosystemResourcePatterns, ...userIntentResourcePatterns],
    requiredPatterns: [],
    expectedCore: false,
  },
  {
    name: 'mobile-bsc-unconnected-fast4g',
    ecosystem: 'evm',
    networkName: 'BSC',
    chainId: 56,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: false, chainId: 56 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-bsc-authorized-fast4g',
    ecosystem: 'evm',
    networkName: 'BSC',
    chainId: 56,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 56 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-base-unconnected-fast4g',
    ecosystem: 'evm',
    networkName: 'Base',
    chainId: 8453,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: false, chainId: 8453 },
    forbiddenPatterns: routeFiOnlyColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-base-authorized-fast4g',
    ecosystem: 'evm',
    networkName: 'Base',
    chainId: 8453,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 8453 },
    forbiddenPatterns: routeFiOnlyColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-ethereum-unconnected-fast4g',
    ecosystem: 'evm',
    networkName: 'Ethereum',
    chainId: 1,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: false, chainId: 1 },
    forbiddenPatterns: routeFiOnlyColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-ethereum-authorized-fast4g',
    ecosystem: 'evm',
    networkName: 'Ethereum',
    chainId: 1,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 1 },
    forbiddenPatterns: routeFiOnlyColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-arbitrum-unconnected-fast4g',
    ecosystem: 'evm',
    networkName: 'Arbitrum One',
    chainId: 42161,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: false, chainId: 42161 },
    forbiddenPatterns: routeFiOnlyColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-arbitrum-authorized-fast4g',
    ecosystem: 'evm',
    networkName: 'Arbitrum One',
    chainId: 42161,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 42161 },
    forbiddenPatterns: routeFiOnlyColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-pgp-unconnected-fast4g',
    ecosystem: 'evm',
    networkName: 'PGP',
    chainId: 860621,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: false, chainId: 860621 },
    forbiddenPatterns: pgpColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-pgp-authorized-fast4g',
    ecosystem: 'evm',
    networkName: 'PGP',
    chainId: 860621,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 860621 },
    forbiddenPatterns: pgpColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-xlayer-unconnected-fast4g',
    ecosystem: 'evm',
    networkName: 'X Layer',
    chainId: 196,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: false, chainId: 196 },
    forbiddenPatterns: xLayerColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-xlayer-authorized-fast4g',
    ecosystem: 'evm',
    networkName: 'X Layer',
    chainId: 196,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 196 },
    forbiddenPatterns: xLayerColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-robinhood-unconnected-fast4g',
    ecosystem: 'evm',
    networkName: 'Robinhood',
    chainId: 4663,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: false, chainId: 4663 },
    forbiddenPatterns: routeFiOnlyColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-robinhood-authorized-fast4g',
    ecosystem: 'evm',
    networkName: 'Robinhood',
    chainId: 4663,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 4663 },
    forbiddenPatterns: routeFiOnlyColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-bsc-to-base-warm-fast4g',
    ecosystem: 'evm',
    networkName: 'BSC',
    chainId: 56,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 56 },
    switchTarget: { chainId: 8453 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-base-to-bsc-warm-fast4g',
    ecosystem: 'evm',
    networkName: 'Base',
    chainId: 8453,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 8453 },
    switchTarget: { chainId: 56 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-bsc-to-ethereum-warm-fast4g',
    ecosystem: 'evm',
    networkName: 'BSC',
    chainId: 56,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 56 },
    switchTarget: { chainId: 1 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-base-to-ethereum-warm-fast4g',
    ecosystem: 'evm',
    networkName: 'Base',
    chainId: 8453,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 8453 },
    switchTarget: { chainId: 1 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-ethereum-to-bsc-warm-fast4g',
    ecosystem: 'evm',
    networkName: 'Ethereum',
    chainId: 1,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 1 },
    switchTarget: { chainId: 56 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-ethereum-to-base-warm-fast4g',
    ecosystem: 'evm',
    networkName: 'Ethereum',
    chainId: 1,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 1 },
    switchTarget: { chainId: 8453 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-bsc-to-arbitrum-warm-fast4g',
    ecosystem: 'evm',
    networkName: 'BSC',
    chainId: 56,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 56 },
    switchTarget: { chainId: 42161 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-arbitrum-to-bsc-warm-fast4g',
    ecosystem: 'evm',
    networkName: 'Arbitrum One',
    chainId: 42161,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 42161 },
    switchTarget: { chainId: 56 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-base-to-arbitrum-warm-fast4g',
    ecosystem: 'evm',
    networkName: 'Base',
    chainId: 8453,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 8453 },
    switchTarget: { chainId: 42161 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-arbitrum-to-base-warm-fast4g',
    ecosystem: 'evm',
    networkName: 'Arbitrum One',
    chainId: 42161,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 42161 },
    switchTarget: { chainId: 8453 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-ethereum-to-arbitrum-warm-fast4g',
    ecosystem: 'evm',
    networkName: 'Ethereum',
    chainId: 1,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 1 },
    switchTarget: { chainId: 42161 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  {
    name: 'mobile-arbitrum-to-ethereum-warm-fast4g',
    ecosystem: 'evm',
    networkName: 'Arbitrum One',
    chainId: 42161,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 42161 },
    switchTarget: { chainId: 1 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  },
  ...[
    { fromName: 'BSC', fromSlug: 'bsc', fromChainId: 56, toName: 'PGP', toSlug: 'pgp', toChainId: 860621 },
    { fromName: 'PGP', fromSlug: 'pgp', fromChainId: 860621, toName: 'BSC', toSlug: 'bsc', toChainId: 56 },
    { fromName: 'Base', fromSlug: 'base', fromChainId: 8453, toName: 'PGP', toSlug: 'pgp', toChainId: 860621 },
    { fromName: 'PGP', fromSlug: 'pgp', fromChainId: 860621, toName: 'Base', toSlug: 'base', toChainId: 8453 },
    { fromName: 'Ethereum', fromSlug: 'ethereum', fromChainId: 1, toName: 'PGP', toSlug: 'pgp', toChainId: 860621 },
    { fromName: 'PGP', fromSlug: 'pgp', fromChainId: 860621, toName: 'Ethereum', toSlug: 'ethereum', toChainId: 1 },
    { fromName: 'Arbitrum One', fromSlug: 'arbitrum', fromChainId: 42161, toName: 'PGP', toSlug: 'pgp', toChainId: 860621 },
    { fromName: 'PGP', fromSlug: 'pgp', fromChainId: 860621, toName: 'Arbitrum One', toSlug: 'arbitrum', toChainId: 42161 },
    { fromName: 'BSC', fromSlug: 'bsc', fromChainId: 56, toName: 'X Layer', toSlug: 'xlayer', toChainId: 196 },
    { fromName: 'X Layer', fromSlug: 'xlayer', fromChainId: 196, toName: 'BSC', toSlug: 'bsc', toChainId: 56 },
    { fromName: 'Base', fromSlug: 'base', fromChainId: 8453, toName: 'X Layer', toSlug: 'xlayer', toChainId: 196 },
    { fromName: 'X Layer', fromSlug: 'xlayer', fromChainId: 196, toName: 'Base', toSlug: 'base', toChainId: 8453 },
    { fromName: 'Ethereum', fromSlug: 'ethereum', fromChainId: 1, toName: 'X Layer', toSlug: 'xlayer', toChainId: 196 },
    { fromName: 'X Layer', fromSlug: 'xlayer', fromChainId: 196, toName: 'Ethereum', toSlug: 'ethereum', toChainId: 1 },
    { fromName: 'Arbitrum One', fromSlug: 'arbitrum', fromChainId: 42161, toName: 'X Layer', toSlug: 'xlayer', toChainId: 196 },
    { fromName: 'X Layer', fromSlug: 'xlayer', fromChainId: 196, toName: 'Arbitrum One', toSlug: 'arbitrum', toChainId: 42161 },
    { fromName: 'BSC', fromSlug: 'bsc', fromChainId: 56, toName: 'Robinhood', toSlug: 'robinhood', toChainId: 4663 },
    { fromName: 'Robinhood', fromSlug: 'robinhood', fromChainId: 4663, toName: 'BSC', toSlug: 'bsc', toChainId: 56 },
    { fromName: 'Base', fromSlug: 'base', fromChainId: 8453, toName: 'Robinhood', toSlug: 'robinhood', toChainId: 4663 },
    { fromName: 'Robinhood', fromSlug: 'robinhood', fromChainId: 4663, toName: 'Base', toSlug: 'base', toChainId: 8453 },
    { fromName: 'Ethereum', fromSlug: 'ethereum', fromChainId: 1, toName: 'Robinhood', toSlug: 'robinhood', toChainId: 4663 },
    { fromName: 'Robinhood', fromSlug: 'robinhood', fromChainId: 4663, toName: 'Ethereum', toSlug: 'ethereum', toChainId: 1 },
    { fromName: 'Arbitrum One', fromSlug: 'arbitrum', fromChainId: 42161, toName: 'Robinhood', toSlug: 'robinhood', toChainId: 4663 },
    { fromName: 'Robinhood', fromSlug: 'robinhood', fromChainId: 4663, toName: 'Arbitrum One', toSlug: 'arbitrum', toChainId: 42161 },
  ].map(({ fromName, fromSlug, fromChainId, toName, toSlug, toChainId }) => ({
    name: `mobile-${fromSlug}-to-${toSlug}-warm-fast4g`,
    ecosystem: 'evm',
    networkName: fromName,
    chainId: fromChainId,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: fromChainId },
    switchTarget: { name: toName, chainId: toChainId },
    forbiddenPatterns: userIntentResourcePatterns,
    beforeSwitchForbiddenPatterns: chainColdForbiddenPatterns(fromChainId),
    switchForbiddenPatterns: chainColdForbiddenPatterns(toChainId),
    requiredPatterns: [/EvmShell/i, /SwapPage/i],
    expectedCore: true,
  })),
  {
    name: 'mobile-solana-unconnected-fast4g',
    ecosystem: 'solana',
    networkName: 'Solana',
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: {
      networkKind: 'solana',
      chainId: 1,
      includeEvm: false,
      includeSolana: true,
      solanaAuthorized: false,
    },
    forbiddenPatterns: solanaColdForbiddenPatterns,
    requiredPatterns: [/SolanaShell/i],
    expectedCore: true,
  },
  {
    name: 'mobile-solana-authorized-fast4g',
    ecosystem: 'solana',
    networkName: 'Solana',
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: {
      networkKind: 'solana',
      chainId: 1,
      includeEvm: false,
      includeSolana: true,
      solanaAuthorized: true,
    },
    forbiddenPatterns: solanaColdForbiddenPatterns,
    requiredPatterns: [/SolanaShell/i],
    expectedCore: true,
  },
  {
    name: 'mobile-solana-to-ethereum-warm-fast4g',
    ecosystem: 'cross',
    networkName: 'Solana',
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: {
      networkKind: 'solana',
      chainId: 1,
      evmAuthorized: true,
      includeSolana: true,
      solanaAuthorized: true,
    },
    switchTarget: { name: 'Ethereum', chainId: 1 },
    forbiddenPatterns: userIntentResourcePatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /SolanaShell/i],
    expectedCore: true,
  },
  {
    name: 'mobile-ethereum-to-solana-warm-fast4g',
    ecosystem: 'cross',
    networkName: 'Ethereum',
    chainId: 1,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: {
      networkKind: 'evm',
      chainId: 1,
      evmAuthorized: true,
      includeSolana: true,
      solanaAuthorized: true,
    },
    switchTarget: { name: 'Solana' },
    forbiddenPatterns: userIntentResourcePatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /SolanaShell/i],
    expectedCore: true,
  },
  {
    name: 'mobile-solana-to-arbitrum-warm-fast4g',
    ecosystem: 'cross',
    networkName: 'Solana',
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: {
      networkKind: 'solana',
      chainId: 42161,
      evmAuthorized: true,
      includeSolana: true,
      solanaAuthorized: true,
    },
    switchTarget: { name: 'Arbitrum One', chainId: 42161 },
    forbiddenPatterns: userIntentResourcePatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /SolanaShell/i],
    expectedCore: true,
  },
  {
    name: 'mobile-arbitrum-to-solana-warm-fast4g',
    ecosystem: 'cross',
    networkName: 'Arbitrum One',
    chainId: 42161,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: {
      networkKind: 'evm',
      chainId: 42161,
      evmAuthorized: true,
      includeSolana: true,
      solanaAuthorized: true,
    },
    switchTarget: { name: 'Solana' },
    forbiddenPatterns: userIntentResourcePatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /SolanaShell/i],
    expectedCore: true,
  },
  {
    name: 'mobile-solana-to-pgp-warm-fast4g',
    ecosystem: 'cross',
    networkName: 'Solana',
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: {
      networkKind: 'solana',
      chainId: 860621,
      evmAuthorized: true,
      includeSolana: true,
      solanaAuthorized: true,
    },
    switchTarget: { name: 'PGP', chainId: 860621 },
    forbiddenPatterns: userIntentResourcePatterns,
    switchForbiddenPatterns: pgpColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /SolanaShell/i],
    expectedCore: true,
  },
  {
    name: 'mobile-pgp-to-solana-warm-fast4g',
    ecosystem: 'cross',
    networkName: 'PGP',
    chainId: 860621,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: {
      networkKind: 'evm',
      chainId: 860621,
      evmAuthorized: true,
      includeSolana: true,
      solanaAuthorized: true,
    },
    switchTarget: { name: 'Solana' },
    forbiddenPatterns: userIntentResourcePatterns,
    beforeSwitchForbiddenPatterns: pgpColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /SolanaShell/i],
    expectedCore: true,
  },
  {
    name: 'mobile-solana-to-xlayer-warm-fast4g',
    ecosystem: 'cross',
    networkName: 'Solana',
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: {
      networkKind: 'solana',
      chainId: 196,
      evmAuthorized: true,
      includeSolana: true,
      solanaAuthorized: true,
    },
    switchTarget: { name: 'X Layer', chainId: 196 },
    forbiddenPatterns: userIntentResourcePatterns,
    switchForbiddenPatterns: xLayerColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /SolanaShell/i],
    expectedCore: true,
  },
  {
    name: 'mobile-xlayer-to-solana-warm-fast4g',
    ecosystem: 'cross',
    networkName: 'X Layer',
    chainId: 196,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: {
      networkKind: 'evm',
      chainId: 196,
      evmAuthorized: true,
      includeSolana: true,
      solanaAuthorized: true,
    },
    switchTarget: { name: 'Solana' },
    forbiddenPatterns: userIntentResourcePatterns,
    beforeSwitchForbiddenPatterns: xLayerColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /SolanaShell/i],
    expectedCore: true,
  },
  {
    name: 'mobile-solana-to-robinhood-warm-fast4g',
    ecosystem: 'cross',
    networkName: 'Solana',
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: {
      networkKind: 'solana',
      chainId: 4663,
      evmAuthorized: true,
      includeSolana: true,
      solanaAuthorized: true,
    },
    switchTarget: { name: 'Robinhood', chainId: 4663 },
    forbiddenPatterns: userIntentResourcePatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /SolanaShell/i],
    expectedCore: true,
  },
  {
    name: 'mobile-robinhood-to-solana-warm-fast4g',
    ecosystem: 'cross',
    networkName: 'Robinhood',
    chainId: 4663,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    cacheDisabled: false,
    install: installWalletProviders,
    installOptions: {
      networkKind: 'evm',
      chainId: 4663,
      evmAuthorized: true,
      includeSolana: true,
      solanaAuthorized: true,
    },
    switchTarget: { name: 'Solana' },
    forbiddenPatterns: userIntentResourcePatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /SolanaShell/i],
    expectedCore: true,
  },
];
const firstQuoteProfiles = [
  {
    name: 'mobile-bsc-unconnected-first-quote-fast4g',
    ecosystem: 'evm',
    networkName: 'BSC',
    chainId: 56,
    contextOptions: { ...mobileDevice },
    throttle: fast4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: false, chainId: 56 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /swap-refresh-runtime/i, /evm-viem/i],
    expectedCore: true,
    firstQuote: {
      inputName: 'swap-pay-amount',
      outputName: 'swap-receive-amount',
      amount: '0.01',
    },
  },
  {
    name: 'mobile-bsc-unconnected-first-quote-slow4g',
    ecosystem: 'evm',
    networkName: 'BSC',
    chainId: 56,
    contextOptions: { ...mobileDevice },
    throttle: slow4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: false, chainId: 56 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /swap-refresh-runtime/i, /evm-viem/i],
    expectedCore: true,
    firstQuote: {
      inputName: 'swap-pay-amount',
      outputName: 'swap-receive-amount',
      amount: '0.01',
    },
  },
  {
    name: 'mobile-bsc-authorized-first-quote-slow4g',
    ecosystem: 'evm',
    networkName: 'BSC',
    chainId: 56,
    contextOptions: { ...mobileDevice },
    throttle: slow4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: true, chainId: 56 },
    forbiddenPatterns: nativeDefaultEvmForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /swap-refresh-runtime/i, /evm-viem/i],
    expectedCore: true,
    firstQuote: {
      inputName: 'swap-pay-amount',
      outputName: 'swap-receive-amount',
      amount: '0.01',
    },
  },
  {
    name: 'mobile-base-unconnected-first-quote-slow4g',
    ecosystem: 'evm',
    networkName: 'Base',
    chainId: 8453,
    contextOptions: { ...mobileDevice },
    throttle: slow4g,
    install: installWalletProviders,
    installOptions: { networkKind: 'evm', evmAuthorized: false, chainId: 8453 },
    forbiddenPatterns: routeFiOnlyColdForbiddenPatterns,
    requiredPatterns: [/EvmShell/i, /SwapPage/i, /swap-refresh-runtime/i, /evm-viem/i],
    expectedCore: true,
    firstQuote: {
      inputName: 'swap-pay-amount',
      outputName: 'swap-receive-amount',
      amount: '0.001',
    },
  },
];
const availableProfiles = firstQuoteMeasurement ? firstQuoteProfiles : profiles;
const selectedProfiles = requestedProfileName
  ? availableProfiles.filter((profile) => profile.name === requestedProfileName)
  : availableProfiles;
if (!selectedProfiles.length) {
  throw new Error(`Unknown ${firstQuoteMeasurement ? 'first-quote' : 'first-screen'} profile: ${requestedProfileName}`);
}
const results = [];
for (const profile of selectedProfiles) {
  for (let sample = 1; sample <= sampleCount; sample += 1) {
    const result = await runProfile(profile);
    results.push({ ...result, sample });
  }
}
const summaries = selectedProfiles.map((profile) =>
  summarizeProfileSamples(results.filter((result) => result.name === profile.name)),
);

mkdirSync(resolve('.tmp'), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify({
  generatedAt: new Date().toISOString(),
  sampleCount,
  groups: {
    coldStarts: summaries.filter((summary) => summary.measurementMode === 'cold-start'),
    warmNetworkSwitches: summaries.filter((summary) => summary.measurementMode === 'warm-network-switch'),
    firstQuotes: summaries.filter((summary) => summary.measurementMode === 'first-quote'),
  },
  results,
}, null, 2)}\n`);

for (const result of results) {
  const formatMs = (value) => value === null ? 'n/a' : `${value}ms`;
  console.log(
    [
      `[${result.name}#${result.sample}]`,
      `shell=${result.firstShellVisibleWallMs}ms`,
      `fcp=${formatMs(result.firstContentfulPaintMs)}`,
      `lcp=${formatMs(result.largestContentfulPaintMs)}`,
      `core=${formatMs(result.swapCoreReadyMs)}`,
      `coreJs=${(result.coreResources.encodedScriptBytes / 1024).toFixed(2)}KiB/${result.coreResources.scripts}`,
      `coreToLcpJs=${(result.resourcePhases.coreToLcp.encodedScriptBytes / 1024).toFixed(2)}KiB`,
      `postLcpJs=${(result.resourcePhases.postLcp.encodedScriptBytes / 1024).toFixed(2)}KiB`,
      `viemBeforeLcp=${result.viemCryptoBeforeLcp.length}`,
      `largeRuntimeBursts=${result.postCoreLargeRuntime.bursts.length}`,
      result.firstQuote
        ? `firstQuote=${result.firstQuote.durations.inputToQuoteDisplayedMs ?? 'n/a'}ms`
        : '',
      result.firstQuote
        ? `actionReady=${result.firstQuote.durations.inputToActionReadyMs ?? 'n/a'}ms`
        : '',
      result.firstQuote
        ? `quoteJs=${(result.firstQuote.requestWindows.inputToQuoteDisplayed.encodedLocalScriptBytes / 1024).toFixed(2)}KiB/${result.firstQuote.requestWindows.inputToQuoteDisplayed.scripts}`
        : '',
      result.firstQuote
        ? `quoteRpc=${result.firstQuote.requestWindows.inputToQuoteDisplayed.rpc}`
        : '',
      result.firstQuote?.overlappingBackgroundFeatures.length
        ? `quoteOverlap=${result.firstQuote.overlappingBackgroundFeatures.join(',')}`
        : '',
      result.chainSwitch
        ? `switchJs=${(result.chainSwitch.encodedScriptBytes / 1024).toFixed(2)}KiB/${result.chainSwitch.scripts}`
        : '',
      `load=${result.loadWallMs}ms`,
      `rpc=${result.requests.rpc}`,
      `httpApi=${result.requests.httpApi}`,
      `forbiddenLocal=${result.requests.forbiddenLocalResources.length}`,
      `missingRequired=${result.requests.missingRequiredResources.length}`,
      `consoleErrors=${result.consoleErrors.length}`,
      `overflow=${result.layout.hasHorizontalOverflow}`,
    ].filter(Boolean).join(' '),
  );
}
if (sampleCount > 1) {
  for (const summary of summaries) {
    const coreReady = summary.median.swapCoreReadyMs === null
      ? 'n/a'
      : `${summary.median.swapCoreReadyMs}ms`;
    console.log(
      [
        `[${summary.name}:median/${summary.samples}]`,
        `core=${coreReady}`,
        `coreJs=${((summary.median.coreEncodedScriptBytes ?? 0) / 1024).toFixed(2)}KiB/${summary.median.coreScriptRequests ?? 0}`,
        `coreToLcpJs=${((summary.median.coreToLcpEncodedScriptBytes ?? 0) / 1024).toFixed(2)}KiB`,
        `postLcpJs=${((summary.median.postLcpEncodedScriptBytes ?? 0) / 1024).toFixed(2)}KiB`,
        `viemBeforeLcp=${summary.median.viemCryptoBeforeLcp ?? 0}`,
        `largeRuntimeBursts=${summary.median.postCoreLargeRuntimeBurstCount ?? 0}`,
        summary.measurementMode === 'first-quote'
          ? `firstQuote=${summary.median.inputToQuoteDisplayedMs ?? 'n/a'}ms`
          : '',
        summary.measurementMode === 'first-quote'
          ? `actionReady=${summary.median.inputToActionReadyMs ?? 'n/a'}ms`
          : '',
        summary.measurementMode === 'first-quote'
          ? `quoteJs=${((summary.median.quoteWindowEncodedScriptBytes ?? 0) / 1024).toFixed(2)}KiB`
          : '',
        summary.measurementMode === 'first-quote'
          ? `quoteRpc=${summary.median.quoteWindowRpcRequests ?? 0}`
          : '',
        summary.measurementMode === 'warm-network-switch'
          ? `switchJs=${((summary.median.chainSwitchEncodedScriptBytes ?? 0) / 1024).toFixed(2)}KiB/${summary.median.chainSwitchScriptRequests ?? 0}`
          : '',
      ].filter(Boolean).join(' '),
    );
  }
}
console.log(`Wrote ${outputPath}`);

const failedProfiles = results.filter((result) =>
  result.requests.forbiddenLocalResources.length > 0
  || result.requests.missingRequiredResources.length > 0
  || result.consoleErrors.length > 0
  || result.postCoreLargeRuntime.bursts.length > 0
  || result.layout.hasHorizontalOverflow,
);
if (failedProfiles.length > 0) {
  throw new Error(
    `${firstQuoteMeasurement ? 'First-quote' : 'First-screen'} boundary failed: `
      + failedProfiles.map((result) => result.name).join(', '),
  );
}
