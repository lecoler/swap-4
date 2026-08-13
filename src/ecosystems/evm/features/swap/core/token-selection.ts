import type { Token } from '../../../domains/routefi/types';
import { resolveDefaultTokenPair } from '../../../domains/tokens/common-tokens';
import { isAllowedStoredSwapPair } from './swap-token-pair-policy';

const selectionKey = (chainId: number) => 'w.swapTokens.v1:' + chainId;

interface StoredTokenSelection {
  tokenIn: string;
  tokenOut: string;
}

function normalizeAddress(address: string): string {
  return address.toLowerCase();
}

function resolveStorage(storage?: Storage): Storage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

function parseStoredSelection(value: string | null): StoredTokenSelection | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(value) as Partial<StoredTokenSelection>;
    if (typeof parsed.tokenIn === 'string' && typeof parsed.tokenOut === 'string') {
      return { tokenIn: normalizeAddress(parsed.tokenIn), tokenOut: normalizeAddress(parsed.tokenOut) };
    }
  } catch {
    // 本地缓存损坏时直接回退默认币对，避免阻塞首屏。
  }
  return undefined;
}

export function storeTokenSelection(
  chainId: number,
  tokenIn: Token,
  tokenOut: Token,
  storage?: Storage,
): void {
  try {
    resolveStorage(storage)?.setItem(
      selectionKey(chainId),
      JSON.stringify({ tokenIn: normalizeAddress(tokenIn.address), tokenOut: normalizeAddress(tokenOut.address) }),
    );
  } catch {
    // Selection is disposable and falls back to the current in-memory pair.
  }
}

export function hasUnresolvedStoredTokenSelection(
  chainId: number,
  tokens: Token[],
  storage?: Storage,
): boolean {
  const targetStorage = resolveStorage(storage);
  const stored = parseStoredSelection(targetStorage?.getItem(selectionKey(chainId)) ?? null);
  if (!stored) return false;
  const availableAddresses = new Set(tokens.map((token) => normalizeAddress(token.address)));
  return !availableAddresses.has(stored.tokenIn) || !availableAddresses.has(stored.tokenOut);
}

export function resolveStoredTokenSelection(
  chainId: number,
  tokens: Token[],
  storage?: Storage,
): { tokenIn?: Token; tokenOut?: Token } {
  const targetStorage = resolveStorage(storage);
  const stored = parseStoredSelection(targetStorage?.getItem(selectionKey(chainId)) ?? null);
  const { tokenIn: fallbackIn, tokenOut: fallbackOut } = resolveDefaultTokenPair(chainId, tokens);
  if (!stored) return { tokenIn: fallbackIn, tokenOut: fallbackOut };

  const tokenIn = tokens.find((token) => normalizeAddress(token.address) === stored.tokenIn) ?? fallbackIn;
  const tokenOut =
    tokens.find(
      (token) =>
        normalizeAddress(token.address) === stored.tokenOut &&
        normalizeAddress(token.address) !== normalizeAddress(tokenIn?.address ?? ''),
    ) ?? tokens.find((token) => normalizeAddress(token.address) !== normalizeAddress(tokenIn?.address ?? ''));
  const restored = { tokenIn, tokenOut };
  if (!isAllowedStoredSwapPair(chainId, { first: restored.tokenIn, second: restored.tokenOut })) {
    return { tokenIn: fallbackIn, tokenOut: fallbackOut };
  }
  return restored;
}
