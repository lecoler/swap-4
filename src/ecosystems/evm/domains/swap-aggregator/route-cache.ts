import { getSwapCacheDatabase, idbRequestResult, idbTransactionDone, SWAP_CACHE_AGGREGATOR_ROUTES_STORE as STORE } from '../quotes/cache/swap-cache-database';
import { planStructure } from './client';
import type { ExecutionPlan, Pool, SearchResult } from './types';

export interface AggregatorRouteRecord {
  id: string;
  plan: ExecutionPlan;
  /** Independent spot-price sources; no cached price, depth or execution amounts. */
  pricePools?: Pool[];
  lastUsedAt: number;
  searchedAt: number;
  diagnostics: Pick<SearchResult, 'evaluationComplete' | 'prunedByK' | 'liquidityFiltered' | 'depthFiltered'>;
  /** Only a successful search adds a winner; a fixed requote does not prove optimality at its amount. */
  selectedAmount?: string;
  amountRoutes?: { amount: string; plan: ExecutionPlan; searchedAt: number; diagnostics: AggregatorRouteRecord['diagnostics'] }[];
}
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_RECORDS = 48;
const records = new Map<string, AggregatorRouteRecord>();
const generations = new Map<string, number>();
const MAX_UINT = (1n << 256n) - 1n;
const uint = (value: unknown): value is bigint => typeof value === 'bigint' && value >= 0n && value <= MAX_UINT;
const address = (value: unknown) => typeof value === 'string' && /^0x[\da-f]{40}$/i.test(value);
const hex = (value: unknown) => typeof value === 'string' && /^0x(?:[\da-f]{2})*$/i.test(value) && value.length <= 16386;
const diagnosticsValid = (value: AggregatorRouteRecord['diagnostics'] | undefined) => value &&
  [value.evaluationComplete, value.prunedByK, value.liquidityFiltered, value.depthFiltered].every((v) => typeof v === 'boolean');

/** IndexedDB and old in-memory records are not trusted execution plans. */
function validPlan(value: unknown): value is ExecutionPlan {
  const plan = value as ExecutionPlan | undefined;
  if (!plan || !Array.isArray(plan.segments) || !plan.segments.length || plan.segments.length > 8
    || !uint(plan.feeNode) || plan.feeNode !== MAX_UINT && plan.feeNode > BigInt(plan.segments.length)) return false;
  for (const step of plan.segments) {
    const segment = step?.segment, params = segment?.params;
    if (!segment || !address(segment.adapter) || !params || !Array.isArray(params.tokens)
      || params.tokens.length < 2 || params.tokens.length > 9 || ![...params.tokens].every(address)
      || !Array.isArray(params.hopData) || params.hopData.length !== params.tokens.length - 1
      || ![...params.hopData].every(hex) || !address(params.recipient) || !hex(params.context)
      || !uint(step.fundingAmount) || !uint(step.amountInMax) || !uint(step.amountOut)) return false;
  }
  return true;
}

const amountEntries = (record: AggregatorRouteRecord | undefined) => (Array.isArray(record?.amountRoutes) ? record.amountRoutes : [])
  .filter((v) => v && typeof v.amount === 'string' && /^\d{1,78}$/.test(v.amount) && BigInt(v.amount) > 0n && BigInt(v.amount) <= MAX_UINT
    && validPlan(v.plan) && diagnosticsValid(v.diagnostics)
    && Number.isFinite(v.searchedAt) && Math.abs(Date.now() - v.searchedAt) <= RETENTION_MS);

/** Persist only the repair still owned by this read; never erase a newer quote. */
async function persistRepair(id: string, value: AggregatorRouteRecord | undefined, current: () => boolean): Promise<void> {
  try {
    const db = await getSwapCacheDatabase();
    if (!db || !current() || records.get(id) !== value) return;
    const tx = db.transaction(STORE, 'readwrite'), done = idbTransactionDone(tx);
    if (value) tx.objectStore(STORE).put(value);
    else tx.objectStore(STORE).delete(id);
    await done;
  } catch { /* Unavailable persistence must not prevent a fresh quote after a memory repair. */ }
}

export function beginAggregatorRouteRequest(id: string) {
  const generation = (generations.get(id) ?? 0) + 1;
  generations.set(id, generation);
  return { id, current: () => generations.get(id) === generation };
}

export async function getAggregatorRoute(id: string, current: () => boolean = () => true, amount?: bigint): Promise<AggregatorRouteRecord | undefined> {
  let record = records.get(id);
  if (!record) {
    try {
      const db = await getSwapCacheDatabase();
      if (db) record = await idbRequestResult<AggregatorRouteRecord | undefined>(db.transaction(STORE).objectStore(STORE).get(id));
    } catch { /* Persistence is optional; a new search still works. */ }
  }
  record = records.get(id) ?? record;
  if (!current() || !record) return undefined;
  if (record.id !== id || !validPlan(record.plan) || !diagnosticsValid(record.diagnostics)
    || !Number.isFinite(record.searchedAt) || !Number.isFinite(record.lastUsedAt)
    || Math.abs(Date.now() - record.lastUsedAt) > RETENTION_MS) {
    records.delete(id);
    await persistRepair(id, undefined, current);
    return undefined;
  }
  const variants = amountEntries(record);
  const repaired = record.amountRoutes !== undefined && (!Array.isArray(record.amountRoutes) || variants.length !== record.amountRoutes.length);
  if (repaired) record = { ...record, amountRoutes: variants, searchedAt: 0 };
  record.lastUsedAt = Date.now();
  records.set(id, record);
  if (repaired) {
    await persistRepair(id, record, current);
    if (!current()) return undefined;
  }
  if (amount !== undefined && amount > 0n) {
    const distance = (value: string) => { const n = BigInt(value); return n > amount ? n * 1_000_000n / amount : amount * 1_000_000n / n; };
    variants.sort((a, b) => { const x = distance(a.amount), y = distance(b.amount); return x === y ? b.searchedAt - a.searchedAt : x < y ? -1 : 1; });
    const chosen = variants[0];
    if (chosen) return { ...record, plan: chosen.plan, searchedAt: record.searchedAt === 0 ? 0 : chosen.searchedAt, diagnostics: chosen.diagnostics, selectedAmount: chosen.amount };
  }
  return record;
}

export async function saveAggregatorRoute(record: AggregatorRouteRecord, current: () => boolean): Promise<void> {
  if (!current()) return;
  if (!validPlan(record.plan) || !diagnosticsValid(record.diagnostics)) throw new Error('AGGREGATOR_CACHE_PLAN');
  const previous = records.get(record.id);
  let amountRoutes = amountEntries(previous ?? record);
  if (record.selectedAmount && /^\d{1,78}$/.test(record.selectedAmount) && BigInt(record.selectedAmount) > 0n) {
    const selected = BigInt(record.selectedAmount);
    // Power-of-two amount ranges are a cache preference, never a promise about price or execution.
    const bucket = (value: string) => BigInt(value).toString(2).length;
    amountRoutes = amountRoutes.filter((v) => bucket(v.amount) !== bucket(selected.toString()));
    amountRoutes.push({ amount: selected.toString(), plan: planStructure(record.plan), searchedAt: record.searchedAt, diagnostics: record.diagnostics });
  }
  amountRoutes.sort((a, b) => b.searchedAt - a.searchedAt);
  const value = { ...record, amountRoutes: amountRoutes.slice(0, 8), plan: planStructure(record.plan), lastUsedAt: Date.now() };
  records.set(record.id, value);
  const db = await getSwapCacheDatabase();
  if (!current()) return;
  for (const [key] of [...records].sort((a, b) => b[1].lastUsedAt - a[1].lastUsedAt).slice(MAX_RECORDS)) records.delete(key);
  if (!db) return;
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const done = idbTransactionDone(tx);
    const store = tx.objectStore(STORE);
    store.put(value);
    const request = store.getAll();
    request.onsuccess = () => {
      const sorted = (request.result as AggregatorRouteRecord[]).sort((a, b) => b.lastUsedAt - a.lastUsedAt);
      for (let i = 0; i < sorted.length; i++) {
        if (i >= MAX_RECORDS || Math.abs(Date.now() - sorted[i].lastUsedAt) > RETENTION_MS) store.delete(sorted[i].id);
      }
    };
    await done;
  } catch { /* A cache write failure must not invalidate a successful quote. */ }
}

export function clearAggregatorRouteMemoryForTests(): void { records.clear(); generations.clear(); }
