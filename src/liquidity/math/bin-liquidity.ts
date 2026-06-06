export const BIN_LIQUIDITY_PRECISION = 10n ** 18n;

export interface BinLiquidityDistributionInput {
  activeId: bigint;
  binCountX: number;
  binCountY: number;
}

export interface BinLiquidityDistribution {
  ids: bigint[];
  deltaIds: bigint[];
  distributionX: bigint[];
  distributionY: bigint[];
}

function getTotalBins(binCountX: number, binCountY: number): number {
  return binCountX > 0 && binCountY > 0 ? binCountX + binCountY - 1 : binCountX + binCountY;
}

function getAbsoluteBinId(activeId: bigint, index: number, binCountY: number): bigint {
  return activeId + BigInt(index) - (binCountY > 0 ? BigInt(binCountY - 1) : 0n);
}

function getShare(binCount: number): bigint {
  return binCount > 0 ? BIN_LIQUIDITY_PRECISION / BigInt(binCount) : 0n;
}

export function buildBinLiquidityDistribution(input: BinLiquidityDistributionInput): BinLiquidityDistribution {
  if (input.binCountX < 0 || input.binCountY < 0) throw new Error('Bin counts must not be negative');
  const totalBins = getTotalBins(input.binCountX, input.binCountY);
  if (totalBins <= 0) throw new Error('At least one bin must be selected');

  const xShare = getShare(input.binCountX);
  const yShare = getShare(input.binCountY);
  const ids: bigint[] = [];
  const deltaIds: bigint[] = [];
  const distributionX: bigint[] = [];
  const distributionY: bigint[] = [];

  for (let index = 0; index < totalBins; index += 1) {
    // Bin 池以 activeId 为中心，左侧偏 Y，右侧偏 X，中间 bin 同时接收两边分布。
    const id = getAbsoluteBinId(input.activeId, index, input.binCountY);
    ids.push(id);
    deltaIds.push(id - input.activeId);
    distributionX.push(id >= input.activeId ? xShare : 0n);
    distributionY.push(id <= input.activeId ? yShare : 0n);
  }

  return {
    ids,
    deltaIds,
    distributionX,
    distributionY,
  };
}
