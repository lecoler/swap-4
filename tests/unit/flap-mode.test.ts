import { describe, expect, it } from 'vitest';
import { getFlapContracts } from '../../src/ecosystems/evm/domains/quotes/internal/flap-contracts';
import type { InternalPoolMatch } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import {
  buildFlapInitPlan,
} from '../../src/ecosystems/evm/features/swap/modes/flap/flap-mode';

const match: InternalPoolMatch = {
  kind: 'flap',
  mainTokenAddress: '0xa0c9769fcaaf40338514ec6401def4d8bbd07777',
  raisedTokenAddress: '0x0000000000000000000000000000000000000000',
  isSell: false,
};

describe('flap mode', () => {
  it('builds init aggregate3 with getTokenV8Safe and optional allowance', () => {
    const plan = buildFlapInitPlan({
      chainId: 56,
      match,
      owner: '0x1111111111111111111111111111111111111111',
      inputTokenAddress: '0x2222222222222222222222222222222222222222',
    });

    expect(plan.items.map((item) => item.id)).toEqual([
      'flap.getTokenV8Safe',
      `allowance.0x2222222222222222222222222222222222222222.${getFlapContracts(56)?.contract.toLowerCase()}`,
    ]);
  });
});
