import { encodeAbiParameters, keccak256, parseAbiParameters } from 'viem';

const PANCAKE_EXPLORER_API = 'https://explorer.pancakeswap.com/api';

const PANCAKE_EXPLORER_CHAIN_NAMES: Record<number, string> = {
  1: 'ethereum',
  56: 'bsc',
  97: 'bsc-testnet',
  204: 'opbnb',
  324: 'zksync',
  8453: 'base',
  42161: 'arbitrum',
  59144: 'linea',
};

export interface PancakeBinApiReserveOfBin {
  binId: number;
  userSharesOfBin: string;
}

export interface PancakeBinApiPositionRow {
  poolId: `0x${string}`;
  reserveOfBins: PancakeBinApiReserveOfBin[];
}

interface FetchPancakeBinPositionRowsInput {
  chainId: number;
  owner: `0x${string}`;
  after?: string;
}

interface PancakeBinApiPayload {
  rows?: PancakeBinApiPositionRow[];
  data?: { rows?: PancakeBinApiPositionRow[]; pageInfo?: PancakeBinApiPageInfo };
  pageInfo?: PancakeBinApiPageInfo;
}

interface PancakeBinApiPageInfo {
  hasNextPage?: boolean;
  endCursor?: string | null;
}

export function getPancakeBinTokenId(poolId: `0x${string}`, binId: number): string {
  // Pancake Infinity Bin ERC1155 tokenId = uint256(keccak256(abi.encode(poolId, binId)))。
  return BigInt(keccak256(encodeAbiParameters(parseAbiParameters('bytes32, uint256'), [poolId, BigInt(binId)]))).toString();
}

export function mapPancakeBinApiRowsToTokenIds(
  rows: PancakeBinApiPositionRow[],
  expectedPoolId: `0x${string}`,
): string[] {
  const expected = expectedPoolId.toLowerCase();
  return rows
    .filter((row) => row.poolId.toLowerCase() === expected)
    .flatMap((row) =>
      row.reserveOfBins
        .filter((bin) => {
          try {
            return BigInt(bin.userSharesOfBin || '0') > 0n;
          } catch {
            return false;
          }
        })
        .map((bin) => getPancakeBinTokenId(row.poolId, bin.binId)),
    );
}

export async function fetchPancakeBinPositionRowsByOwner(
  input: FetchPancakeBinPositionRowsInput,
): Promise<PancakeBinApiPositionRow[]> {
  const chainName = PANCAKE_EXPLORER_CHAIN_NAMES[input.chainId];
  if (!chainName) return [];

  const url = new URL(`${PANCAKE_EXPLORER_API}/cached/pools/positions/infinityBin/${chainName}/poolsByOwner/${input.owner}`);
  if (input.after) url.searchParams.set('after', input.after);

  const response = await fetch(url.toString());
  if (!response.ok) throw new Error(`Pancake Bin positions API failed: ${response.status}`);
  const payload = (await response.json()) as PancakeBinApiPayload;
  const rows = payload.rows ?? payload.data?.rows ?? [];
  const pageInfo = payload.pageInfo ?? payload.data?.pageInfo;
  if (pageInfo?.hasNextPage && pageInfo.endCursor) {
    return rows.concat(await fetchPancakeBinPositionRowsByOwner({ ...input, after: pageInfo.endCursor }));
  }
  return rows;
}
