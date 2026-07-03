import { chromium, devices } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const targetUrl = process.env.FIRST_SCREEN_URL ?? 'http://127.0.0.1:4173/';
const targetOrigin = new URL(targetUrl).origin;
const outputPath = resolve('.tmp/first-screen-load-latest.json');
const MULTICALL3_AGGREGATE3_SELECTOR = '0x82ad56cb';
const forbiddenLocalResourcePatterns = [
  /EvmShell/i,
  /SwapPage/i,
  /evm-viem/i,
  /evm-runtime/i,
  /SolanaShellEntry/i,
  /SolanaShell/i,
];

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

async function runProfile(name, contextOptions) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const startedAt = Date.now();
  const requests = [];
  const failed = [];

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

  const wallStart = Date.now();
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  const domContentLoadedWallMs = Date.now() - wallStart;
  await page.waitForFunction(
    () => {
      const bodyText = document.body.textContent ?? '';
      return (
        /兑换|兌換|Swap|请用 DApp 浏览器访问|請用 DApp 瀏覽器訪問|Please open with a DApp browser|Solana 交易界面加载失败|Solana 交易介面載入失敗|Solana interface failed to load|暂不支持该 EVM 网络|暫不支援該 EVM 網路|Unsupported EVM network/i.test(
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
    };
  });

  await browser.close();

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
      url: request.url,
      method: request.method,
      resourceType: request.resourceType,
      transferSize: resource?.transferSize ?? null,
      encodedBodySize: resource?.encodedBodySize ?? null,
      decodedBodySize: resource?.decodedBodySize ?? null,
    };
  });
  const forbiddenLocalResources = localDetails.filter((request) =>
    forbiddenLocalResourcePatterns.some((pattern) => pattern.test(request.url)),
  );
  const topAssets = performanceData.resources
    .filter((item) => item.name.startsWith(`${targetOrigin}/`) || item.name === targetOrigin)
    .sort((a, b) => (b.encodedBodySize ?? 0) - (a.encodedBodySize ?? 0))
    .slice(0, 10);

  return {
    name,
    targetUrl,
    domContentLoadedWallMs,
    firstShellVisibleWallMs,
    loadWallMs,
    paint: performanceData.paints,
    firstPaintMs: summarizePaint(performanceData.paints, 'first-paint'),
    firstContentfulPaintMs: summarizePaint(performanceData.paints, 'first-contentful-paint'),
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
      topAssets,
    },
    layout: {
      bodyWidth: performanceData.bodyWidth,
      viewportWidth: performanceData.viewportWidth,
      hasHorizontalOverflow: performanceData.bodyWidth > performanceData.viewportWidth,
      headingText: performanceData.headingText,
      ctaText: performanceData.ctaText,
    },
  };
}

const mobileDevice = devices['iPhone 13'] ?? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const results = [
  await runProfile('desktop', { viewport: { width: 1440, height: 900 } }),
  await runProfile('mobile', { ...mobileDevice }),
];

mkdirSync(resolve('.tmp'), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2)}\n`);

for (const result of results) {
  console.log(
    [
      `[${result.name}]`,
      `shell=${result.firstShellVisibleWallMs}ms`,
      `fcp=${result.firstContentfulPaintMs ?? 'n/a'}ms`,
      `load=${result.loadWallMs}ms`,
      `rpc=${result.requests.rpc}`,
      `httpApi=${result.requests.httpApi}`,
      `forbiddenLocal=${result.requests.forbiddenLocalResources.length}`,
      `overflow=${result.layout.hasHorizontalOverflow}`,
    ].join(' '),
  );
}
console.log(`Wrote ${outputPath}`);
