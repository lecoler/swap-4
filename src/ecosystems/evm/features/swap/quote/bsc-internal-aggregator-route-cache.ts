import type {
  BscInternalAggregatorIntent,
  BscInternalAggregatorRoute,
} from '../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-types';
import { buildBscInternalAggregatorIntentKey } from '../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-intent';
import {
  clearSwapCacheDatabaseConnectionForTests,
  getSwapCacheDatabase,
  idbRequestResult,
  idbTransactionDone,
  SWAP_CACHE_BSC_INTERNAL_AGGREGATOR_STORE,
} from './swap-cache-database';

const RECORD_ID = 'routes';
const SCHEMA_VERSION = 3;
const MAX_ENTRIES = 64;
const UNUSED_RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;
const REFRESH_COOLDOWN_MS = 30_000;
const USE_PERSIST_INTERVAL_MS = 60_000;

export interface BscInternalAggregatorRouteCacheContext {
  key: string;
  chainId: 56;
  kind: BscInternalAggregatorIntent['kind'];
  direction: BscInternalAggregatorIntent['direction'];
  selectedInputToken: string;
  selectedOutputToken: string;
  nativeIn: boolean;
  nativeOut: boolean;
  quoteParamTokenIn: string;
  quoteParamTokenOut: string;
  routeInputToken: string;
  routeOutputToken: string;
  mainToken: string;
  actualRaisedToken: string;
  settlementRouteToken: string;
  venueKey: string;
  adapter: string;
  adapterDataHash: string;
  quoteEngine: string;
  swapExecutor: string;
  approvalSpender: string;
  protocolType: 7;
  feeMode: 0;
  quoteSide: 'exactIn';
  capabilityRevision: string;
  configVersion: string;
}

export interface BscInternalAggregatorRouteCacheEntry extends BscInternalAggregatorRouteCacheContext {
  entrySchemaVersion: typeof SCHEMA_VERSION;
  route: BscInternalAggregatorRoute;
  baselineAmountIn: bigint;
  baselineAmountOut: bigint;
  /** Route 发现时内盘段与普通段之间的募集币数量，仅用于恢复平台详情/税率，不作为可执行报价。 */
  baselineSettlementAmountIn: bigint;
  updatedAt: number;
  lastUsedAt: number;
  refreshCooldownUntil: number;
  refreshFailures: number;
}

interface CacheRecord {
  id: typeof RECORD_ID;
  schemaVersion: typeof SCHEMA_VERSION;
  revision: number;
  savedAt: number;
  entries: BscInternalAggregatorRouteCacheEntry[];
}

const entries = new Map<string, BscInternalAggregatorRouteCacheEntry>();
interface UserRequest {
  identity: string;
  generation: number;
  task: (isLatest: () => boolean) => Promise<unknown>;
  promise: Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

interface UserLane {
  active?: UserRequest;
  pending?: UserRequest;
}

interface SeedFlight {
  generation: number;
  promise: Promise<void>;
}

const userLanes = new Map<string, UserLane>();
const seedInFlight = new Map<string, SeedFlight>();
const contextGenerations = new Map<string, number>();
let hydrationPromise: Promise<void> | undefined;
let writeQueue: Promise<void> = Promise.resolve();
let revision = 0;

function normalize(value: string): string {
  return value.toLowerCase();
}

export function buildBscInternalAggregatorRouteCacheContext(
  intent: BscInternalAggregatorIntent,
): BscInternalAggregatorRouteCacheContext {
  const key = [
    SCHEMA_VERSION,
    buildBscInternalAggregatorIntentKey(intent),
    7,
    0,
    'exactIn',
  ].join('|');
  return {
    key,
    chainId: 56,
    kind: intent.kind,
    direction: intent.direction,
    selectedInputToken: normalize(intent.selectedInputTokenAddress),
    selectedOutputToken: normalize(intent.selectedOutputTokenAddress),
    nativeIn: intent.nativeIn,
    nativeOut: intent.nativeOut,
    quoteParamTokenIn: normalize(intent.quoteParamTokenInAddress),
    quoteParamTokenOut: normalize(intent.quoteParamTokenOutAddress),
    routeInputToken: normalize(intent.routeInputTokenAddress),
    routeOutputToken: normalize(intent.routeOutputTokenAddress),
    mainToken: normalize(intent.mainTokenAddress),
    actualRaisedToken: normalize(intent.actualRaisedTokenAddress),
    settlementRouteToken: normalize(intent.settlementRouteTokenAddress),
    venueKey: normalize(intent.venueKey),
    adapter: normalize(intent.adapterAddress),
    adapterDataHash: normalize(intent.adapterDataHash),
    quoteEngine: normalize(intent.quoteEngineAddress),
    swapExecutor: normalize(intent.swapExecutorAddress),
    approvalSpender: normalize(intent.approvalSpenderAddress),
    protocolType: 7,
    feeMode: 0,
    quoteSide: 'exactIn',
    capabilityRevision: intent.capabilityRevision,
    configVersion: intent.configVersion,
  };
}

function isValidEntry(value: unknown): value is BscInternalAggregatorRouteCacheEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<BscInternalAggregatorRouteCacheEntry>;
  return entry.entrySchemaVersion === SCHEMA_VERSION
    && typeof entry.key === 'string'
    && entry.chainId === 56
    && typeof entry.kind === 'string'
    && typeof entry.approvalSpender === 'string'
    && (entry.direction === 'buy' || entry.direction === 'sell')
    && typeof entry.route === 'object'
    && Array.isArray(entry.route?.legs)
    && entry.route.legs.length > 0
    && typeof entry.route.routeHash === 'string'
    && typeof entry.baselineAmountIn === 'bigint'
    && entry.baselineAmountIn > 0n
    && typeof entry.baselineAmountOut === 'bigint'
    && entry.baselineAmountOut > 0n
    && typeof entry.baselineSettlementAmountIn === 'bigint'
    && entry.baselineSettlementAmountIn > 0n
    && typeof entry.updatedAt === 'number'
    && typeof entry.lastUsedAt === 'number';
}

function prune(now = Date.now()): void {
  for (const [key, entry] of entries) {
    if (now - entry.lastUsedAt > UNUSED_RETENTION_MS) entries.delete(key);
  }
  while (entries.size > MAX_ENTRIES) {
    const oldest = [...entries.values()].sort((left, right) => left.lastUsedAt - right.lastUsedAt)[0];
    if (!oldest) break;
    entries.delete(oldest.key);
  }
}

function schedulePersist(): void {
  const snapshot: CacheRecord = {
    id: RECORD_ID,
    schemaVersion: SCHEMA_VERSION,
    revision: ++revision,
    savedAt: Date.now(),
    entries: [...entries.values()],
  };
  writeQueue = writeQueue.then(async () => {
    const database = await getSwapCacheDatabase();
    if (!database) return;
    const transaction = database.transaction(SWAP_CACHE_BSC_INTERNAL_AGGREGATOR_STORE, 'readwrite');
    transaction.objectStore(SWAP_CACHE_BSC_INTERNAL_AGGREGATOR_STORE).put(snapshot);
    await idbTransactionDone(transaction);
  }).catch(() => undefined);
}

async function hydrate(): Promise<void> {
  const database = await getSwapCacheDatabase();
  if (!database) return;
  try {
    const transaction = database.transaction(SWAP_CACHE_BSC_INTERNAL_AGGREGATOR_STORE, 'readonly');
    const value = await idbRequestResult(
      transaction.objectStore(SWAP_CACHE_BSC_INTERNAL_AGGREGATOR_STORE).get(RECORD_ID),
    ) as CacheRecord | undefined;
    await idbTransactionDone(transaction);
    if (!value) return;
    if (value.schemaVersion !== SCHEMA_VERSION || !Array.isArray(value.entries)) {
      const cleanup = database.transaction(SWAP_CACHE_BSC_INTERNAL_AGGREGATOR_STORE, 'readwrite');
      cleanup.objectStore(SWAP_CACHE_BSC_INTERNAL_AGGREGATOR_STORE).delete(RECORD_ID);
      await idbTransactionDone(cleanup);
      return;
    }
    revision = Number.isSafeInteger(value.revision) ? value.revision : 0;
    for (const entry of value.entries) {
      if (isValidEntry(entry)) entries.set(entry.key, entry);
    }
    prune();
  } catch {
    // IndexedDB 不可用或旧连接升级受阻时仅使用当前会话内存。
  }
}

export function hydrateBscInternalAggregatorRouteCache(): Promise<void> {
  hydrationPromise ??= hydrate();
  return hydrationPromise;
}

export async function getBscInternalAggregatorRouteCacheEntry(
  context: BscInternalAggregatorRouteCacheContext,
  now = Date.now(),
): Promise<BscInternalAggregatorRouteCacheEntry | undefined> {
  await hydrateBscInternalAggregatorRouteCache();
  const entry = entries.get(context.key);
  if (!entry) return undefined;
  if (now - entry.lastUsedAt >= USE_PERSIST_INTERVAL_MS) {
    entry.lastUsedAt = now;
    schedulePersist();
  }
  return entry;
}

export async function setBscInternalAggregatorRouteCacheEntry(input: {
  context: BscInternalAggregatorRouteCacheContext;
  route: BscInternalAggregatorRoute;
  amountIn: bigint;
  amountOut: bigint;
  settlementAmountIn: bigint;
  now?: number;
}): Promise<BscInternalAggregatorRouteCacheEntry | undefined> {
  if (
    !input.route.legs.length
    || input.amountIn <= 0n
    || input.amountOut <= 0n
    || input.settlementAmountIn <= 0n
  ) return undefined;
  await hydrateBscInternalAggregatorRouteCache();
  const now = input.now ?? Date.now();
  const entry: BscInternalAggregatorRouteCacheEntry = {
    ...input.context,
    entrySchemaVersion: SCHEMA_VERSION,
    route: input.route,
    baselineAmountIn: input.amountIn,
    baselineAmountOut: input.amountOut,
    baselineSettlementAmountIn: input.settlementAmountIn,
    updatedAt: now,
    lastUsedAt: now,
    refreshCooldownUntil: now + REFRESH_COOLDOWN_MS,
    refreshFailures: 0,
  };
  entries.set(contextKey(input.context), entry);
  prune(now);
  schedulePersist();
  return entry;
}

function contextKey(context: BscInternalAggregatorRouteCacheContext): string {
  return context.key;
}

export async function deleteBscInternalAggregatorRouteCacheEntry(
  context: BscInternalAggregatorRouteCacheContext,
): Promise<void> {
  await hydrateBscInternalAggregatorRouteCache();
  if (entries.delete(context.key)) schedulePersist();
}

export function runBscInternalAggregatorUserSingleFlight<T>(
  context: BscInternalAggregatorRouteCacheContext,
  requestIdentity: string,
  task: (isLatest: () => boolean) => Promise<T>,
): Promise<T> {
  const contextKey = context.key;
  const lane = userLanes.get(contextKey) ?? {};
  userLanes.set(contextKey, lane);

  if (lane.active?.identity === requestIdentity) {
    if (lane.pending) {
      lane.pending.reject(new Error('BSC_INTERNAL_AGGREGATOR_REQUEST_SUPERSEDED'));
      lane.pending = undefined;
      lane.active.generation = nextContextGeneration(contextKey);
    }
    return lane.active.promise as Promise<T>;
  }
  if (lane.pending?.identity === requestIdentity) return lane.pending.promise as Promise<T>;

  let resolve!: (value: unknown) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<unknown>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  const request: UserRequest = {
    identity: requestIdentity,
    generation: nextContextGeneration(contextKey),
    task: task as UserRequest['task'],
    promise,
    resolve,
    reject,
  };

  if (!lane.active) {
    lane.active = request;
    runUserRequest(contextKey, lane, request);
  } else {
    lane.pending?.reject(new Error('BSC_INTERNAL_AGGREGATOR_REQUEST_SUPERSEDED'));
    lane.pending = request;
  }
  return promise as Promise<T>;
}

/**
 * 后台最优路线发现只能在用户报价 lane 空闲时启动，不能排队后替换当前金额的前台报价。
 * 检查与占用在同一同步调用栈完成，避免 100ms 后台任务和金额输入刷新互相 supersede。
 */
export function runBscInternalAggregatorBackgroundSingleFlight<T>(
  context: BscInternalAggregatorRouteCacheContext,
  requestIdentity: string,
  task: (isLatest: () => boolean) => Promise<T>,
): Promise<T | undefined> {
  const lane = userLanes.get(context.key);
  if (lane?.active || lane?.pending) return Promise.resolve(undefined);
  return runBscInternalAggregatorUserSingleFlight(context, requestIdentity, task);
}

function nextContextGeneration(contextKey: string): number {
  const generation = (contextGenerations.get(contextKey) ?? 0) + 1;
  contextGenerations.set(contextKey, generation);
  return generation;
}

function runUserRequest(contextKey: string, lane: UserLane, request: UserRequest): void {
  const isLatest = () => contextGenerations.get(contextKey) === request.generation
    && lane.active === request
    && !lane.pending;
  void Promise.resolve()
    .then(() => request.task(isLatest))
    .then(request.resolve, request.reject)
    .finally(() => {
      if (lane.active !== request) return;
      const next = lane.pending;
      lane.pending = undefined;
      if (next) {
        lane.active = next;
        runUserRequest(contextKey, lane, next);
      } else {
        lane.active = undefined;
        userLanes.delete(contextKey);
      }
    });
}

export function requestBscInternalAggregatorSeed(input: {
  context: BscInternalAggregatorRouteCacheContext;
  entry: BscInternalAggregatorRouteCacheEntry;
  task: (isLatest: () => boolean) => Promise<void>;
  now?: number;
}): Promise<void> | undefined {
  const now = input.now ?? Date.now();
  if (now < input.entry.refreshCooldownUntil) return undefined;
  const userLane = userLanes.get(input.context.key);
  if (userLane?.active || userLane?.pending) return undefined;
  const existing = seedInFlight.get(input.context.key);
  if (existing) return existing.promise;
  input.entry.refreshCooldownUntil = now + REFRESH_COOLDOWN_MS;
  schedulePersist();
  const generation = nextContextGeneration(input.context.key);
  const flight: SeedFlight = { generation, promise: Promise.resolve() };
  const isLatest = () => contextGenerations.get(input.context.key) === generation
    && seedInFlight.get(input.context.key) === flight
    && !userLanes.get(input.context.key)?.active
    && !userLanes.get(input.context.key)?.pending;
  const promise = Promise.resolve().then(() => input.task(isLatest)).catch(() => {
    if (!isLatest()) return;
    input.entry.refreshFailures += 1;
    input.entry.refreshCooldownUntil = Date.now() + Math.min(
      120_000,
      REFRESH_COOLDOWN_MS * 2 ** Math.min(input.entry.refreshFailures, 2),
    );
    schedulePersist();
  }).finally(() => {
    if (seedInFlight.get(input.context.key) === flight) seedInFlight.delete(input.context.key);
  });
  flight.promise = promise;
  seedInFlight.set(input.context.key, flight);
  return promise;
}

export async function clearBscInternalAggregatorRouteCacheForTests(): Promise<void> {
  await writeQueue.catch(() => undefined);
  const database = await getSwapCacheDatabase();
  if (database) {
    try {
      const transaction = database.transaction(SWAP_CACHE_BSC_INTERNAL_AGGREGATOR_STORE, 'readwrite');
      transaction.objectStore(SWAP_CACHE_BSC_INTERNAL_AGGREGATOR_STORE).delete(RECORD_ID);
      await idbTransactionDone(transaction);
    } catch {
      // 测试清理不覆盖原断言。
    }
    database.close();
  }
  entries.clear();
  userLanes.clear();
  seedInFlight.clear();
  contextGenerations.clear();
  hydrationPromise = undefined;
  revision = 0;
  writeQueue = Promise.resolve();
  clearSwapCacheDatabaseConnectionForTests();
}
