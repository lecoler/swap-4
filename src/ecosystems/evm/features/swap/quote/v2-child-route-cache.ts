import type { Address } from '../../../domains/routefi/types';
import {
  getSwapCacheDatabase,
  idbRequestResult,
  idbTransactionDone,
  SWAP_CACHE_V2_CHILD_STORE,
} from './swap-cache-database';

const RECORD_ID = 'routes';
const SCHEMA_VERSION = 2;
const MAX_ENTRIES = 64;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1_000;

export interface V2ChildRouteCacheContext {
  chainId: number;
  handlerAddress: Address;
  handlerAbiVersion: string;
  cacheSchemaVersion: number;
  tokenListVersion: string;
  routerAddress: Address;
  tokenIn: Address;
  tokenOut: Address;
  quoteKind: 0 | 1;
  baseTokens: readonly Address[];
}

export interface V2ChildRouteCacheEntry {
  key: string;
  context: V2ChildRouteCacheContext;
  path: Address[];
  baselineAmountIn: bigint;
  baselineAmountOut: bigint;
  updatedAt: number;
  lastUsedAt: number;
}

interface V2ChildRouteCacheRecord {
  id: typeof RECORD_ID;
  schemaVersion: typeof SCHEMA_VERSION;
  revision: number;
  entries: V2ChildRouteCacheEntry[];
}

const entries = new Map<string, V2ChildRouteCacheEntry>();
let hydrationPromise: Promise<void> | undefined;
let writeQueue: Promise<void> = Promise.resolve();
let revision = 0;

export function buildV2ChildRouteCacheKey(
  context: V2ChildRouteCacheContext,
): string {
  return [
    context.chainId,
    context.handlerAddress.toLowerCase(),
    context.handlerAbiVersion,
    context.cacheSchemaVersion,
    context.tokenListVersion,
    context.routerAddress.toLowerCase(),
    context.tokenIn.toLowerCase(),
    context.tokenOut.toLowerCase(),
    context.quoteKind,
    context.baseTokens.map((address) => address.toLowerCase()).join(','),
  ].join('|');
}

function validPath(
  path: readonly Address[],
  context: V2ChildRouteCacheContext,
): boolean {
  if (path.length < 2 || path.length > 4) return false;
  if (path[0]?.toLowerCase() !== context.tokenIn.toLowerCase()) return false;
  if (
    path[path.length - 1]?.toLowerCase()
    !== context.tokenOut.toLowerCase()
  ) return false;
  const allowed = new Set([
    context.tokenIn.toLowerCase(),
    context.tokenOut.toLowerCase(),
    ...context.baseTokens.map((address) => address.toLowerCase()),
  ]);
  const seen = new Set<string>();
  for (const address of path) {
    const key = address.toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(key) || seen.has(key) || !allowed.has(key)) {
      return false;
    }
    seen.add(key);
  }
  return true;
}

function isValidEntry(value: unknown): value is V2ChildRouteCacheEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<V2ChildRouteCacheEntry>;
  return typeof entry.key === 'string'
    && Boolean(entry.context)
    && Array.isArray(entry.path)
    && typeof entry.baselineAmountIn === 'bigint'
    && typeof entry.baselineAmountOut === 'bigint'
    && typeof entry.updatedAt === 'number'
    && typeof entry.lastUsedAt === 'number'
    && validPath(entry.path as Address[], entry.context!);
}

async function hydrate(): Promise<void> {
  const database = await getSwapCacheDatabase();
  if (!database) return;
  try {
    const transaction = database.transaction(
      SWAP_CACHE_V2_CHILD_STORE,
      'readonly',
    );
    const record = await idbRequestResult(
      transaction.objectStore(SWAP_CACHE_V2_CHILD_STORE).get(RECORD_ID),
    ) as V2ChildRouteCacheRecord | undefined;
    await idbTransactionDone(transaction);
    if (!record || record.schemaVersion !== SCHEMA_VERSION) return;
    revision = Number.isSafeInteger(record.revision) ? record.revision : 0;
    for (const entry of record.entries) {
      if (isValidEntry(entry) && Date.now() - entry.lastUsedAt <= MAX_AGE_MS) {
        entries.set(entry.key, entry);
      }
    }
  } catch {
    // IndexedDB 不可用时继续使用会话内缓存。
  }
}

function schedulePersist(): void {
  const snapshot: V2ChildRouteCacheRecord = {
    id: RECORD_ID,
    schemaVersion: SCHEMA_VERSION,
    revision: ++revision,
    entries: [...entries.values()],
  };
  writeQueue = writeQueue.then(async () => {
    const database = await getSwapCacheDatabase();
    if (!database) return;
    const transaction = database.transaction(
      SWAP_CACHE_V2_CHILD_STORE,
      'readwrite',
    );
    transaction.objectStore(SWAP_CACHE_V2_CHILD_STORE).put(snapshot);
    await idbTransactionDone(transaction);
  }).catch(() => undefined);
}

export async function getV2ChildRouteCacheEntry(
  context: V2ChildRouteCacheContext,
): Promise<V2ChildRouteCacheEntry | undefined> {
  hydrationPromise ??= hydrate();
  await hydrationPromise;
  const key = buildV2ChildRouteCacheKey(context);
  const entry = entries.get(key);
  if (!entry || !validPath(entry.path, context)) {
    if (entry) {
      entries.delete(key);
      schedulePersist();
    }
    return undefined;
  }
  entry.lastUsedAt = Date.now();
  return entry;
}

export async function setV2ChildRouteCacheEntry(input: {
  context: V2ChildRouteCacheContext;
  path: Address[];
  amountIn: bigint;
  amountOut: bigint;
}): Promise<void> {
  if (
    !validPath(input.path, input.context)
    || input.amountIn <= 0n
    || input.amountOut <= 0n
  ) return;
  hydrationPromise ??= hydrate();
  await hydrationPromise;
  const now = Date.now();
  const key = buildV2ChildRouteCacheKey(input.context);
  entries.set(key, {
    key,
    context: input.context,
    path: input.path,
    baselineAmountIn: input.amountIn,
    baselineAmountOut: input.amountOut,
    updatedAt: now,
    lastUsedAt: now,
  });
  if (entries.size > MAX_ENTRIES) {
    const oldest = [...entries.values()]
      .sort((left, right) => left.lastUsedAt - right.lastUsedAt)[0];
    if (oldest) entries.delete(oldest.key);
  }
  schedulePersist();
}

export async function deleteV2ChildRouteCacheEntry(
  context: V2ChildRouteCacheContext,
): Promise<void> {
  hydrationPromise ??= hydrate();
  await hydrationPromise;
  if (entries.delete(buildV2ChildRouteCacheKey(context))) schedulePersist();
}
