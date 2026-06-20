import { describe, expect, it, vi } from 'vitest';
import { scanV4NftPositionIdsByOwner } from '../liquidity/adapters/v4/v4-nft-position-scanner';

describe('scanV4NftPositionIdsByOwner', () => {
  it('reads nextTokenId and filters ownerOf results', async () => {
    const client = {
      readContract: vi.fn().mockResolvedValue(4n),
      multicall: vi.fn().mockResolvedValue([
        { result: '0x1111111111111111111111111111111111111111' },
        { result: '0x2222222222222222222222222222222222222222' },
        { error: new Error('burned') },
      ]),
    };

    const ids = await scanV4NftPositionIdsByOwner({
      client,
      positionManager: '0x9999999999999999999999999999999999999999',
      owner: '0x1111111111111111111111111111111111111111',
      abi: [],
      batchSize: 100,
    });

    expect(ids).toEqual(['1']);
    expect(client.readContract).toHaveBeenCalledWith(expect.objectContaining({ functionName: 'nextTokenId' }));
    expect(client.multicall).toHaveBeenCalledWith(expect.objectContaining({ allowFailure: true }));
  });
});
