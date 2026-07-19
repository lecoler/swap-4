import type { QuoteSide } from '../../../domains/quotes/quote-source';
import type { QuoteRequestContext } from '../../../domains/quotes/quote-source';
import type { FeeMode as PreviewFeeMode } from '../../../domains/routefi/types';
import type { RouteFiOnchainQuoteResult, RouteFiOnchainRoute } from '../../../domains/routefi/onchain/types';
import { getRouteFiOnchainConfig } from '../../../domains/routefi/onchain/config';
import { decimalToUnits } from '../../../../../shared/amount';
import type { QuoteRate } from './quote-estimate';
import { getSwapQuoteTimingNow, recordSwapQuoteTiming } from './swap-quote-timing';

const DB_NAME = 'w.swapCache.v1';
const STORE_NAME = 'routefi';
const RECORD_ID = 'routes';
const SCHEMA_VERSION = 1;
const MAX_ENTRIES = 64;
const MAX_ENTRIES_PER_CHAIN = 32;
const UNUSED_RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;
const ROUTE_REFRESH_COOLDOWN_MS = 10_000;
const USE_PERSIST_INTERVAL_MS = 60_000;

export interface RouteFiRouteCacheContext {
  chainId: number;
  tokenIn: string;
  tokenOut: string;
  quoteSide: QuoteSide;
  feeMode: PreviewFeeMode;
  slippageBps: number;
  quoteEngineId: string;
  feeConfigVersion?: string;
}

export interface RouteFiRouteCacheEntry extends RouteFiRouteCacheContext {
  key: string;
  route: RouteFiOnchainRoute;
  baselineAmountIn: bigint;
  baselineAmountOut: bigint;
  updatedAt: number;
  lastUsedAt: number;
  lastRequestedBand: number;
  refreshCooldownUntil: number;
  refreshFailures: number;
}

interface RouteFiRouteCacheRecord {
  id: typeof RECORD_ID;
  schemaVersion: typeof SCHEMA_VERSION;
  revision: number;
  savedAt: number;
  entries: RouteFiRouteCacheEntry[];
}

const entries = new Map<string, RouteFiRouteCacheEntry>();
const quoteInFlight = new Map<string, Promise<unknown>>();
const claimedRoutes = new Map<string, { route: RouteFiOnchainRoute; claims: number }>();
const bestRefreshStates = new Map<string, RouteFiBestRefreshState>();
const completedUserQuotes = new Map<string, { amountKey: string; quote: RouteFiOnchainQuoteResult }>();
const changedRouteKeys = new Set<string>();
let hydrationPromise: Promise<void> | undefined;
let databasePromise: Promise<IDBDatabase | undefined> | undefined;
let writeQueue: Promise<void> = Promise.resolve();
let revision = 0;

export interface RouteFiBestRefreshOutcome {
  quote?: RouteFiOnchainQuoteResult;
  status: 'completed' | 'superseded';
}

export type RouteFiBestRefreshPriority = 'seed' | 'user';

interface RouteFiBestRefreshRequest {
  amountKey: string;
  generation: number;
  priority: RouteFiBestRefreshPriority;
  task: () => Promise<RouteFiOnchainQuoteResult | undefined>;
  promise: Promise<RouteFiBestRefreshOutcome>;
  queuedAt: number;
  resolve: (value: RouteFiBestRefreshOutcome) => void;
  reject: (reason?: unknown) => void;
  startedAt?: number;
  superseded: boolean;
}

interface RouteFiBestRefreshLane {
  active?: RouteFiBestRefreshRequest;
  pending?: RouteFiBestRefreshRequest;
}

interface RouteFiBestRefreshState {
  generation: number;
  seed: RouteFiBestRefreshLane;
  user: RouteFiBestRefreshLane;
}

export function buildRouteFiRouteCacheKey(context: RouteFiRouteCacheContext): string {
  return [
    context.chainId,
    context.tokenIn.toLowerCase(),
    context.tokenOut.toLowerCase(),
    context.quoteSide,
    context.feeMode,
    context.slippageBps,
    context.quoteEngineId.toLowerCase(),
    context.feeConfigVersion ?? '',
  ].join('|');
}

export function buildRouteFiRouteCacheContext(context: QuoteRequestContext): RouteFiRouteCacheContext {
  const config = getRouteFiOnchainConfig(context.chainId);
  return {
    chainId: context.chainId,
    tokenIn: context.inputToken.address,
    tokenOut: context.outputToken.address,
    quoteSide: context.quoteSide,
    feeMode: context.feeMode,
    slippageBps: context.slippageBps,
    quoteEngineId: config.enabled ? config.contracts.quoteEngine : 'disabled',
    feeConfigVersion: context.feeConfigVersion,
  };
}

export function buildRouteFiBestRefreshAmountKey(context: QuoteRequestContext): string {
  const exactInput = context.quoteSide === 'exactIn';
  const amount = exactInput
    ? decimalToUnits(context.payAmount, context.inputToken.decimals)
    : decimalToUnits(context.receiveAmount, context.outputToken.decimals);
  return `${context.quoteSide}:${amount}`;
}

export function consumeRouteFiBestRefreshQuote(
  context: RouteFiRouteCacheContext,
  amountKey: string,
): RouteFiOnchainQuoteResult | undefined {
  const key = buildRouteFiRouteCacheKey(context);
  const completed = completedUserQuotes.get(key);
  completedUserQuotes.delete(key);
  return completed?.amountKey === amountKey ? completed.quote : undefined;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB transaction failed'));
  });
}

async function getDatabase(): Promise<IDBDatabase | undefined> {
  databasePromise ??= new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(undefined);
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = async () => {
      const database = request.result;
      try {
        const transaction = database.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        store.put({ id: '__bigint_probe__', value: 1n });
        store.delete('__bigint_probe__');
        await transactionDone(transaction);
        resolve(database);
      } catch {
        database.close();
        resolve(undefined);
      }
    };
    request.onerror = () => resolve(undefined);
  });
  return databasePromise;
}

function isValidEntry(value: unknown): value is RouteFiRouteCacheEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<RouteFiRouteCacheEntry>;
  return (
    typeof entry.key === 'string'
    && typeof entry.chainId === 'number'
    && typeof entry.tokenIn === 'string'
    && typeof entry.tokenOut === 'string'
    && (entry.quoteSide === 'exactIn' || entry.quoteSide === 'exactOut')
    && (entry.feeMode === 'FROM_INPUT' || entry.feeMode === 'FROM_OUTPUT' || entry.feeMode === 'FROM_OUTPUT_CONVERT')
    && typeof entry.slippageBps === 'number'
    && Number.isSafeInteger(entry.slippageBps)
    && typeof entry.quoteEngineId === 'string'
    && typeof entry.route === 'object'
    && Array.isArray(entry.route?.legs)
    && entry.route.legs.length > 0
    && typeof entry.route.routeHash === 'string'
    && typeof entry.baselineAmountIn === 'bigint'
    && entry.baselineAmountIn > 0n
    && typeof entry.baselineAmountOut === 'bigint'
    && entry.baselineAmountOut > 0n
    && typeof entry.updatedAt === 'number'
    && typeof entry.lastUsedAt === 'number'
  );
}

function prune(now = Date.now()): void {
  for (const [key, entry] of entries) {
    if (now - entry.lastUsedAt > UNUSED_RETENTION_MS) entries.delete(key);
  }
  const sorted = () => [...entries.values()].sort((a, b) => a.lastUsedAt - b.lastUsedAt);
  const chainCounts = new Map<number, number>();
  for (const entry of [...entries.values()].sort((a, b) => b.lastUsedAt - a.lastUsedAt)) {
    const count = chainCounts.get(entry.chainId) ?? 0;
    if (count >= MAX_ENTRIES_PER_CHAIN) entries.delete(entry.key);
    else chainCounts.set(entry.chainId, count + 1);
  }
  while (entries.size > MAX_ENTRIES) {
    const oldest = sorted()[0];
    if (!oldest) break;
    entries.delete(oldest.key);
  }
}

async function hydrate(): Promise<void> {
  const database = await getDatabase();
  if (!database) return;
  try {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const value = await requestResult(transaction.objectStore(STORE_NAME).get(RECORD_ID)) as RouteFiRouteCacheRecord | undefined;
    await transactionDone(transaction);
    if (!value) return;
    if (value.schemaVersion !== SCHEMA_VERSION || !Array.isArray(value.entries)) {
      const cleanup = database.transaction(STORE_NAME, 'readwrite');
      cleanup.objectStore(STORE_NAME).delete(RECORD_ID);
      await transactionDone(cleanup);
      return;
    }
    revision = Number.isSafeInteger(value.revision) ? value.revision : 0;
    const storedEntryCount = value.entries.length;
    for (const entry of value.entries) {
      if (isValidEntry(entry)) entries.set(entry.key, entry);
    }
    prune();
    if (entries.size !== storedEntryCount) schedulePersist();
  } catch {
    // IndexedDB 不可用时仅使用当前会话内存缓存。
  }
}

export function hydrateRouteFiRouteCache(): Promise<void> {
  hydrationPromise ??= hydrate();
  return hydrationPromise;
}

function schedulePersist(): void {
  const snapshot: RouteFiRouteCacheRecord = {
    id: RECORD_ID,
    schemaVersion: SCHEMA_VERSION,
    revision: ++revision,
    savedAt: Date.now(),
    entries: [...entries.values()],
  };
  writeQueue = writeQueue.then(async () => {
    const database = await getDatabase();
    if (!database) return;
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(snapshot);
    await transactionDone(transaction);
  }).catch(() => undefined);
}

export async function getRouteFiRouteCacheEntry(
  context: RouteFiRouteCacheContext,
  now = Date.now(),
): Promise<RouteFiRouteCacheEntry | undefined> {
  await hydrateRouteFiRouteCache();
  const key = buildRouteFiRouteCacheKey(context);
  const entry = entries.get(key);
  if (!entry) return undefined;
  const claimed = claimedRoutes.get(key);
  if (now - entry.lastUsedAt >= USE_PERSIST_INTERVAL_MS) {
    entry.lastUsedAt = now;
    schedulePersist();
  }
  return claimed ? { ...entry, route: claimed.route } : entry;
}

export async function getRouteFiDisplayRateCacheEntry(
  context: RouteFiRouteCacheContext,
  now = Date.now(),
): Promise<RouteFiRouteCacheEntry | undefined> {
  await hydrateRouteFiRouteCache();
  const exactEntry = entries.get(buildRouteFiRouteCacheKey(context));
  const entry = exactEntry ?? [...entries.values()]
    .filter((candidate) =>
      candidate.chainId === context.chainId
      && candidate.tokenIn === context.tokenIn.toLowerCase()
      && candidate.tokenOut === context.tokenOut.toLowerCase()
      && candidate.quoteSide === context.quoteSide
      && candidate.feeMode === context.feeMode
      && candidate.quoteEngineId.toLowerCase() === context.quoteEngineId.toLowerCase()
      && candidate.feeConfigVersion === context.feeConfigVersion)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (!entry) return undefined;
  // 自动滑点在切币后可能先短暂回退到第三方值；仅 display Rate 可跨滑点复用，Route 执行仍走严格 key。
  if (now - entry.lastUsedAt >= USE_PERSIST_INTERVAL_MS) {
    entry.lastUsedAt = now;
    schedulePersist();
  }
  return entry;
}

export function claimRouteFiRoute(
  context: RouteFiRouteCacheContext,
  route: RouteFiOnchainRoute,
): () => void {
  const key = buildRouteFiRouteCacheKey(context);
  const existing = claimedRoutes.get(key);
  claimedRoutes.set(key, { route: existing?.route ?? route, claims: (existing?.claims ?? 0) + 1 });
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const current = claimedRoutes.get(key);
    if (!current || current.claims <= 1) claimedRoutes.delete(key);
    else claimedRoutes.set(key, { ...current, claims: current.claims - 1 });
  };
}

export function buildQuoteRateFromRouteFiRouteEntry(entry: RouteFiRouteCacheEntry): QuoteRate {
  return {
    chainId: entry.chainId,
    tokenIn: entry.tokenIn,
    tokenOut: entry.tokenOut,
    quoteSide: entry.quoteSide === 'exactIn' ? 'EXACT_INPUT' : 'EXACT_OUTPUT',
    amountInUnits: entry.baselineAmountIn.toString(),
    amountOutUnits: entry.baselineAmountOut.toString(),
    updatedAt: entry.updatedAt,
    source: 'confirmed',
    quoteSource: 'routefi-onchain-cache',
  };
}

export async function setRouteFiRouteCacheEntry(input: {
  context: RouteFiRouteCacheContext;
  quote: RouteFiOnchainQuoteResult;
  now?: number;
  shouldCommit?: () => boolean;
}): Promise<RouteFiRouteCacheEntry | undefined> {
  if (!input.quote.ok || !input.quote.route.legs.length || input.quote.amountIn <= 0n || input.quote.amountOut <= 0n) {
    return undefined;
  }
  await hydrateRouteFiRouteCache();
  if (input.shouldCommit && !input.shouldCommit()) return undefined;
  const now = input.now ?? Date.now();
  const key = buildRouteFiRouteCacheKey(input.context);
  const previousRouteHash = entries.get(key)?.route.routeHash;
  const entry: RouteFiRouteCacheEntry = {
    ...input.context,
    tokenIn: input.context.tokenIn.toLowerCase(),
    tokenOut: input.context.tokenOut.toLowerCase(),
    key,
    route: input.quote.route,
    baselineAmountIn: input.quote.amountIn,
    baselineAmountOut: input.quote.amountOut,
    updatedAt: now,
    lastUsedAt: now,
    lastRequestedBand: 0,
    refreshCooldownUntil: 0,
    refreshFailures: 0,
  };
  entries.set(key, entry);
  prune(now);
  schedulePersist();
  if (previousRouteHash && previousRouteHash !== entry.route.routeHash) {
    changedRouteKeys.add(key);
  }
  return entry;
}

export async function deleteRouteFiRouteCacheEntry(context: RouteFiRouteCacheContext): Promise<void> {
  await hydrateRouteFiRouteCache();
  if (entries.delete(buildRouteFiRouteCacheKey(context))) schedulePersist();
}

function executionRateDeviationBps(entry: RouteFiRouteCacheEntry, quote: RouteFiOnchainQuoteResult): number {
  if (quote.amountIn <= 0n || quote.amountOut <= 0n) return Number.MAX_SAFE_INTEGER;
  const current = quote.amountOut * entry.baselineAmountIn;
  const baseline = entry.baselineAmountOut * quote.amountIn;
  const difference = current >= baseline ? current - baseline : baseline - current;
  return Number((difference * 10_000n) / baseline);
}

export function requestRouteFiBestRefreshBand(
  entry: RouteFiRouteCacheEntry,
  quote: RouteFiOnchainQuoteResult,
  now = Date.now(),
): number | undefined {
  const band = Math.floor(executionRateDeviationBps(entry, quote) / 100);
  if (band === 0 || now < entry.refreshCooldownUntil) return undefined;
  if (band === entry.lastRequestedBand && entry.refreshFailures === 0) return undefined;
  entry.lastRequestedBand = band;
  entry.refreshCooldownUntil = now + ROUTE_REFRESH_COOLDOWN_MS;
  schedulePersist();
  return band;
}

export function noteRouteFiBestRefreshFailure(entry: RouteFiRouteCacheEntry, now = Date.now()): void {
  entry.refreshFailures += 1;
  const backoff = Math.min(60_000, ROUTE_REFRESH_COOLDOWN_MS * 2 ** Math.min(entry.refreshFailures - 1, 3));
  entry.refreshCooldownUntil = now + backoff;
  schedulePersist();
}

function startRouteFiBestRefresh(
  context: RouteFiRouteCacheContext,
  state: RouteFiBestRefreshState,
  request: RouteFiBestRefreshRequest,
): void {
  const key = buildRouteFiRouteCacheKey(context);
  const lane = state[request.priority];
  lane.active = request;
  request.startedAt = getSwapQuoteTimingNow();
  if (__DEV_EVENT_LOG__) {
    recordSwapQuoteTiming('best-refresh:started', {
      contextKey: key,
      priority: request.priority,
      amountKey: request.amountKey,
      queueDurationMs: request.startedAt - request.queuedAt,
    });
  }
  const stillLatest = () => (
    lane.active === request
    && !request.superseded
    && request.generation === state.generation
    && !lane.pending
  );
  void (async (): Promise<RouteFiBestRefreshOutcome> => {
    const quote = await request.task();
    if (!stillLatest()) return { status: 'superseded' };
    if (quote?.ok) {
      const committed = await setRouteFiRouteCacheEntry({
        context,
        quote,
        shouldCommit: stillLatest,
      });
      if (!committed) return { status: 'superseded' };
      if (request.priority === 'user') {
        completedUserQuotes.set(buildRouteFiRouteCacheKey(context), { amountKey: request.amountKey, quote });
      }
    }
    return { quote, status: 'completed' };
  })().then((outcome) => {
    if (__DEV_EVENT_LOG__) {
      recordSwapQuoteTiming(
        outcome.status === 'completed' ? 'best-refresh:completed' : 'best-refresh:superseded',
        {
          contextKey: key,
          priority: request.priority,
          amountKey: request.amountKey,
          queueDurationMs: (request.startedAt ?? request.queuedAt) - request.queuedAt,
          rpcDurationMs: getSwapQuoteTimingNow() - (request.startedAt ?? request.queuedAt),
          terminal: true,
        },
      );
    }
    request.resolve(outcome);
  }, (reason) => {
    if (__DEV_EVENT_LOG__) {
      recordSwapQuoteTiming('best-refresh:completed', {
        contextKey: key,
        priority: request.priority,
        amountKey: request.amountKey,
        queueDurationMs: (request.startedAt ?? request.queuedAt) - request.queuedAt,
        rpcDurationMs: getSwapQuoteTimingNow() - (request.startedAt ?? request.queuedAt),
        terminal: true,
      });
    }
    request.reject(reason);
  }).finally(() => {
    if (lane.active !== request) return;
    lane.active = undefined;
    const pending = lane.pending;
    lane.pending = undefined;
    const canStartPending = request.priority === 'user'
      || (!state.user.active && !state.user.pending);
    if (pending && canStartPending) startRouteFiBestRefresh(context, state, pending);
    else if (pending) {
      pending.superseded = true;
      pending.resolve({ status: 'superseded' });
    }
    if (!state.seed.active && !state.seed.pending && !state.user.active && !state.user.pending) {
      bestRefreshStates.delete(key);
    }
  });
}

function createRouteFiBestRefreshRequest(input: {
  amountKey: string;
  generation: number;
  priority: RouteFiBestRefreshPriority;
  task: () => Promise<RouteFiOnchainQuoteResult | undefined>;
}): RouteFiBestRefreshRequest {
  let resolve!: (value: RouteFiBestRefreshOutcome) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<RouteFiBestRefreshOutcome>((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return {
    ...input,
    promise,
    queuedAt: getSwapQuoteTimingNow(),
    resolve,
    reject,
    superseded: false,
  };
}

function supersedePendingRouteFiBestRefresh(lane: RouteFiBestRefreshLane, contextKey?: string): void {
  const pending = lane.pending;
  if (!pending) return;
  lane.pending = undefined;
  pending.superseded = true;
  if (__DEV_EVENT_LOG__ && contextKey) {
    recordSwapQuoteTiming('best-refresh:superseded', {
      contextKey,
      priority: pending.priority,
      amountKey: pending.amountKey,
      queueDurationMs: getSwapQuoteTimingNow() - pending.queuedAt,
      terminal: true,
    });
  }
  pending.resolve({ status: 'superseded' });
}

export function requestRouteFiBestRefresh(input: {
  context: RouteFiRouteCacheContext;
  amountKey: string;
  priority: RouteFiBestRefreshPriority;
  task: () => Promise<RouteFiOnchainQuoteResult | undefined>;
}): Promise<RouteFiBestRefreshOutcome> {
  const key = buildRouteFiRouteCacheKey(input.context);
  let state = bestRefreshStates.get(key);
  if (!state) {
    state = { generation: 0, seed: {}, user: {} };
    bestRefreshStates.set(key, state);
  }

  if (input.priority === 'seed' && (state.user.active || state.user.pending)) {
    if (__DEV_EVENT_LOG__) {
      recordSwapQuoteTiming('best-refresh:superseded', {
        contextKey: key,
        priority: input.priority,
        amountKey: input.amountKey,
        queueDurationMs: 0,
        terminal: true,
      });
    }
    return Promise.resolve({ status: 'superseded' });
  }

  if (input.priority === 'user') {
    if (state.seed.active) state.seed.active.superseded = true;
    supersedePendingRouteFiBestRefresh(state.seed, key);
  }

  const lane = state[input.priority];
  if (lane.pending?.amountKey === input.amountKey) return lane.pending.promise;
  if (lane.active?.amountKey === input.amountKey) {
    if (lane.pending) {
      supersedePendingRouteFiBestRefresh(lane, key);
    }
    if (lane.active.superseded) {
      lane.active.superseded = false;
      lane.active.generation = ++state.generation;
    }
    return lane.active.promise;
  }

  const request = createRouteFiBestRefreshRequest({
    amountKey: input.amountKey,
    generation: ++state.generation,
    priority: input.priority,
    task: input.task,
  });
  if (__DEV_EVENT_LOG__) {
    recordSwapQuoteTiming('best-refresh:queued', {
      contextKey: key,
      priority: input.priority,
      amountKey: input.amountKey,
      queueDurationMs: 0,
    });
  }
  if (!lane.active) {
    startRouteFiBestRefresh(input.context, state, request);
    return request.promise;
  }
  lane.active.superseded = true;
  supersedePendingRouteFiBestRefresh(lane, key);
  lane.pending = request;
  return request.promise;
}

export function consumeRouteFiRouteChange(context: RouteFiRouteCacheContext): boolean {
  return changedRouteKeys.delete(buildRouteFiRouteCacheKey(context));
}

export function runRouteFiQuoteSingleFlight<T extends RouteFiOnchainQuoteResult | undefined>(
  input: {
    context: RouteFiRouteCacheContext;
    requestKey: string;
    routeHash?: string;
  },
  task: () => Promise<T>,
): Promise<T> {
  const key = `${buildRouteFiRouteCacheKey(input.context)}|${input.routeHash ?? 'best'}|${input.requestKey}`;
  const existing = quoteInFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = task();
  quoteInFlight.set(key, promise);
  const cleanup = () => {
    if (quoteInFlight.get(key) === promise) quoteInFlight.delete(key);
  };
  void promise.then(cleanup, cleanup);
  return promise;
}

export async function clearRouteFiRouteCacheForTests(): Promise<void> {
  await writeQueue.catch(() => undefined);
  const database = await getDatabase();
  if (database) {
    try {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).delete(RECORD_ID);
      await transactionDone(transaction);
    } catch {
      // 测试清理不应掩盖断言结果。
    }
    database.close();
  }
  entries.clear();
  for (const state of bestRefreshStates.values()) {
    for (const lane of [state.seed, state.user]) {
      if (lane.active) lane.active.superseded = true;
      supersedePendingRouteFiBestRefresh(lane);
    }
  }
  bestRefreshStates.clear();
  completedUserQuotes.clear();
  quoteInFlight.clear();
  claimedRoutes.clear();
  changedRouteKeys.clear();
  hydrationPromise = undefined;
  databasePromise = undefined;
  revision = 0;
  writeQueue = Promise.resolve();
}
