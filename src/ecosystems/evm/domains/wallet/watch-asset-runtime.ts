import {
  createClient,
  custom,
  getAddress,
  type Address,
  type Hex,
} from 'viem';
import { watchAsset } from 'viem/actions';
import { getChain, toViemChain, ZERO_ADDRESS } from '../../config/chains';
import { createPublicReadClient } from '../rpc/public-read-client';
import type { Token } from '../routefi/types';
import type { WalletState } from './wallet-types';

export type WalletWatchAssetErrorReason =
  | 'wrong-network'
  | 'invalid-token'
  | 'missing-contract'
  | 'cancelled'
  | 'unsupported'
  | 'invalid-params'
  | 'pending-request'
  | 'rpc-unavailable'
  | 'unknown';

export type WalletWatchAssetResult =
  | { status: 'added' }
  | { status: 'declined' }
  | { status: 'error'; reason: WalletWatchAssetErrorReason };

interface WalletWatchAssetInput {
  chainId: number;
  wallet: WalletState;
  token: Token;
  origin?: string;
}

function errorRecord(error: unknown): Record<string, unknown> | undefined {
  return typeof error === 'object' && error !== null
    ? error as Record<string, unknown>
    : undefined;
}

function providerErrorCode(error: unknown): number | undefined {
  const visited = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current && !visited.has(current); depth += 1) {
    visited.add(current);
    const record = errorRecord(current);
    if (!record) return undefined;
    const rawCode = record.code;
    if (typeof rawCode === 'number' && Number.isFinite(rawCode)) return rawCode;
    if (typeof rawCode === 'string' && /^-?\d+$/.test(rawCode)) return Number(rawCode);
    current = record.cause ?? record.error;
  }
  return undefined;
}

function providerErrorMessage(error: unknown): string {
  const messages: string[] = [];
  const visited = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current && !visited.has(current); depth += 1) {
    visited.add(current);
    const record = errorRecord(current);
    if (!record) break;
    for (const value of [record.shortMessage, record.message, record.details]) {
      if (typeof value === 'string') messages.push(value);
    }
    current = record.cause ?? record.error;
  }
  return messages.join(' ').toLowerCase();
}

export function classifyWalletWatchAssetProviderError(error: unknown): WalletWatchAssetErrorReason {
  const code = providerErrorCode(error);
  if (code === 4001) return 'cancelled';
  if (code === -32601 || code === 4200) return 'unsupported';
  if (code === -32602) return 'invalid-params';
  if (code === -32002) return 'pending-request';

  const message = providerErrorMessage(error);
  if (message.includes('user rejected') || message.includes('user denied')) return 'cancelled';
  if (message.includes('already pending') || message.includes('request already pending')) return 'pending-request';
  if (message.includes('not supported') || message.includes('unsupported method')) return 'unsupported';
  return 'unknown';
}

export function normalizeWalletAssetImage(
  image: string | undefined,
  origin: string | undefined,
): string | undefined {
  const value = image?.trim();
  if (!value) return undefined;
  try {
    const originUrl = origin ? new URL(origin) : undefined;
    const url = new URL(value, originUrl);
    if (url.username || url.password) return undefined;
    if (url.protocol === 'https:') return url.href;
    if (
      originUrl
      && url.origin === originUrl.origin
      && (url.protocol === 'http:' || url.protocol === 'https:')
    ) {
      return url.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function hasValidTokenMetadata(token: Token): boolean {
  const symbol = token.symbol.trim();
  return (
    symbol === token.symbol
    && Array.from(symbol).length > 0
    && Array.from(symbol).length <= 11
    && Number.isInteger(token.decimals)
    && token.decimals >= 0
    && token.decimals <= 36
  );
}

function hasContractCode(code: unknown): code is Hex {
  return typeof code === 'string' && /^0x[0-9a-fA-F]+$/.test(code) && !/^0x0*$/.test(code);
}

export async function requestWalletWatchAsset(
  input: WalletWatchAssetInput,
): Promise<WalletWatchAssetResult> {
  if (input.wallet.chainId !== input.chainId || input.token.chainId !== input.chainId) {
    return { status: 'error', reason: 'wrong-network' };
  }

  let address: Address;
  try {
    address = getAddress(input.token.address);
  } catch {
    return { status: 'error', reason: 'invalid-token' };
  }
  if (address.toLowerCase() === ZERO_ADDRESS || !hasValidTokenMetadata(input.token)) {
    return { status: 'error', reason: 'invalid-token' };
  }

  let code: unknown;
  try {
    code = await createPublicReadClient(input.chainId).request({
      method: 'eth_getCode',
      params: [address, 'latest'],
    });
  } catch {
    return { status: 'error', reason: 'rpc-unavailable' };
  }
  if (!hasContractCode(code)) return { status: 'error', reason: 'missing-contract' };

  const chain = toViemChain(getChain(input.chainId));
  const client = createClient({
    account: input.wallet.account,
    chain,
    transport: custom(input.wallet.provider),
  });
  const image = normalizeWalletAssetImage(input.token.logoUrl, input.origin);

  try {
    const added = await watchAsset(client, {
      type: 'ERC20',
      options: {
        address,
        symbol: input.token.symbol,
        decimals: input.token.decimals,
        ...(image ? { image } : {}),
      },
    });
    return added ? { status: 'added' } : { status: 'declined' };
  } catch (error) {
    return {
      status: 'error',
      reason: classifyWalletWatchAssetProviderError(error),
    };
  }
}
