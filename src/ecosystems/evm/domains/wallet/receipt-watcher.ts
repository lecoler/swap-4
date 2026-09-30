import { createPublicReadClient } from '../rpc/public-read-client';
import type { WalletState } from './wallet-types';

export interface SubmittedTxReceipt { status: 'success' | 'reverted' }
const pending = new Map<string, Promise<SubmittedTxReceipt>>();
const POLL_MS = 1_200;
const FALLBACK_MS = 10_000;
const TIMEOUT_MS = 180_000;

function parseReceipt(value: unknown): SubmittedTxReceipt | undefined {
  if (!value || typeof value !== 'object') return;
  const status = (value as { status?: unknown }).status;
  if (['0x1', '0x01', 1, 1n, 'success'].includes(status as string)) return { status: 'success' };
  if (['0x0', '0x00', 0, 0n, 'reverted'].includes(status as string)) return { status: 'reverted' };
}

async function bounded<T>(read: () => Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([Promise.resolve().then(read), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Receipt request timed out')), ms);
    })]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

function singleRead<T>(read: () => Promise<T>): () => Promise<T> {
  let flight: Promise<T> | undefined;
  return () => {
    if (flight) return flight;
    const task = Promise.resolve().then(read);
    flight = task;
    void task.finally(() => { if (flight === task) flight = undefined; }).catch(() => undefined);
    return task;
  };
}

/** One poller per chain/hash. Wallet reads are a fallback, never a parallel polling loop. */
export function watchSubmittedReceipt(state: WalletState, hash: `0x${string}`): Promise<SubmittedTxReceipt> {
  const key = `${state.chainId}:${hash.toLowerCase()}`;
  const existing = pending.get(key);if (existing) return existing;
  const task = (async () => {
    const client = createPublicReadClient(state.chainId);
    const deadline = Date.now() + TIMEOUT_MS;
    // An EIP-1193 request cannot be cancelled; never pile up reads if a provider hangs.
    const readPublic = singleRead(() => client.request({ method: 'eth_getTransactionReceipt', params: [hash] }));
    const readWallet = singleRead(async () => {
      const chain = await state.provider.request<string>({ method: 'eth_chainId' });
      if (BigInt(chain) !== BigInt(state.chainId)) return;
      return parseReceipt(await state.provider.request({ method: 'eth_getTransactionReceipt', params: [hash] }));
    });
    let nextFallbackAt = Date.now() + FALLBACK_MS;
    while (Date.now() < deadline) {
      let failed = false;
      try {
        const receipt = parseReceipt(await bounded(readPublic, Math.min(5_000, deadline - Date.now())));
        if (receipt) return receipt;
      } catch { failed = true; }
      if ((failed || Date.now() >= nextFallbackAt) && Date.now() < deadline) {
        try {
          const receipt = await bounded(readWallet, Math.min(5_000, deadline - Date.now()));
          if (receipt) return receipt;
        } catch { /* An unavailable receipt is not a reverted transaction. */ }
        nextFallbackAt = Date.now() + FALLBACK_MS;
      }
      if (Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, Math.min(POLL_MS, deadline - Date.now())));
    }
    throw new Error('Receipt confirmation timed out');
  })();
  pending.set(key, task);
  void task.finally(() => { if (pending.get(key) === task) pending.delete(key); }).catch(() => undefined);
  return task;
}
