import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeAbiParameters, keccak256, parseAbiParameters } from 'viem';
import {
  fetchPancakeBinPositionRowsByOwner,
  getPancakeBinTokenId,
  mapPancakeBinApiRowsToTokenIds,
} from '../liquidity/adapters/v4/pancake-bin-position-api';

describe('pancake bin position api helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('derives ERC1155 tokenId from poolId and binId', () => {
    const poolId = '0x1111111111111111111111111111111111111111111111111111111111111111';
    const tokenId = getPancakeBinTokenId(poolId, 8_388_608);
    const manual = BigInt(
      keccak256(encodeAbiParameters(parseAbiParameters('bytes32, uint256'), [poolId, 8_388_608n])),
    ).toString();

    expect(tokenId).toBe(manual);
  });

  it('filters bins by poolId and positive user shares', () => {
    const poolId = '0x2222222222222222222222222222222222222222222222222222222222222222';
    const ids = mapPancakeBinApiRowsToTokenIds(
      [
        {
          poolId,
          reserveOfBins: [
            { binId: 10, userSharesOfBin: '0' },
            { binId: 11, userSharesOfBin: '42' },
          ],
        },
        {
          poolId: '0x3333333333333333333333333333333333333333333333333333333333333333',
          reserveOfBins: [{ binId: 12, userSharesOfBin: '99' }],
        },
      ],
      poolId,
    );

    expect(ids).toEqual([getPancakeBinTokenId(poolId, 11)]);
  });

  it('fetches pancake bin rows with pagination', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          rows: [{ poolId: `0x${'1'.repeat(64)}`, reserveOfBins: [] }],
          pageInfo: { hasNextPage: true, endCursor: 'next-cursor' },
        })),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          rows: [{ poolId: `0x${'2'.repeat(64)}`, reserveOfBins: [] }],
          pageInfo: { hasNextPage: false, endCursor: null },
        })),
      );
    vi.stubGlobal('fetch', fetchMock);

    const rows = await fetchPancakeBinPositionRowsByOwner({
      chainId: 56,
      owner: '0x1111111111111111111111111111111111111111',
    });

    expect(rows).toHaveLength(2);
    expect(fetchMock.mock.calls[0][0]).toContain('/bsc/poolsByOwner/0x1111111111111111111111111111111111111111');
    expect(fetchMock.mock.calls[1][0]).toContain('after=next-cursor');
  });
});
