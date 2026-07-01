import { beforeEach, describe, expect, it } from 'vitest';
import { clearPublicReadClientCacheForTests, createPublicReadClient } from '../../src/ecosystems/evm/domains/rpc/public-read-client';
import { clearRpcSelectionForTests } from '../../src/ecosystems/evm/domains/rpc/rpc-selector';

describe('public read client', () => {
  beforeEach(() => {
    clearRpcSelectionForTests();
    clearPublicReadClientCacheForTests();
  });

  it('reuses public read client for the same chain and endpoint signature', () => {
    const first = createPublicReadClient(56);
    const second = createPublicReadClient(56);

    expect(second).toBe(first);
  });
});
