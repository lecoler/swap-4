import type { Hex } from 'viem';
import { ZERO_ADDRESS } from '../../config/chains';
import { createPublicReadClient } from '../../domains/rpc/public-read-client';
import { readMulticall } from '../../domains/rpc/read-multicall';
import type { Address, Token } from '../../domains/routefi/types';
import {
  decodeErc20AllowanceResult,
  encodeErc20AllowanceCall,
} from '../../domains/wallet/allowance';
import {
  loadApprovalSpenderRegistry,
  type ApprovalSpenderDescriptor,
} from '../../domains/wallet/approval-spender-registry';
import { buildTokenRegistry } from '../../domains/tokens/token-registry';
import { getCustomTokens } from '../../domains/tokens/custom-tokens';
import { sortTokensForSelector } from '../../domains/tokens/token-sort';
import { getTokenBalanceSnapshot } from '../../domains/wallet/token-balances';
import type {
  ApprovalAllowanceRecord,
  ExternalApprovalCandidate,
  ExternalApprovalVerification,
} from './approval-management-model';
import { buildApprovalRecordKey } from './approval-management-model';
import { initialTokenList } from '../swap/page/swap-selection-helpers';
import {
  loadSwapTokenList,
  refreshSwapTokenList,
} from '../swap/page/swap-token-list-runtime';

export type { ApprovalAllowanceRecord } from './approval-management-model';

export interface ApprovalScanResult {
  records: ApprovalAllowanceRecord[];
  failedCount: number;
  totalCount: number;
  invalidSpenderCount: number;
  spenderValidationFailedCount: number;
}

interface MatrixItem {
  key: string;
  token: Token;
  spender: ApprovalSpenderDescriptor;
  callData: Hex;
}

const SPENDER_VALIDATION_CACHE_MS = 10 * 60 * 1_000;
const SPENDER_VALIDATION_RPC_GAP_MS = 120;
const ALLOWANCE_BATCH_SIZE = 100;
const ALLOWANCE_RPC_GAP_MS = 120;

type SpenderValidationStatus = 'valid' | 'invalid';

const spenderValidationCache = new Map<string, {
  status: SpenderValidationStatus;
  expiresAt: number;
}>();
let allowanceReadQueue: Promise<void> = Promise.resolve();
let lastAllowanceReadCompletedAt = 0;

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => globalThis.setTimeout(resolve, milliseconds));
}

function spenderValidationKey(chainId: number, address: Address): string {
  return `${chainId}:${address.toLowerCase()}`;
}

function prioritizeTokensByCachedBalance(account: Address, tokens: Token[]): Token[] {
  const snapshot = getTokenBalanceSnapshot(account, tokens);
  return sortTokensForSelector(
    tokens.filter((token) => (snapshot.balances[tokenKey(token)]?.raw ?? 0n) > 0n),
    snapshot.balances,
  );
}

function scheduleAllowanceRead<T>(
  isActive: () => boolean,
  request: () => Promise<T>,
): Promise<T | undefined> {
  const queued = allowanceReadQueue.then(async () => {
    if (!isActive()) return undefined;
    const remaining = ALLOWANCE_RPC_GAP_MS - (Date.now() - lastAllowanceReadCompletedAt);
    if (lastAllowanceReadCompletedAt && remaining > 0) await wait(remaining);
    if (!isActive()) return undefined;
    try {
      return await request();
    } finally {
      lastAllowanceReadCompletedAt = Date.now();
    }
  });
  allowanceReadQueue = queued.then(() => undefined, () => undefined);
  return queued;
}

function tokenKey(token: Token): string {
  return `${token.chainId}:${token.address.toLowerCase()}`;
}

function normalizeTokens(chainId: number, tokens: Token[]): Token[] {
  return buildTokenRegistry(chainId, tokens.filter((token) => !token.imported), getCustomTokens(chainId))
    .tokens
    .filter((token) => token.address.toLowerCase() !== ZERO_ADDRESS);
}

export async function loadApprovalManagementRegistry(chainId: number): Promise<{
  tokens: Token[];
  spenders: ApprovalSpenderDescriptor[];
}> {
  const spenders = await loadApprovalSpenderRegistry(chainId);
  return { tokens: normalizeTokens(chainId, initialTokenList(chainId)), spenders };
}

export async function loadApprovalManagementCachedTokens(chainId: number): Promise<Token[]> {
  return normalizeTokens(
    chainId,
    await loadSwapTokenList(chainId).catch(() => initialTokenList(chainId)),
  );
}

export async function refreshApprovalManagementTokens(
  chainId: number,
  signal?: AbortSignal,
): Promise<Token[]> {
  return normalizeTokens(chainId, await refreshSwapTokenList(chainId, signal));
}

async function getRuntimeBytecode(chainId: number, address: Address): Promise<Hex> {
  return createPublicReadClient(chainId).request({
    method: 'eth_getCode',
    params: [address, 'latest'],
  }) as Promise<Hex>;
}

export async function validateApprovalSpenders(input: {
  chainId: number;
  spenders: ApprovalSpenderDescriptor[];
  isActive?: () => boolean;
}): Promise<{
  valid: ApprovalSpenderDescriptor[];
  invalidCount: number;
  failedCount: number;
}> {
  const isActive = input.isActive ?? (() => true);
  const results: Array<{
    spender: ApprovalSpenderDescriptor;
    status: SpenderValidationStatus | 'failed';
  }> = [];
  let sentRequest = false;

  for (const spender of input.spenders) {
    if (!isActive()) break;
    const key = spenderValidationKey(input.chainId, spender.address);
    const cached = spenderValidationCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      results.push({ spender, status: cached.status });
      continue;
    }
    if (cached) spenderValidationCache.delete(key);
    if (sentRequest) await wait(SPENDER_VALIDATION_RPC_GAP_MS);
    if (!isActive()) break;
    sentRequest = true;
    try {
      const bytecode = await getRuntimeBytecode(input.chainId, spender.address);
      const status = bytecode === '0x' ? 'invalid' : 'valid';
      spenderValidationCache.set(key, {
        status,
        expiresAt: Date.now() + SPENDER_VALIDATION_CACHE_MS,
      });
      results.push({ spender, status });
    } catch {
      results.push({ spender, status: 'failed' });
    }
  }
  return {
    valid: results.filter((item) => item.status === 'valid').map((item) => item.spender),
    invalidCount: results.filter((item) => item.status === 'invalid').length,
    failedCount: results.filter((item) => item.status === 'failed').length,
  };
}

export function clearApprovalSpenderValidationCacheForTests(): void {
  spenderValidationCache.clear();
  allowanceReadQueue = Promise.resolve();
  lastAllowanceReadCompletedAt = 0;
}

function buildMatrix(
  account: Address,
  tokens: Token[],
  spenders: ApprovalSpenderDescriptor[],
): MatrixItem[] {
  return tokens.flatMap((token) => spenders.map((spender) => ({
    key: buildApprovalRecordKey(token.chainId, token.address, spender.address),
    token,
    spender,
    callData: encodeErc20AllowanceCall(account, spender.address),
  })));
}

async function readBatchWithSplit(
  chainId: number,
  items: MatrixItem[],
  isActive: () => boolean,
): Promise<Array<{ item: MatrixItem; allowance?: bigint }>> {
  if (!items.length || !isActive()) return [];
  try {
    const raw = await scheduleAllowanceRead(isActive, () => readMulticall({
      chainId,
      calls: items.map((item) => ({
        target: item.token.address,
        allowFailure: true,
        callData: item.callData,
      })),
      logContext: { source: 'approval-management' },
    }));
    if (!raw) return [];
    return items.map((item, index) => {
      const result = raw[index];
      if (!result?.success) return { item };
      try {
        return { item, allowance: decodeErc20AllowanceResult(result.returnData) };
      } catch {
        return { item };
      }
    });
  } catch {
    if (items.length === 1 || !isActive()) return items.map((item) => ({ item }));
    const middle = Math.ceil(items.length / 2);
    const left = await readBatchWithSplit(chainId, items.slice(0, middle), isActive);
    const right = await readBatchWithSplit(chainId, items.slice(middle), isActive);
    return [...left, ...right];
  }
}

function buildApprovalScanResult(
  rows: Array<{ item: MatrixItem; allowance?: bigint }>,
  totalCount: number,
  validation: { invalidCount: number; failedCount: number },
): ApprovalScanResult {
  return {
    records: rows.flatMap(({ item, allowance }) => (
      allowance !== undefined && allowance > 0n
        ? [{
          key: item.key,
          token: item.token,
          spender: item.spender,
          allowance,
          source: 'builtin' as const,
          risk: item.spender.trustLevel === 'musk-official' ? 'clear' as const : 'unknown' as const,
        }]
        : []
    )),
    failedCount: rows.filter((row) => row.allowance === undefined).length,
    totalCount,
    invalidSpenderCount: validation.invalidCount,
    spenderValidationFailedCount: validation.failedCount,
  };
}

export async function scanApprovalAllowances(input: {
  chainId: number;
  account: Address;
  tokens: Token[];
  spenders: ApprovalSpenderDescriptor[];
  isActive?: () => boolean;
  onProgress?: (completed: number, total: number) => void;
  onPartialResult?: (result: ApprovalScanResult) => void;
}): Promise<ApprovalScanResult> {
  const isActive = input.isActive ?? (() => true);
  const emptyValidation = { invalidCount: 0, failedCount: 0 };
  if (!isActive()) return buildApprovalScanResult([], 0, emptyValidation);
  const orderedTokens = prioritizeTokensByCachedBalance(input.account, input.tokens);
  if (!orderedTokens.length) {
    input.onProgress?.(0, 0);
    return buildApprovalScanResult([], 0, emptyValidation);
  }
  const validation = await validateApprovalSpenders({
    chainId: input.chainId,
    spenders: input.spenders,
    isActive,
  });
  if (!isActive()) {
    return buildApprovalScanResult([], 0, validation);
  }
  const matrix = buildMatrix(input.account, orderedTokens, validation.valid);
  const batches: MatrixItem[][] = [];
  for (let index = 0; index < matrix.length; index += ALLOWANCE_BATCH_SIZE) {
    batches.push(matrix.slice(index, index + ALLOWANCE_BATCH_SIZE));
  }
  const rows: Array<{ item: MatrixItem; allowance?: bigint }> = [];
  let completed = 0;
  for (let index = 0; index < batches.length && isActive(); index += 1) {
    const batch = batches[index];
    const batchRows = await readBatchWithSplit(input.chainId, batch, isActive);
    if (!isActive()) break;
    rows.push(...batchRows);
    completed += batch.length;
    input.onProgress?.(completed, matrix.length);
    input.onPartialResult?.(buildApprovalScanResult(rows, matrix.length, validation));
  }
  return buildApprovalScanResult(rows, matrix.length, validation);
}

export async function verifyExternalApprovalCandidates(input: {
  chainId: number;
  account: Address;
  candidates: readonly ExternalApprovalCandidate[];
  isActive?: () => boolean;
}): Promise<Map<string, ExternalApprovalVerification>> {
  const isActive = input.isActive ?? (() => true);
  const items: MatrixItem[] = input.candidates.map((candidate) => ({
    key: candidate.key,
    token: candidate.token,
    spender: candidate.spender,
    callData: encodeErc20AllowanceCall(input.account, candidate.spender.address),
  }));
  const rows = await readBatchWithSplit(input.chainId, items, isActive);
  if (!isActive()) return new Map();
  return new Map(rows.map(({ item, allowance }) => [
    item.key,
    allowance === undefined
      ? { status: 'failed' as const }
      : allowance > 0n
        ? { status: 'ready' as const, allowance }
        : { status: 'zero' as const, allowance: 0n },
  ]));
}

export function mergeApprovalTokens(current: Token[], refreshed: Token[]): {
  tokens: Token[];
  added: Token[];
} {
  const currentKeys = new Set(current.map(tokenKey));
  return {
    tokens: refreshed,
    added: refreshed.filter((token) => !currentKeys.has(tokenKey(token))),
  };
}
