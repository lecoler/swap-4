import { PublicKey, type Connection } from '@solana/web3.js';
import { isNativeSolanaToken, isSolanaPublicKey, normalizeSolanaMintForApi } from './address';
import { formatSolanaUnits } from './amount';
import { SOL_NATIVE_TOKEN_ID } from './config';
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from './spl-token-lite';
import { isSolanaCommonToken } from './token-list';
import type { SolanaTokenBalanceInfo } from './token-selection';
import type { SolanaToken } from './types';

export interface SolanaParsedTokenAccountsConnection {
  getParsedTokenAccountsByOwner: (
    owner: PublicKey,
    filter: { programId: PublicKey },
  ) => Promise<{ value: Array<{ account: { data: { parsed: { info: { mint?: string; tokenAmount?: { amount?: string; decimals?: number } } } } } }> }>;
}

function getParsedAmount(account: unknown): { amount: string; decimals: number } | undefined {
  const parsed = (account as { account?: { data?: { parsed?: { info?: { tokenAmount?: { amount?: string; decimals?: number } } } } } })
    .account?.data?.parsed?.info?.tokenAmount;
  if (!parsed || typeof parsed.amount !== 'string' || typeof parsed.decimals !== 'number') return undefined;
  return { amount: parsed.amount, decimals: parsed.decimals };
}

export async function readSolanaNativeBalance(
  connection: Pick<Connection, 'getBalance'>,
  publicKey: string | PublicKey,
): Promise<string> {
  const owner = typeof publicKey === 'string' ? createPublicKey(publicKey) : publicKey;
  return String(await connection.getBalance(owner));
}

export function buildSolanaNativeBalanceMap(rawLamports: string | number | bigint): Record<string, SolanaTokenBalanceInfo> {
  const raw = BigInt(rawLamports);
  const balance = {
    raw,
    formatted: formatSolanaUnits(raw, 9),
  };

  return {
    [SOL_NATIVE_TOKEN_ID]: balance,
  };
}

export async function readSolanaTokenBalances(
  connection: SolanaParsedTokenAccountsConnection,
  publicKey: string | PublicKey,
  tokens: SolanaToken[],
): Promise<Record<string, SolanaTokenBalanceInfo>> {
  const owner = typeof publicKey === 'string' ? createPublicKey(publicKey) : publicKey;
  const splTokens = tokens.filter((token) => !isNativeSolanaToken(token.mint));
  const mints = new Map(splTokens.map((token) => [normalizeSolanaMintForApi(token.mint), token]));
  const balances: Record<string, SolanaTokenBalanceInfo> = {};
  if (!mints.size) return balances;

  const tokenProgram = (token: SolanaToken): boolean | undefined => (
    isSolanaCommonToken(token.mint) ? false : token.isToken2022
  );
  const programIds = [
    splTokens.some((token) => tokenProgram(token) !== true) ? TOKEN_PROGRAM_ID : undefined,
    splTokens.some((token) => tokenProgram(token) !== false) ? TOKEN_2022_PROGRAM_ID : undefined,
  ].filter((programId): programId is PublicKey => Boolean(programId));
  const scannedPrograms = new Set<boolean>();

  for (const programId of programIds) {
    let response: Awaited<ReturnType<SolanaParsedTokenAccountsConnection['getParsedTokenAccountsByOwner']>>;
    try {
      response = await connection.getParsedTokenAccountsByOwner(owner, { programId });
    } catch {
      continue;
    }
    scannedPrograms.add(programId.equals(TOKEN_2022_PROGRAM_ID));
    for (const account of response.value) {
      const mint = (account.account.data.parsed.info as { mint?: string }).mint;
      if (!mint || !mints.has(mint)) continue;
      const token = mints.get(mint);
      if (!token) continue;
      const amount = getParsedAmount(account);
      if (!amount) continue;
      const raw = (balances[token.mint]?.raw ?? 0n) + BigInt(amount.amount);
      balances[token.mint] = {
        raw,
        formatted: formatSolanaUnits(raw, amount.decimals),
      };
    }
  }

  // Unknown mints require both successful scans before absence can mean zero.
  for (const token of mints.values()) {
    const program = tokenProgram(token);
    if (program === undefined ? scannedPrograms.size !== 2 : !scannedPrograms.has(program)) continue;
    balances[token.mint] ??= { raw: 0n, formatted: formatSolanaUnits(0n, token.decimals) };
  }

  return balances;
}

function createPublicKey(value: string): PublicKey {
  if (!isSolanaPublicKey(value)) throw new Error(`Invalid Solana public key: ${value}`);
  return new PublicKey(value);
}
