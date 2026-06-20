interface V4NftScannerClient {
  readContract(input: {
    address: `0x${string}`;
    abi: readonly unknown[];
    functionName: string;
    args?: readonly unknown[];
  }): Promise<unknown>;
  multicall(input: unknown): Promise<unknown>;
}

interface V4NftMulticallResult {
  result?: unknown;
  status?: string;
  error?: unknown;
}

export async function scanV4NftPositionIdsByOwner(input: {
  client: V4NftScannerClient;
  positionManager: `0x${string}`;
  owner: `0x${string}`;
  abi: readonly unknown[];
  batchSize?: number;
}): Promise<string[]> {
  const nextTokenId = Number(
    await input.client.readContract({
      address: input.positionManager,
      abi: input.abi,
      functionName: 'nextTokenId',
    }),
  );
  if (!Number.isFinite(nextTokenId) || nextTokenId <= 1) return [];

  const matched: string[] = [];
  const batchSize = input.batchSize ?? 200;
  const owner = input.owner.toLowerCase();

  for (let start = 1; start < nextTokenId; start += batchSize) {
    const end = Math.min(start + batchSize, nextTokenId);
    const contracts = Array.from({ length: end - start }, (_, index) => ({
      address: input.positionManager,
      abi: input.abi,
      functionName: 'ownerOf',
      args: [BigInt(start + index)],
    }));

    // 部分 tokenId 可能已销毁或尚未铸造，allowFailure 保证单个失败不会中断整批扫描。
    const resultsRaw = await input.client.multicall({ contracts, allowFailure: true });
    const results = Array.isArray(resultsRaw) ? (resultsRaw as V4NftMulticallResult[]) : [];
    results.forEach((result, index) => {
      if (typeof result.result === 'string' && result.result.toLowerCase() === owner) {
        matched.push(String(start + index));
      }
    });
  }

  return matched;
}
