import { isNativeSolanaToken, isSolanaPublicKey, normalizeSolanaMintForApi } from './address';
import {
  SOLANA_RPC_URL,
  SOLANA_TOKEN_2022_PROGRAM,
  SOLANA_TOKEN_PROGRAM,
  USDC_MINT,
  USDT_MINT,
  WSOL_MINT,
} from './config';

interface SolanaAccountInfoResponse {
  error?: { message?: string };
  result?: {
    value?: {
      owner?: string;
    } | null;
  };
}

const KNOWN_LEGACY_TOKEN_MINTS = new Set([WSOL_MINT, USDT_MINT, USDC_MINT]);
const mintProgramPromises = new Map<string, Promise<string | undefined>>();

async function requestSolanaMintProgramOwner(
  mint: string,
  fetcher: typeof fetch,
): Promise<string | undefined> {
  const response = await fetcher(SOLANA_RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getAccountInfo',
      params: [mint, { encoding: 'base64', commitment: 'confirmed' }],
    }),
  });
  const payload = await response.json().catch(() => undefined) as SolanaAccountInfoResponse | undefined;
  if (!response.ok) {
    throw new Error(`Failed to resolve Solana mint program: ${response.status}`);
  }
  if (payload?.error) {
    throw new Error(payload.error.message ?? 'Failed to resolve Solana mint program');
  }
  const owner = payload?.result?.value?.owner;
  if (owner !== SOLANA_TOKEN_PROGRAM && owner !== SOLANA_TOKEN_2022_PROGRAM) {
    // A missing/non-token account is unresolved, never a confirmed legacy mint.
    throw new Error('Solana mint token program is unavailable');
  }
  return owner;
}

export async function readSolanaMintProgramOwnerLite(
  mint: string,
  fetcher: typeof fetch = fetch,
): Promise<string | undefined> {
  if (isNativeSolanaToken(mint)) return undefined;
  const normalizedMint = normalizeSolanaMintForApi(mint);
  if (!isSolanaPublicKey(normalizedMint)) {
    throw new Error(`Invalid Solana public key: ${normalizedMint}`);
  }
  if (KNOWN_LEGACY_TOKEN_MINTS.has(normalizedMint)) return SOLANA_TOKEN_PROGRAM;

  if (fetcher !== fetch) {
    return requestSolanaMintProgramOwner(normalizedMint, fetcher);
  }

  let pending = mintProgramPromises.get(normalizedMint);
  if (!pending) {
    pending = requestSolanaMintProgramOwner(normalizedMint, fetcher).catch((error) => {
      mintProgramPromises.delete(normalizedMint);
      throw error;
    });
    mintProgramPromises.set(normalizedMint, pending);
  }
  return pending;
}

export async function isSolanaToken2022MintLite(
  mint: string,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  return (await readSolanaMintProgramOwnerLite(mint, fetcher)) === SOLANA_TOKEN_2022_PROGRAM;
}

export async function solanaPairHasToken2022(
  inputMint: string,
  outputMint: string,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  const [inputIsToken2022, outputIsToken2022] = await Promise.all([
    isSolanaToken2022MintLite(inputMint, fetcher),
    isSolanaToken2022MintLite(outputMint, fetcher),
  ]);
  return inputIsToken2022 || outputIsToken2022;
}
