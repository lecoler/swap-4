import { ZERO_ADDRESS } from '../../config/chains';
import type { Address, TxPayload } from '../routefi/types';
import { readErc20Allowance } from './allowance';
import type { AllowanceReadClient } from './allowance';
import type { SwapApprovalMode } from './swap-approval-mode';
import { decodeFunctionData, erc20Abi } from 'viem';

export interface SwapAllowanceContext {
  chainId: number;
  account: Address;
  token: Address;
  spender: Address;
}

export type SwapAllowanceSnapshot =
  | (SwapAllowanceContext & {
      status: 'ready';
      allowance: bigint;
      revision: number;
      observedAt: number;
    })
  | (SwapAllowanceContext & {
      status: 'stale';
      revision: number;
      invalidatedAt: number;
    })
  | (SwapAllowanceContext & {
      status: 'unknown';
      revision: number;
      reason: 'missing' | 'read-failed';
    });

export interface SwapApprovalDecisionKey extends SwapAllowanceContext {
  snapshotRevision: number;
  mode: SwapApprovalMode;
  requiredAmount: bigint;
}

type AllowanceReader = (context: SwapAllowanceContext) => Promise<bigint>;

const snapshots = new Map<string, SwapAllowanceSnapshot>();
const inFlight = new Map<string, {
  revision: number;
  force: boolean;
  promise: Promise<SwapAllowanceSnapshot>;
}>();

function normalizeAddress(value: Address): Address {
  return value.toLowerCase() as Address;
}

function normalizeContext(context: SwapAllowanceContext): SwapAllowanceContext {
  return {
    chainId: context.chainId,
    account: normalizeAddress(context.account),
    token: normalizeAddress(context.token),
    spender: normalizeAddress(context.spender),
  };
}

export function buildSwapAllowanceContextKey(context: SwapAllowanceContext): string {
  const normalized = normalizeContext(context);
  return [
    normalized.chainId,
    normalized.account,
    normalized.token,
    normalized.spender,
  ].join(':');
}

export function buildSwapApprovalDecisionKey(input: SwapApprovalDecisionKey): string {
  return [
    buildSwapAllowanceContextKey(input),
    input.snapshotRevision,
    input.mode,
    input.requiredAmount.toString(),
  ].join(':');
}

function nextRevision(key: string): number {
  return (snapshots.get(key)?.revision ?? 0) + 1;
}

export function clearSwapAllowanceSnapshots(): void {
  snapshots.clear();
  inFlight.clear();
}

export function getSwapAllowanceSnapshot(context: SwapAllowanceContext): SwapAllowanceSnapshot {
  const normalized = normalizeContext(context);
  return snapshots.get(buildSwapAllowanceContextKey(normalized)) ?? {
    ...normalized,
    status: 'unknown',
    revision: 0,
    reason: 'missing',
  };
}

export function writeSwapAllowanceSnapshot(
  context: SwapAllowanceContext & { allowance: bigint; observedAt?: number },
): SwapAllowanceSnapshot {
  const normalized = normalizeContext(context);
  const key = buildSwapAllowanceContextKey(normalized);
  const snapshot: SwapAllowanceSnapshot = {
    ...normalized,
    status: 'ready',
    allowance: context.allowance,
    revision: nextRevision(key),
    observedAt: context.observedAt ?? Date.now(),
  };
  snapshots.set(key, snapshot);
  return snapshot;
}

export function markSwapAllowanceSnapshotStale(context: SwapAllowanceContext): SwapAllowanceSnapshot {
  const normalized = normalizeContext(context);
  const key = buildSwapAllowanceContextKey(normalized);
  const snapshot: SwapAllowanceSnapshot = {
    ...normalized,
    status: 'stale',
    revision: nextRevision(key),
    invalidatedAt: Date.now(),
  };
  snapshots.set(key, snapshot);
  return snapshot;
}

export function writeSwapAllowanceUnknown(
  context: SwapAllowanceContext,
  reason: 'missing' | 'read-failed' = 'read-failed',
): SwapAllowanceSnapshot {
  const normalized = normalizeContext(context);
  const key = buildSwapAllowanceContextKey(normalized);
  const snapshot: SwapAllowanceSnapshot = {
    ...normalized,
    status: 'unknown',
    revision: nextRevision(key),
    reason,
  };
  snapshots.set(key, snapshot);
  return snapshot;
}

async function defaultRead(context: SwapAllowanceContext, client?: AllowanceReadClient): Promise<bigint> {
  return readErc20Allowance({
    chainId: context.chainId,
    owner: context.account,
    token: context.token,
    spender: context.spender,
    client,
  });
}

async function readSnapshot(input: SwapAllowanceContext & {
  read?: AllowanceReader;
  client?: AllowanceReadClient;
  force: boolean;
}): Promise<SwapAllowanceSnapshot> {
  const context = normalizeContext(input);
  if (context.token === ZERO_ADDRESS) {
    return writeSwapAllowanceSnapshot({ ...context, allowance: 0n });
  }
  const key = buildSwapAllowanceContextKey(context);
  const existing = snapshots.get(key);
  if (!input.force && existing?.status === 'ready') return existing;
  const pending = inFlight.get(key);
  if (pending) {
    if (!input.force || pending.force) return pending.promise;
    try {
      await pending.promise;
    } catch {
      // A submit-time force read must still run after an older preload failed.
    }
    return readSnapshot(input);
  }

  const revision = nextRevision(key);
  snapshots.set(key, {
    ...context,
    status: 'stale',
    revision,
    invalidatedAt: Date.now(),
  });
  const promise = (input.read ? input.read(context) : defaultRead(context, input.client))
    .then((allowance) => {
      if (snapshots.get(key)?.revision !== revision) return getSwapAllowanceSnapshot(context);
      const ready: SwapAllowanceSnapshot = {
        ...context,
        status: 'ready',
        allowance,
        revision,
        observedAt: Date.now(),
      };
      snapshots.set(key, ready);
      return ready;
    })
    .catch((error) => {
      if (snapshots.get(key)?.revision === revision) {
        snapshots.set(key, {
          ...context,
          status: 'unknown',
          revision,
          reason: 'read-failed',
        });
      }
      throw error;
    })
    .finally(() => {
      if (inFlight.get(key)?.revision === revision) inFlight.delete(key);
    });
  inFlight.set(key, { revision, force: input.force, promise });
  return promise;
}

export function ensureSwapAllowanceSnapshot(input: SwapAllowanceContext & {
  read?: AllowanceReader;
  client?: AllowanceReadClient;
}): Promise<SwapAllowanceSnapshot> {
  return readSnapshot({ ...input, force: false });
}

export function refreshSwapAllowanceSnapshot(input: SwapAllowanceContext & {
  read?: AllowanceReader;
  client?: AllowanceReadClient;
}): Promise<SwapAllowanceSnapshot> {
  return readSnapshot({ ...input, force: true });
}

export function allowanceContextFromApproveTx(input: {
  chainId: number;
  account: Address;
  approveTx?: TxPayload;
}): SwapAllowanceContext | undefined {
  if (!input.approveTx) return undefined;
  try {
    const decoded = decodeFunctionData({ abi: erc20Abi, data: input.approveTx.data });
    if (decoded.functionName !== 'approve') return undefined;
    const [spender] = decoded.args;
    return normalizeContext({
      chainId: input.chainId,
      account: input.account,
      token: input.approveTx.to,
      spender,
    });
  } catch {
    return undefined;
  }
}

export async function refreshSwapAllowanceFromApproveTx(input: {
  chainId: number;
  account: Address;
  approveTx?: TxPayload;
  read?: AllowanceReader;
}): Promise<SwapAllowanceSnapshot | undefined> {
  const context = allowanceContextFromApproveTx(input);
  if (!context) return undefined;
  return refreshSwapAllowanceSnapshot({ ...context, read: input.read });
}
