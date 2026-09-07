import { decodeFunctionData, encodeFunctionResult, type Abi, type Hex } from 'viem';
import { describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getLiquidityDexConfig } from '../../src/ecosystems/evm/features/liquidity/config/dex-config';
import { V3LiquidityAdapter } from '../../src/ecosystems/evm/features/liquidity/adapters/v3/v3-adapter-base';
import { v3PoolAbi, v3PositionManagerAbi } from '../../src/ecosystems/evm/features/liquidity/adapters/v3/v3-abis';
import { Q96 } from '../../src/ecosystems/evm/features/liquidity/math/ticks';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const pool = '0xcccccccccccccccccccccccccccccccccccccccc';
const account = '0x1111111111111111111111111111111111111111';
const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};
const aggregate3Abi = [
  {
    type: 'function',
    name: 'aggregate3',
    stateMutability: 'payable',
    inputs: [
      {
        name: 'calls',
        type: 'tuple[]',
        components: [
          { name: 'target', type: 'address' },
          { name: 'allowFailure', type: 'bool' },
          { name: 'callData', type: 'bytes' },
        ],
      },
    ],
    outputs: [
      {
        name: 'returnData',
        type: 'tuple[]',
        components: [
          { name: 'success', type: 'bool' },
          { name: 'returnData', type: 'bytes' },
        ],
      },
    ],
  },
] as const;

const v3ReadAbi = [...v3PoolAbi, ...v3PositionManagerAbi] as const;

function createAggregateCallMock(readContract: ReturnType<typeof vi.fn>, abi: Abi) {
  const read = readContract as unknown as (args: {
    address: `0x${string}`;
    abi: Abi;
    functionName: string;
    args?: readonly unknown[];
  }) => Promise<unknown>;
  return vi.fn(async ({ data }: { data: Hex }) => {
    const decoded = decodeFunctionData({ abi: aggregate3Abi, data });
    const calls = decoded.args[0] as readonly { target: `0x${string}`; allowFailure: boolean; callData: Hex }[];
    const results = await Promise.all(
      calls.map(async (call) => {
        try {
          const callData = decodeFunctionData({ abi, data: call.callData });
          const result = await read({
            address: call.target,
            abi,
            functionName: callData.functionName,
            args: callData.args,
          });
          return {
            success: true,
            returnData: encodeFunctionResult({
              abi,
              functionName: callData.functionName,
              result,
            } as never),
          };
        } catch (error) {
          if (!call.allowFailure) throw error;
          return { success: false, returnData: '0x' as Hex };
        }
      }),
    );
    return {
      data: encodeFunctionResult({
        abi: aggregate3Abi,
        functionName: 'aggregate3',
        result: results,
      }),
    };
  });
}

function createAdapter(readContract: ReturnType<typeof vi.fn>) {
  const config = getLiquidityDexConfig(56, 'pancake-v3');
  if (!config) throw new Error('missing config');
  return new V3LiquidityAdapter({
    config,
    client: {
      call: createAggregateCallMock(readContract, v3ReadAbi as unknown as Abi),
      readContract: readContract as never,
    },
  });
}

function decodeMulticall(data: `0x${string}`): `0x${string}`[] {
  const decoded = decodeFunctionData({ abi: v3PositionManagerAbi, data });
  expect(decoded.functionName).toBe('multicall');
  return decoded.args[0] as `0x${string}`[];
}

describe('V3LiquidityAdapter', () => {
  it('queries pool by official factory, selected fee tier, and wrapped native token', async () => {
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'getPool') return pool;
      if (functionName === 'token0') return '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
      if (functionName === 'token1') return usdt.address;
      if (functionName === 'liquidity') return 123n;
      if (functionName === 'slot0') return [Q96, 0, 0, 0, 0, 0, true];
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    const result = await adapter.getPool({
      chainId: 56,
      dexType: 'pancake-v3',
      tokenA: bnb,
      tokenB: usdt,
      fee: 2500,
    });

    expect(readContract).toHaveBeenCalledWith(
      expect.objectContaining({
        functionName: 'getPool',
        args: ['0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', usdt.address, 2500],
      }),
    );
    expect(result).toMatchObject({
      status: 'exists',
      poolAddress: pool,
      totalSupply: '123',
      sqrtPriceX96: Q96.toString(),
      currentTick: 0,
    });
  });

  it('returns missing when factory has no pool', async () => {
    const adapter = createAdapter(vi.fn(async () => ZERO_ADDRESS));

    await expect(
      adapter.getPool({ chainId: 56, dexType: 'pancake-v3', tokenA: bnb, tokenB: usdt, fee: 2500 }),
    ).resolves.toEqual({ status: 'missing' });
  });

  it('builds full-range V3 mint calldata against the official position manager', async () => {
    const adapter = createAdapter(vi.fn());

    const tx = await adapter.buildAddLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v3',
      tokenA: bnb,
      tokenB: usdt,
      fee: 2500,
      account,
      amountA: '1',
      amountB: '300',
      slippageBps: 50,
    });
    const calls = decodeMulticall(tx.data);
    const decoded = decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[0] });
    const params = decoded.args[0] as Record<string, unknown>;

    expect(tx.to).toBe('0x46A15B0b27311cedF172AB29E4f4766fbE7F4364');
    expect(tx.value).toBe(1000000000000000000n);
    expect(decoded.functionName).toBe('mint');
    expect(params.fee).toBe(2500);
    expect(params.tickLower).toBe(-887250);
    expect(params.tickUpper).toBe(887250);
    expect(params.amount0Min).toBe(298500000000000000000n);
    expect(params.amount1Min).toBe(995000000000000000n);
    expect(decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[1] }).functionName).toBe('refundETH');
  });

  it('builds V3 mint calldata with a custom tick range', async () => {
    const adapter = createAdapter(vi.fn());

    const tx = await adapter.buildAddLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v3',
      tokenA: bnb,
      tokenB: usdt,
      fee: 2500,
      tickLower: -600,
      tickUpper: 600,
      account,
      amountA: '1',
      amountB: '300',
      slippageBps: 50,
    });
    const calls = decodeMulticall(tx.data);
    const decoded = decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[0] });
    const params = decoded.args[0] as Record<string, unknown>;

    expect(decoded.functionName).toBe('mint');
    expect(params.tickLower).toBe(-600);
    expect(params.tickUpper).toBe(600);
  });

  it('builds increaseLiquidity calldata for an owned matching V3 position', async () => {
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'ownerOf') return account;
      if (functionName === 'positions') {
        return [0n, ZERO_ADDRESS, usdt.address, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', 2500, -600, 600, 1000n, 0n, 0n, 0n, 0n];
      }
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    const tx = await adapter.buildIncreaseLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v3',
      tokenA: bnb,
      tokenB: usdt,
      fee: 2500,
      account,
      positionId: '123',
      amountA: '1',
      amountB: '300',
      slippageBps: 50,
    });
    const calls = decodeMulticall(tx.data);
    const decoded = decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[0] });
    const params = decoded.args[0] as Record<string, unknown>;

    expect(decoded.functionName).toBe('increaseLiquidity');
    expect(params.tokenId).toBe(123n);
    expect(params.amount0Desired).toBe(300000000000000000000n);
    expect(params.amount1Desired).toBe(1000000000000000000n);
    expect(params.amount0Min).toBe(298500000000000000000n);
    expect(params.amount1Min).toBe(995000000000000000n);
    expect(tx.value).toBe(1000000000000000000n);
    expect(decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[1] }).functionName).toBe('refundETH');
  });

  it('rejects increaseLiquidity when the selected V3 position is not owned or does not match the pair', async () => {
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'ownerOf') return '0x2222222222222222222222222222222222222222';
      if (functionName === 'positions') {
        return [0n, ZERO_ADDRESS, usdt.address, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', 2500, -600, 600, 1000n, 0n, 0n, 0n, 0n];
      }
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    await expect(
      adapter.buildIncreaseLiquidityTx({
        chainId: 56,
        dexType: 'pancake-v3',
        tokenA: bnb,
        tokenB: usdt,
        fee: 2500,
        account,
        positionId: '123',
        amountA: '1',
        amountB: '300',
        slippageBps: 50,
      }),
    ).rejects.toThrow('position');
  });

  it('builds V3 initialize and mint multicall when initial sqrt price is provided', async () => {
    const adapter = createAdapter(vi.fn());

    const tx = await adapter.buildAddLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v3',
      tokenA: bnb,
      tokenB: usdt,
      fee: 2500,
      account,
      amountA: '1',
      amountB: '300',
      slippageBps: 50,
      initialSqrtPriceX96: '79228162514264337593543950336',
    });
    const decoded = decodeFunctionData({ abi: v3PositionManagerAbi, data: tx.data });
    const calls = decoded.args[0] as `0x${string}`[];
    const initDecoded = decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[0] });
    const mintDecoded = decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[1] });

    expect(decoded.functionName).toBe('multicall');
    expect(initDecoded.functionName).toBe('createAndInitializePoolIfNecessary');
    expect((initDecoded.args[0] as string).toLowerCase()).toBe(usdt.address);
    expect((initDecoded.args[1] as string).toLowerCase()).toBe('0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c');
    expect(initDecoded.args[2]).toBe(2500);
    expect(initDecoded.args[3]).toBe(79228162514264337593543950336n);
    expect(mintDecoded.functionName).toBe('mint');
    expect(decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[2] }).functionName).toBe('refundETH');
  });

  it('rejects V3 custom ticks that are not aligned with tick spacing', async () => {
    const adapter = createAdapter(vi.fn());

    await expect(
      adapter.buildAddLiquidityTx({
        chainId: 56,
        dexType: 'pancake-v3',
        tokenA: bnb,
        tokenB: usdt,
        fee: 2500,
        tickLower: -601,
        tickUpper: 600,
        account,
        amountA: '1',
        amountB: '300',
        slippageBps: 50,
      }),
    ).rejects.toThrow('tick range must align');
  });

  it('builds decrease and collect calldata by position id', async () => {
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'ownerOf') return account;
      if (functionName === 'positions') {
        return [0n, ZERO_ADDRESS, usdt.address, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', 2500, -887250, 887250, 1000n, 0n, 0n, 1n, 2n];
      }
      if (functionName === 'getPool') return pool;
      if (functionName === 'token0') return usdt.address;
      if (functionName === 'token1') return '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
      if (functionName === 'liquidity') return 1000n;
      if (functionName === 'slot0') return [Q96, 0, 0, 0, 0, 0, true];
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    const decrease = await adapter.buildRemoveLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v3',
      tokenA: bnb,
      tokenB: usdt,
      fee: 2500,
      account,
      positionId: '123',
      percentBps: 2500,
      slippageBps: 50,
    });
    const collect = await adapter.buildCollectFeesTx({
      chainId: 56,
      dexType: 'pancake-v3',
      tokenA: bnb,
      tokenB: usdt,
      fee: 2500,
      account,
      positionId: '123',
    });
    const decreaseCalls = decodeMulticall(decrease.data);
    const decreaseDecoded = decodeFunctionData({ abi: v3PositionManagerAbi, data: decreaseCalls[0] });
    const decreaseParams = decreaseDecoded.args[0] as Record<string, unknown>;
    const collectCalls = decodeMulticall(collect.data);
    const collectDecoded = decodeFunctionData({ abi: v3PositionManagerAbi, data: collectCalls[0] });
    const collectParams = collectDecoded.args[0] as Record<string, unknown>;

    expect(decreaseDecoded.functionName).toBe('decreaseLiquidity');
    expect(decreaseParams.tokenId).toBe(123n);
    expect(decreaseParams.liquidity).toBe(250n);
    expect(decreaseParams.amount0Min).toBeGreaterThan(0n);
    expect(decreaseParams.amount1Min).toBeGreaterThan(0n);
    expect(decodeFunctionData({ abi: v3PositionManagerAbi, data: decreaseCalls[1] }).functionName).toBe('collect');
    expect(decodeFunctionData({ abi: v3PositionManagerAbi, data: decreaseCalls[2] }).functionName).toBe('unwrapWETH9');
    expect(decodeFunctionData({ abi: v3PositionManagerAbi, data: decreaseCalls[3] }).functionName).toBe('sweepToken');
    expect(collectDecoded.functionName).toBe('collect');
    expect(collectParams.tokenId).toBe(123n);
    expect(collectParams.recipient).toBe(ZERO_ADDRESS);
    expect(decodeFunctionData({ abi: v3PositionManagerAbi, data: collectCalls[1] }).functionName).toBe('unwrapWETH9');
    expect(decodeFunctionData({ abi: v3PositionManagerAbi, data: collectCalls[2] }).functionName).toBe('sweepToken');
  });

  it('builds burn calldata only for an empty V3 position', async () => {
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'ownerOf') return account;
      if (functionName === 'positions') {
        return [0n, ZERO_ADDRESS, usdt.address, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', 2500, -887250, 887250, 0n, 0n, 0n, 0n, 0n];
      }
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    const burn = await adapter.buildBurnPositionTx({
      chainId: 56,
      dexType: 'pancake-v3',
      tokenA: bnb,
      tokenB: usdt,
      fee: 2500,
      account,
      positionId: '123',
    });
    const burnDecoded = decodeFunctionData({ abi: v3PositionManagerAbi, data: burn.data });

    expect(burnDecoded.functionName).toBe('burn');
    expect(burnDecoded.args[0]).toBe(123n);
  });

  it('rejects remove, collect, and burn when the selected NFT is no longer owned by the wallet', async () => {
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'ownerOf') return '0x2222222222222222222222222222222222222222';
      if (functionName === 'positions') {
        return [0n, ZERO_ADDRESS, usdt.address, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', 2500, -600, 600, 1000n, 0n, 0n, 0n, 0n];
      }
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);
    const baseInput = {
      chainId: 56,
      dexType: 'pancake-v3' as const,
      tokenA: bnb,
      tokenB: usdt,
      fee: 2500,
      account: account as `0x${string}`,
      positionId: '123',
    };

    await expect(adapter.buildRemoveLiquidityTx({
      ...baseInput,
      percentBps: 5000,
      slippageBps: 50,
    })).rejects.toThrow('not owned');
    await expect(adapter.buildCollectFeesTx(baseInput)).rejects.toThrow('not owned');
    await expect(adapter.buildBurnPositionTx(baseInput)).rejects.toThrow('not owned');
  });

  it('discovers current wallet V3 positions without manual position id input', async () => {
    const readContract = vi.fn(async ({ functionName, args }: { functionName: string; args?: unknown[] }) => {
      if (functionName === 'balanceOf') return 2n;
      if (functionName === 'tokenOfOwnerByIndex') return args?.[1] === 0n ? 123n : 456n;
      if (functionName === 'getPool') return pool;
      if (functionName === 'token0') return usdt.address;
      if (functionName === 'token1') return '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
      if (functionName === 'liquidity') return 1000000n;
      if (functionName === 'slot0') return [Q96, 0, 0, 0, 0, 0, true];
      if (functionName === 'positions' && args?.[0] === 123n) {
        return [0n, ZERO_ADDRESS, usdt.address, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', 2500, -887250, 887250, 1000n, 0n, 0n, 1n, 2n];
      }
      if (functionName === 'positions' && args?.[0] === 456n) {
        return [0n, ZERO_ADDRESS, usdt.address, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', 500, -887220, 887220, 2000n, 0n, 0n, 3n, 4n];
      }
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    const position = await adapter.getUserPosition({
      chainId: 56,
      dexType: 'pancake-v3',
      tokenA: bnb,
      tokenB: usdt,
      fee: 2500,
      account,
    });

    expect(position.hasPosition).toBe(true);
    expect(position.positionIds).toEqual(['123']);
    expect(position.selectedPosition).toMatchObject({
      positionId: '123',
      fee: 2500,
      tickLower: -887250,
      tickUpper: 887250,
      liquidityRaw: '1000',
    });
    expect(position.lpBalance).toBe('1000');
    expect(BigInt(position.withdrawable0 ?? '0')).toBeGreaterThan(0n);
    expect(BigInt(position.withdrawable1 ?? '0')).toBeGreaterThan(0n);
  });

  it('discovers all matching V3 positions for the same pair and fee tier', async () => {
    const readContract = vi.fn(async ({ functionName, args }: { functionName: string; args?: unknown[] }) => {
      if (functionName === 'balanceOf') return 3n;
      if (functionName === 'tokenOfOwnerByIndex') {
        if (args?.[1] === 0n) return 123n;
        if (args?.[1] === 1n) return 456n;
        return 789n;
      }
      if (functionName === 'getPool') return pool;
      if (functionName === 'token0') return usdt.address;
      if (functionName === 'token1') return '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
      if (functionName === 'liquidity') return 1000000n;
      if (functionName === 'slot0') return [Q96, 0, 0, 0, 0, 0, true];
      if (functionName === 'positions' && args?.[0] === 123n) {
        return [0n, ZERO_ADDRESS, usdt.address, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', 2500, -887250, 887250, 10n, 0n, 0n, 1n, 2n];
      }
      if (functionName === 'positions' && args?.[0] === 456n) {
        return [0n, ZERO_ADDRESS, usdt.address, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', 2500, -887220, 887220, 15n, 0n, 0n, 3n, 4n];
      }
      if (functionName === 'positions' && args?.[0] === 789n) {
        return [0n, ZERO_ADDRESS, usdt.address, '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', 10000, -887200, 887200, 99n, 0n, 0n, 5n, 6n];
      }
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    const position = await adapter.getUserPosition({
      chainId: 56,
      dexType: 'pancake-v3',
      tokenA: bnb,
      tokenB: usdt,
      fee: 2500,
      account,
    });

    expect(position.positionIds).toEqual(['123', '456']);
    expect(position.selectedPosition).toBeUndefined();
    expect(position.lpBalance).toBe('25');
  });

  it('uses the Base position manager and default 0.3% fee for native liquidity', async () => {
    const config = getLiquidityDexConfig(8453, 'uniswap-v3');
    if (!config) throw new Error('missing Base Uniswap V3 config');
    const adapter = new V3LiquidityAdapter({
      config,
      client: { call: vi.fn(), readContract: vi.fn() as never },
    });
    const eth: Token = { chainId: 8453, address: ZERO_ADDRESS, symbol: 'ETH', decimals: 18 };
    const usdc: Token = {
      chainId: 8453,
      address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      symbol: 'USDC',
      decimals: 6,
    };

    const tx = await adapter.buildAddLiquidityTx({
      chainId: 8453,
      dexType: 'uniswap-v3',
      tokenA: eth,
      tokenB: usdc,
      account,
      amountA: '0.001',
      amountB: '2',
      slippageBps: 100,
    });
    const calls = decodeMulticall(tx.data);
    const decoded = decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[0] });
    const params = decoded.args[0] as Record<string, unknown>;

    expect(tx.to).toBe('0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1');
    expect(tx.value).toBe(1_000_000_000_000_000n);
    expect(decoded.functionName).toBe('mint');
    expect(params.fee).toBe(3000);
    expect(params.tickLower).toBe(-887220);
    expect(params.tickUpper).toBe(887220);
    expect(decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[1] }).functionName).toBe('refundETH');
  });

  it('adds native refund protection for every configured EVM V3 profile', async () => {
    const profiles = [
      [56, 'pancake-v3'],
      [56, 'uniswap-v3'],
      [8453, 'uniswap-v3'],
      [1, 'uniswap-v3'],
      [42161, 'uniswap-v3'],
      [196, 'uniswap-v3'],
      [4663, 'uniswap-v3'],
    ] as const;

    for (const [chainId, dexType] of profiles) {
      const config = getLiquidityDexConfig(chainId, dexType);
      if (!config?.positionManager) throw new Error(`missing V3 config ${chainId}:${dexType}`);
      const adapter = new V3LiquidityAdapter({
        config,
        client: { call: vi.fn(), readContract: vi.fn() as never },
      });
      const native: Token = { chainId, address: ZERO_ADDRESS, symbol: 'NATIVE', decimals: 18 };
      const token: Token = {
        chainId,
        address: '0x1111111111111111111111111111111111111111',
        symbol: 'TOKEN',
        decimals: 18,
      };

      const tx = await adapter.buildAddLiquidityTx({
        chainId,
        dexType,
        tokenA: native,
        tokenB: token,
        account,
        amountA: '0.1',
        amountB: '1',
        slippageBps: 50,
      });
      const calls = decodeMulticall(tx.data);

      expect(decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[0] }).functionName, `${chainId}:${dexType}`).toBe('mint');
      expect(decodeFunctionData({ abi: v3PositionManagerAbi, data: calls[1] }).functionName, `${chainId}:${dexType}`).toBe('refundETH');
    }
  });
});
