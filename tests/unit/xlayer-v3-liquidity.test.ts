import { decodeFunctionData, getAddress } from 'viem';
import { beforeAll, describe, expect, it } from 'vitest';
import { installEvmChainProfilesForTest } from '../../src/ecosystems/evm/config/chain-feature-profiles';
import {
  X_LAYER_CHAIN_ID,
  X_LAYER_UNISWAP_V3_FACTORY_ADDRESS,
  X_LAYER_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
  X_LAYER_USDC_ADDRESS,
  X_LAYER_WOKB_ADDRESS,
} from '../../src/ecosystems/evm/config/profiles/xlayer/addresses';
import { X_LAYER_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/xlayer/liquidity';
import { X_LAYER_EVM_CHAIN_REGISTRATION } from '../../src/ecosystems/evm/config/registrations/xlayer';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { loadLiquidityAdapter } from '../../src/ecosystems/evm/features/liquidity/adapters/liquidity-adapter-registry';
import { v3PositionManagerAbi } from '../../src/ecosystems/evm/features/liquidity/adapters/v3/v3-abis';

const account = '0x1111111111111111111111111111111111111111';
const okb: Token = {
  chainId: X_LAYER_CHAIN_ID,
  address: ZERO_ADDRESS,
  symbol: 'OKB',
  decimals: 18,
};
const usdc: Token = {
  chainId: X_LAYER_CHAIN_ID,
  address: X_LAYER_USDC_ADDRESS,
  symbol: 'USDC',
  decimals: 6,
};

describe('X Layer Uniswap V3 liquidity production profile', () => {
  beforeAll(() => {
    installEvmChainProfilesForTest(X_LAYER_EVM_CHAIN_REGISTRATION, {
      liquidity: X_LAYER_LIQUIDITY_PROFILE,
    });
  });

  it('pins the official Factory, PositionManager and four enabled fee tiers', () => {
    const config = X_LAYER_LIQUIDITY_PROFILE.dexConfigs.find(
      (candidate) => candidate.dexType === 'uniswap-v3',
    );

    expect(config).toMatchObject({
      chainId: X_LAYER_CHAIN_ID,
      enabled: true,
      factory: X_LAYER_UNISWAP_V3_FACTORY_ADDRESS,
      positionManager: X_LAYER_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
      wrappedNative: X_LAYER_WOKB_ADDRESS,
      feeTiers: [
        { fee: 100, label: '0.01%', tickSpacing: 1 },
        { fee: 500, label: '0.05%', tickSpacing: 10 },
        { fee: 3000, label: '0.3%', tickSpacing: 60 },
        { fee: 10000, label: '1%', tickSpacing: 200 },
      ],
    });
    expect(getAddress(X_LAYER_UNISWAP_V3_POSITION_MANAGER_ADDRESS)).toBe(
      X_LAYER_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
    );
  });

  it('builds native OKB liquidity mints against the X Layer PositionManager', async () => {
    const adapter = await loadLiquidityAdapter('uniswap-v3', X_LAYER_CHAIN_ID);
    const transaction = await adapter.buildAddLiquidityTx({
      chainId: X_LAYER_CHAIN_ID,
      dexType: 'uniswap-v3',
      tokenA: okb,
      tokenB: usdc,
      account,
      amountA: '0.01',
      amountB: '1',
      fee: 100,
      slippageBps: 100,
    });
    const decoded = decodeFunctionData({
      abi: v3PositionManagerAbi,
      data: transaction.data,
    });
    const calls = decoded.args?.[0] as `0x${string}`[];
    const mint = decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[0] });
    const refund = decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[1] });

    expect(adapter.dexType).toBe('uniswap-v3');
    expect(transaction.to).toBe(X_LAYER_UNISWAP_V3_POSITION_MANAGER_ADDRESS);
    expect(transaction.value).toBe(10_000_000_000_000_000n);
    expect(decoded.functionName).toBe('multicall');
    expect(mint.functionName).toBe('mint');
    expect(mint.args?.[0]).toMatchObject({
      token0: X_LAYER_USDC_ADDRESS,
      token1: X_LAYER_WOKB_ADDRESS,
      fee: 100,
      amount0Desired: 1_000_000n,
      amount1Desired: 10_000_000_000_000_000n,
      recipient: account,
    });
    expect(refund.functionName).toBe('refundETH');
  });
});
