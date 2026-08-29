import { describe, expect, it } from 'vitest';
import { bindBscUnifiedV7InternalIntent } from '../../src/ecosystems/evm/domains/unified/chains/bsc/internal-intent';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import type { BscInternalAggregatorIntent } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-types';

describe('BSC Unified internal intent', () => {
  it('binds quote, approval and execution identities to the current V7 profile', () => {
    const legacy = {
      provider: 'bsc-internal-aggregator-v1',
      chainId: 56,
      kind: 'cheese',
      direction: 'buy',
      quoteSide: 'exactIn',
      selectedInputTokenAddress: '0x0000000000000000000000000000000000000000',
      selectedOutputTokenAddress: '0x7bc86A5121921390549c72953A3391C0cC5d6666',
      nativeIn: true,
      nativeOut: false,
      quoteParamTokenInAddress: '0x0000000000000000000000000000000000000000',
      quoteParamTokenOutAddress: '0x7bc86A5121921390549c72953A3391C0cC5d6666',
      routeInputTokenAddress: BSC_UNIFIED_V7_PROFILE.wrappedNative,
      routeOutputTokenAddress: '0x7bc86A5121921390549c72953A3391C0cC5d6666',
      mainTokenAddress: '0x7bc86A5121921390549c72953A3391C0cC5d6666',
      actualRaisedTokenAddress: '0xbe9D156892E55e7154BcD3cB0FEA677F9D3103E1',
      settlementRouteTokenAddress: '0xbe9D156892E55e7154BcD3cB0FEA677F9D3103E1',
      venueKey: `0x${'11'.repeat(32)}`,
      adapterAddress: '0x720C2f2bB38844081B08DCFBCE70DBB3DC777323',
      adapterData: '0x',
      adapterDataHash: `0x${'22'.repeat(32)}`,
      quoteEngineAddress: '0xD50E39f91DBEB9C0b017DB359F3497A23E841BE2',
      swapExecutorAddress: '0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F',
      approvalSpenderAddress: '0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F',
      capabilityRevision: 'cheese:test',
      configVersion: 'legacy',
    } satisfies BscInternalAggregatorIntent;

    const bound = bindBscUnifiedV7InternalIntent(legacy);

    expect(bound.quoteEngineAddress).toBe(BSC_UNIFIED_V7_PROFILE.quoteFacade);
    expect(bound.swapExecutorAddress).toBe(BSC_UNIFIED_V7_PROFILE.executor);
    expect(bound.approvalSpenderAddress).toBe(BSC_UNIFIED_V7_PROFILE.executor);
    expect(bound.adapterAddress).toBe(BSC_UNIFIED_V7_PROFILE.internalAdapter);
    expect(bound.configVersion).toContain(BSC_UNIFIED_V7_PROFILE.profileRevision);
  });

  it.each(['fourmeme', 'openfour', 'flap', 'cheese'] as const)(
    'binds %s Exact Output to the compatibility quote and shared current executor',
    (kind) => {
      const exactInput = bindBscUnifiedV7InternalIntent({
        ...({} as BscInternalAggregatorIntent),
        kind,
        quoteSide: 'exactOut',
      });
      const compatibility = BSC_UNIFIED_V7_PROFILE.exactOutputCompatibility;

      expect(exactInput.quoteEngineAddress).toBe(compatibility.quoteFacade);
      expect(exactInput.swapExecutorAddress).toBe(compatibility.executor);
      expect(exactInput.approvalSpenderAddress).toBe(compatibility.executor);
      expect(exactInput.swapExecutorAddress).toBe(BSC_UNIFIED_V7_PROFILE.executor);
      expect(exactInput.approvalSpenderAddress).toBe(BSC_UNIFIED_V7_PROFILE.executor);
      expect(exactInput.configVersion).toContain(compatibility.id);
    },
  );
});
