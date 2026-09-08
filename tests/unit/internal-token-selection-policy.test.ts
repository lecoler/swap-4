import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import {
  resolveInternalTokenSelection,
  resolveInternalTokenSelectionAction,
} from '../../src/ecosystems/evm/features/swap/page/internal-token-selection-policy';
import type { InternalModeInitState } from '../../src/ecosystems/evm/features/swap/page/swap-page-types';

const bnb: Token = {
  chainId: 56,
  address: ZERO_ADDRESS,
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const mainToken: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'MAIN',
  name: 'Internal Token',
  decimals: 18,
};

const raisedToken: Token = {
  chainId: 56,
  address: '0x02fca66c1d1afb4e2a7884261eb00f63598a7436',
  symbol: 'RAISED',
  name: 'Raised Token',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const uncommonToken: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'OTHER',
  name: 'Other Token',
  decimals: 18,
};

const wbnb: Token = {
  chainId: 56,
  address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
  symbol: 'WBNB',
  name: 'Wrapped BNB',
  decimals: 18,
};

function initState(overrides: Partial<InternalModeInitState> = {}): InternalModeInitState {
  return {
    key: 'init',
    match: {
      kind: 'fourmeme',
      mainTokenAddress: mainToken.address,
      raisedTokenAddress: raisedToken.address,
      isSell: false,
    },
    raisedToken,
    actualRaisedTokenAddress: raisedToken.address,
    settlementPreference: 'raised',
    settlementToken: raisedToken,
    direction: 'buy',
    executionRoute: 'raised-direct',
    nativeCapabilities: {
      buy: true,
      sell: true,
      revision: 'revision',
    },
    sessionKey: '56:fourmeme:0x1111111111111111111111111111111111111111',
    capabilityRevision: 'revision',
    nativeToken: bnb,
    ...overrides,
  };
}

function resolve(selectedToken: Token, state = initState()) {
  return resolveInternalTokenSelection({
    chainId: 56,
    activeSwapMode: 'fourmeme',
    initState: state,
    side: 'pay',
    selectedToken,
    tokenIn: state.settlementToken,
    tokenOut: mainToken,
  });
}

describe('internal token selection policy', () => {
  it('keeps the actual raised token and records the raised preference', () => {
    expect(resolve(raisedToken)).toEqual({
      handled: true,
      token: raisedToken,
      preference: 'raised',
    });
  });

  it('keeps BNB and records the native preference when the route is available', () => {
    expect(resolve(bnb)).toEqual({
      handled: true,
      token: bnb,
      preference: 'native',
    });
  });

  it('normalizes another common token to BNB', () => {
    expect(resolve(usdt)).toEqual({
      handled: true,
      token: bnb,
      preference: 'native',
    });
  });

  it('聚合买入启用后保留 common token 选择', () => {
    const state = initState({
      aggregatorExactInputEnabled: true,
      aggregatorIntent: {
        provider: 'bsc-internal-aggregator-v1',
        chainId: 56,
        kind: 'fourmeme',
        direction: 'buy',
        quoteSide: 'exactIn',
        selectedInputTokenAddress: raisedToken.address,
        selectedOutputTokenAddress: mainToken.address,
        nativeIn: false,
        nativeOut: false,
        quoteParamTokenInAddress: raisedToken.address,
        quoteParamTokenOutAddress: mainToken.address,
        routeInputTokenAddress: raisedToken.address,
        routeOutputTokenAddress: mainToken.address,
        mainTokenAddress: mainToken.address,
        actualRaisedTokenAddress: raisedToken.address,
        settlementRouteTokenAddress: raisedToken.address,
        venueKey: `0x${'11'.repeat(32)}`,
        adapterAddress: '0x3333333333333333333333333333333333333333',
        adapterData: '0x',
        adapterDataHash: `0x${'22'.repeat(32)}`,
        quoteEngineAddress: '0x4444444444444444444444444444444444444444',
        swapExecutorAddress: '0x5555555555555555555555555555555555555555',
        approvalSpenderAddress: '0x5555555555555555555555555555555555555555',
        capabilityRevision: 'revision',
        configVersion: 'v1',
      },
    });

    expect(resolve(usdt, state)).toEqual({
      handled: true,
      token: usdt,
      preference: 'raised',
      requiresExactInput: true,
    });
    expect(resolve(bnb, state)).toEqual({
      handled: true,
      token: bnb,
      preference: 'native',
      requiresExactInput: true,
    });
  });

  it('聚合卖出保留 common token，并从 Exact Output 切回 Exact Input', () => {
    const state = initState({
      match: {
        kind: 'fourmeme',
        mainTokenAddress: mainToken.address,
        raisedTokenAddress: raisedToken.address,
        isSell: true,
      },
      direction: 'sell',
      aggregatorExactInputEnabled: true,
    });
    const action = resolveInternalTokenSelectionAction({
      chainId: 56,
      activeSwapMode: 'fourmeme',
      initState: state,
      side: 'receive',
      selectedToken: usdt,
      tokenIn: mainToken,
      tokenOut: raisedToken,
      availableTokens: [bnb, usdt, raisedToken, mainToken],
      editedSide: 'receive',
      payAmount: '1',
      receiveAmount: '2',
    });

    expect(action.effectiveToken).toBe(usdt);
    expect(action.nextPair).toMatchObject({ first: mainToken, second: usdt });
    expect(action.forceExactInput).toBe(true);
    expect(action.clearAmounts).toBe(true);
    expect(action.nextReceiveAmount).toBeUndefined();
  });

  it('hands an uncommon token back to the existing pair policy and clears the session preference', () => {
    expect(resolve(uncommonToken)).toEqual({
      handled: false,
      clearPreference: true,
    });
  });

  it('falls back to the actual raised token when native settlement is unavailable', () => {
    const state = initState({
      nativeCapabilities: {
        buy: false,
        sell: true,
        revision: 'revision',
      },
    });

    expect(resolve(usdt, state)).toEqual({
      handled: true,
      token: raisedToken,
      preference: 'raised',
    });
  });

  it('normalizes a wrapped-native raised asset to the single visible BNB representation', () => {
    const state = initState({
      match: {
        kind: 'flap',
        mainTokenAddress: mainToken.address,
        raisedTokenAddress: wbnb.address,
        isSell: false,
      },
      raisedToken: wbnb,
      actualRaisedTokenAddress: wbnb.address,
      settlementToken: bnb,
      executionRoute: 'native-direct',
    });

    expect(resolveInternalTokenSelection({
      chainId: 56,
      activeSwapMode: 'flap',
      initState: state,
      side: 'pay',
      selectedToken: wbnb,
      tokenIn: bnb,
      tokenOut: mainToken,
    })).toEqual({ handled: true, token: bnb, preference: 'raised' });
  });

  it('does not intercept a replacement of the internal main-token side', () => {
    expect(resolveInternalTokenSelection({
      chainId: 56,
      activeSwapMode: 'fourmeme',
      initState: initState(),
      side: 'receive',
      selectedToken: uncommonToken,
      tokenIn: raisedToken,
      tokenOut: mainToken,
    })).toEqual({
      handled: false,
      clearPreference: true,
    });
  });

  it('maps a common-token selection to BNB while preserving the edited-side amount', () => {
    const action = resolveInternalTokenSelectionAction({
      chainId: 56,
      activeSwapMode: 'fourmeme',
      initState: initState(),
      side: 'pay',
      selectedToken: usdt,
      tokenIn: raisedToken,
      tokenOut: mainToken,
      availableTokens: [bnb, usdt, raisedToken, mainToken, uncommonToken],
      editedSide: 'pay',
      payAmount: '1',
      receiveAmount: '2',
    });

    expect(action.effectiveToken).toBe(bnb);
    expect(action.nextPair).toMatchObject({ first: bnb, second: mainToken });
    expect(action.preference).toBe('native');
    expect(action.clearAmounts).toBe(false);
    expect(action.nextPayAmount).toBe('1');
    expect(action.pairChanged).toBe(true);
  });

  it('marks normalization to the already selected BNB as a no-op', () => {
    const state = initState({ settlementPreference: 'native', settlementToken: bnb });
    const action = resolveInternalTokenSelectionAction({
      chainId: 56,
      activeSwapMode: 'fourmeme',
      initState: state,
      side: 'pay',
      selectedToken: usdt,
      tokenIn: bnb,
      tokenOut: mainToken,
      availableTokens: [bnb, usdt, raisedToken, mainToken],
      editedSide: 'pay',
      payAmount: '1',
      receiveAmount: '2',
    });

    expect(action.effectiveToken).toBe(bnb);
    expect(action.preference).toBe('native');
    expect(action.pairChanged).toBe(false);
  });

  it('treats the active internal raised token as an allowed pair anchor', () => {
    const action = resolveInternalTokenSelectionAction({
      chainId: 56,
      activeSwapMode: 'fourmeme',
      initState: initState(),
      side: 'receive',
      selectedToken: uncommonToken,
      tokenIn: raisedToken,
      tokenOut: mainToken,
      availableTokens: [bnb, raisedToken, mainToken, uncommonToken],
      editedSide: 'pay',
      payAmount: '1',
      receiveAmount: '2',
    });

    expect(action.nextPair).toMatchObject({ first: raisedToken, second: uncommonToken });
    expect(action.nextPair.autoReplacedOpposite).toBe(false);
    expect(action.clearPreference).toBe(true);
  });

  it('supports OpenFour selection but only exposes BNB for WBNB quote pools', () => {
    const openFourState = initState({
      match: {
        kind: 'openfour',
        mainTokenAddress: mainToken.address,
        raisedTokenAddress: raisedToken.address,
        isSell: false,
      },
      nativeCapabilities: { buy: false, sell: false, revision: 'revision' },
      sessionKey: '56:openfour:0x1111111111111111111111111111111111111111',
    });
    expect(resolveInternalTokenSelection({
      chainId: 56,
      activeSwapMode: 'openfour',
      initState: openFourState,
      side: 'pay',
      selectedToken: bnb,
      tokenIn: raisedToken,
      tokenOut: mainToken,
    })).toEqual({ handled: true, token: raisedToken, preference: 'raised' });

    const nativeOpenFourState = initState({
      match: {
        kind: 'openfour',
        mainTokenAddress: mainToken.address,
        raisedTokenAddress: wbnb.address,
        isSell: false,
      },
      raisedToken: wbnb,
      actualRaisedTokenAddress: wbnb.address,
      settlementToken: bnb,
      executionRoute: 'native-direct',
      nativeCapabilities: { buy: true, sell: true, revision: 'revision' },
      sessionKey: '56:openfour:0x1111111111111111111111111111111111111111',
    });
    expect(resolveInternalTokenSelection({
      chainId: 56,
      activeSwapMode: 'openfour',
      initState: nativeOpenFourState,
      side: 'pay',
      selectedToken: usdt,
      tokenIn: bnb,
      tokenOut: mainToken,
    })).toEqual({ handled: true, token: bnb, preference: 'raised' });
  });

  it('preserves an uncommon selection and the internal token while the BSC restriction is disabled', () => {
    const action = resolveInternalTokenSelectionAction({
      chainId: 56,
      activeSwapMode: 'fourmeme',
      initState: initState(),
      side: 'pay',
      selectedToken: uncommonToken,
      tokenIn: raisedToken,
      tokenOut: mainToken,
      availableTokens: [bnb, usdt, raisedToken, mainToken, uncommonToken],
      editedSide: 'pay',
      payAmount: '1',
      receiveAmount: '2',
    });

    expect(action.nextPair.first).toBe(uncommonToken);
    expect(action.nextPair.second).toBe(mainToken);
    expect(action.clearPreference).toBe(true);
    expect(action.clearAmounts).toBe(false);
  });
});
