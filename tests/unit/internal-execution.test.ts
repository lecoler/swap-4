import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import {
  buildInternalCapabilityRevision,
  requireInternalQuoteIntent,
  resolveInternalExecutionRoute,
} from '../../src/ecosystems/evm/domains/quotes/internal/internal-execution';
import { buildInternalPoolSessionKey } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';

const mainTokenAddress = '0x1111111111111111111111111111111111111111' as const;
const raisedTokenAddress = '0x2222222222222222222222222222222222222222' as const;
const contract = '0x3333333333333333333333333333333333333333';
const helper = '0x4444444444444444444444444444444444444444';

function capabilityRevision() {
  return buildInternalCapabilityRevision({
    kind: 'fourmeme',
    contract,
    helper,
    mainTokenAddress,
    actualRaisedTokenAddress: raisedTokenAddress,
    status: 0,
    templateOrVersion: 1,
  });
}

describe('internal execution identity', () => {
  it('derives the official FourMeme bridge for native settlement on an ERC-20 raised pool', () => {
    expect(resolveInternalExecutionRoute({
      chainId: 56,
      kind: 'fourmeme',
      actualRaisedTokenAddress: raisedTokenAddress,
      settlementPreference: 'native',
    })).toBe('fourmeme-native-bridge');
  });

  it('rejects a native bridge quote without an explicit initialized intent', () => {
    expect(() => requireInternalQuoteIntent({
      chainId: 56,
      kind: 'fourmeme',
      mainTokenAddress,
      actualRaisedTokenAddress: raisedTokenAddress,
      direction: 'buy',
      executionRoute: 'fourmeme-native-bridge',
      capabilityRevision: capabilityRevision(),
    })).toThrow('INTERNAL_EXECUTION_IDENTITY_CHANGED');
  });

  it('rejects a raised-direct route carrying a native settlement preference', () => {
    const revision = capabilityRevision();
    expect(() => requireInternalQuoteIntent({
      chainId: 56,
      kind: 'fourmeme',
      mainTokenAddress,
      actualRaisedTokenAddress: raisedTokenAddress,
      direction: 'buy',
      executionRoute: 'raised-direct',
      capabilityRevision: revision,
      intent: {
        kind: 'fourmeme',
        mainTokenAddress,
        actualRaisedTokenAddress: raisedTokenAddress,
        settlementPreference: 'native',
        direction: 'buy',
        executionRoute: 'raised-direct',
        sessionKey: buildInternalPoolSessionKey({ chainId: 56, kind: 'fourmeme', mainTokenAddress }),
        capabilityRevision: revision,
      },
    })).toThrow('INTERNAL_EXECUTION_IDENTITY_CHANGED');
  });

  it('keeps a native raised pool on native-direct without treating it as a bridge', () => {
    expect(resolveInternalExecutionRoute({
      chainId: 56,
      kind: 'flap',
      actualRaisedTokenAddress: ZERO_ADDRESS,
      settlementPreference: 'native',
    })).toBe('native-direct');
  });
});
