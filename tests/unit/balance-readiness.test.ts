import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import {
  clearBalanceReadinessCache,
  ensureBalanceReady,
  markBalanceStale,
} from '../../src/ecosystems/evm/domains/wallet/balance-readiness';

const erc20Key = {
  chainId: 56,
  owner: '0x1111111111111111111111111111111111111111' as const,
  token: '0x2222222222222222222222222222222222222222' as const,
};

describe('balance readiness cache', () => {
  beforeEach(() => clearBalanceReadinessCache());

  it('reuses ERC20 balance until a transaction marks it dirty', async () => {
    const read = vi.fn().mockResolvedValue(100n);
    await ensureBalanceReady({ ...erc20Key, read });
    await ensureBalanceReady({ ...erc20Key, read });
    expect(read).toHaveBeenCalledOnce();

    markBalanceStale(erc20Key);
    await ensureBalanceReady({ ...erc20Key, read });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reuses native balance for 3000ms only', async () => {
    const read = vi.fn().mockResolvedValue(100n);
    const key = { ...erc20Key, token: ZERO_ADDRESS as `0x${string}` };
    await ensureBalanceReady({ ...key, read, now: 1_000 });
    await ensureBalanceReady({ ...key, read, now: 3_999 });
    await ensureBalanceReady({ ...key, read, now: 4_001 });
    expect(read).toHaveBeenCalledTimes(2);
  });
});
