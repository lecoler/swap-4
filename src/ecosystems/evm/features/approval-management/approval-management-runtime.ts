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
}): Promise<{
  valid: ApprovalSpenderDescriptor[];
  invalidCount: number;
  failedCount: number;
}> {
  const results = await Promise.all(input.spenders.map(async (spender) => {
    try {
      const bytecode = await getRuntimeBytecode(input.chainId, spender.address);
      return { spender, status: bytecode === '0x' ? 'invalid' : 'valid' } as const;
    } catch {
      return { spender, status: 'failed' } as const;
    }
  }));
  return {
    valid: results.filter((item) => item.status === 'valid').map((item) => item.spender),
    invalidCount: results.filter((item) => item.status === 'invalid').length,
    failedCount: results.filter((item) => item.status === 'failed').length,
  };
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
    const raw = await readMulticall({
      chainId,
      calls: items.map((item) => ({
        target: item.token.address,
        allowFailure: true,
        callData: item.callData,
      })),
      logContext: { source: 'approval-management' },
    });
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
    // Recursive recovery stays inside the current top-level worker so the
    // overall RPC concurrency remains capped at two.
    const left = await readBatchWithSplit(chainId, items.slice(0, middle), isActive);
    const right = await readBatchWithSplit(chainId, items.slice(middle), isActive);
    return [...left, ...right];
  }
}

export async function scanApprovalAllowances(input: {
  chainId: number;
  account: Address;
  tokens: Token[];
  spenders: ApprovalSpenderDescriptor[];
  isActive?: () => boolean;
  onProgress?: (completed: number, total: number) => void;
}): Promise<ApprovalScanResult> {
  const isActive = input.isActive ?? (() => true);
  const validation = await validateApprovalSpenders(input);
  if (!isActive()) {
    return {
      records: [],
      failedCount: 0,
      totalCount: 0,
      invalidSpenderCount: validation.invalidCount,
      spenderValidationFailedCount: validation.failedCount,
    };
  }
  const matrix = buildMatrix(input.account, input.tokens, validation.valid);
  const batches: MatrixItem[][] = [];
  for (let index = 0; index < matrix.length; index += 150) {
    batches.push(matrix.slice(index, index + 150));
  }
  const rows: Array<{ item: MatrixItem; allowance?: bigint }> = [];
  let nextBatch = 0;
  let completed = 0;
  const worker = async () => {
    while (nextBatch < batches.length && isActive()) {
      const batch = batches[nextBatch++];
      const result = await readBatchWithSplit(input.chainId, batch, isActive);
      if (!isActive()) return;
      rows.push(...result);
      completed += batch.length;
      input.onProgress?.(completed, matrix.length);
    }
  };
  await Promise.all([worker(), worker()]);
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
    totalCount: matrix.length,
    invalidSpenderCount: validation.invalidCount,
    spenderValidationFailedCount: validation.failedCount,
  };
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
