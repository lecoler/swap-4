import { decodeFunctionData, encodeFunctionResult, type Abi, type Hex } from 'viem';
import { describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getLiquidityDexConfig } from '../../src/ecosystems/evm/features/liquidity/config/dex-config';
import { V2LiquidityAdapter } from '../../src/ecosystems/evm/features/liquidity/adapters/v2/v2-adapter-base';
import { v2PairAbi, v2RouterAbi } from '../../src/ecosystems/evm/features/liquidity/adapters/v2/v2-abis';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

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

const account = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const pair = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};
const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };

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
  const config = getLiquidityDexConfig(56, 'pancake-v2');
  if (!config) throw new Error('missing config');
  return new V2LiquidityAdapter({
    config,
    client: {
      call: createAggregateCallMock(readContract, v2PairAbi as unknown as Abi),
      readContract: readContract as never,
    },
    now: () => 1_700_000_000_000,
  });
}

function createReadContractMock(overrides: Record<string, unknown> = {}) {
  return vi.fn(async ({ functionName }: { functionName: string }) => {
    if (functionName in overrides) return overrides[functionName];
    if (functionName === 'getPair') return pair;
    if (functionName === 'token0') return '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
    if (functionName === 'token1') return usdt.address;
    if (functionName === 'getReserves') return [1000n, 2000n, 0];
    if (functionName === 'totalSupply') return 100n;
    if (functionName === 'balanceOf') return 10n;
    throw new Error(`unexpected read ${functionName}`);
  });
}

describe('V2LiquidityAdapter', () => {
  it('returns missing when factory has no pair', async () => {
    const readContract = createReadContractMock({ getPair: ZERO_ADDRESS });
    const adapter = createAdapter(readContract);

    await expect(adapter.getPool({ chainId: 56, dexType: 'pancake-v2', tokenA: bnb, tokenB: usdt })).resolves.toEqual({
      status: 'missing',
    });
  });

  it('reads LP balance and calculates withdrawable share', async () => {
    const adapter = createAdapter(createReadContractMock());

    const position = await adapter.getUserPosition({
      chainId: 56,
      dexType: 'pancake-v2',
      tokenA: bnb,
      tokenB: usdt,
      account,
    });

    expect(position).toMatchObject({
      hasPosition: true,
      pairAddress: pair,
      lpBalance: '10',
      totalSupply: '100',
      shareBps: 1000,
      withdrawable0: '100',
      withdrawable1: '200',
    });
  });

  it('builds official router addLiquidityETH tx when native token is selected', async () => {
    const adapter = createAdapter(createReadContractMock());

    const tx = await adapter.buildAddLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v2',
      tokenA: bnb,
      tokenB: usdt,
      account,
      amountA: '1',
      amountB: '300',
      slippageBps: 100,
    });
    const decoded = decodeFunctionData({ abi: v2RouterAbi, data: tx.data });

    expect(tx.to).toBe(getLiquidityDexConfig(56, 'pancake-v2')?.router);
    expect(tx.value).toBe(1000000000000000000n);
    expect(decoded.functionName).toBe('addLiquidityETH');
    expect(String(decoded.args?.[0]).toLowerCase()).toBe(usdt.address);
    expect(decoded.args?.[1]).toBe(300000000000000000000n);
    expect(decoded.args?.[2]).toBe(297000000000000000000n);
    expect(decoded.args?.[3]).toBe(990000000000000000n);
  });

  it('builds the configured fee-on-transfer-safe native removal with selected share', async () => {
    const adapter = createAdapter(createReadContractMock());

    const tx = await adapter.buildRemoveLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v2',
      tokenA: bnb,
      tokenB: usdt,
      account,
      percentBps: 5000,
      slippageBps: 100,
    });
    const decoded = decodeFunctionData({ abi: v2RouterAbi, data: tx.data });

    expect(decoded.functionName).toBe('removeLiquidityETHSupportingFeeOnTransferTokens');
    expect(tx.data.slice(0, 10)).toBe('0xaf2979eb');
    expect(String(decoded.args?.[0]).toLowerCase()).toBe(usdt.address);
    expect(decoded.args?.[1]).toBe(5n);
    expect(decoded.args?.[2]).toBe(99n);
    expect(decoded.args?.[3]).toBe(49n);
  });

  it('uses the caller fresh LP snapshot for both exact approval and remove calldata', async () => {
    const adapter = createAdapter(createReadContractMock({ balanceOf: 10n }));

    const tx = await adapter.buildRemoveLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v2',
      tokenA: bnb,
      tokenB: usdt,
      account,
      percentBps: 5000,
      slippageBps: 100,
      liquidityRaw: '18',
    });
    const decoded = decodeFunctionData({ abi: v2RouterAbi, data: tx.data });

    expect(decoded.args?.[1]).toBe(9n);
  });

  it('builds the safe native removal for every verified EVM V2 profile', async () => {
    const verifiedV2Profiles = [
      [56, 'pancake-v2'],
      [56, 'fstswap-v2'],
      [56, 'uniswap-v2'],
      [8453, 'uniswap-v2'],
      [1, 'uniswap-v2'],
      [42161, 'uniswap-v2'],
      [860621, 'pgpswap-v2'],
      [196, 'uniswap-v2'],
      [196, 'potatoswap-v2'],
      [196, 'dyorswap-v2'],
      [196, 'xls-v2'],
      [196, 'okie-v2'],
      [4663, 'uniswap-v2'],
    ] as const;

    for (const [chainId, dexType] of verifiedV2Profiles) {
      const config = getLiquidityDexConfig(chainId, dexType);
      if (!config?.wrappedNative) throw new Error(`missing V2 config ${chainId}:${dexType}`);
      const token: Token = {
        chainId,
        address: '0x1111111111111111111111111111111111111111',
        symbol: 'TOKEN',
        decimals: 18,
      };
      const native: Token = { chainId, address: ZERO_ADDRESS, symbol: 'NATIVE', decimals: 18 };
      const readContract = createReadContractMock({
        token0: config.wrappedNative,
        token1: token.address,
      });
      const adapter = new V2LiquidityAdapter({
        config,
        client: {
          call: createAggregateCallMock(readContract, v2PairAbi as unknown as Abi),
          readContract: readContract as never,
        },
        now: () => 1_700_000_000_000,
      });

      const tx = await adapter.buildRemoveLiquidityTx({
        chainId,
        dexType,
        tokenA: native,
        tokenB: token,
        account,
        percentBps: 5000,
        slippageBps: 100,
      });

      expect(tx.data.slice(0, 10), `${chainId}:${dexType}`).toBe('0xaf2979eb');
      expect(decodeFunctionData({ abi: v2RouterAbi, data: tx.data }).functionName).toBe(
        'removeLiquidityETHSupportingFeeOnTransferTokens',
      );
    }
  });

  it('keeps the standard native removal for a Router without the verified capability', async () => {
    const config = getLiquidityDexConfig(56, 'uniswap-v2');
    if (!config) throw new Error('missing BNB Chain Uniswap V2 config');
    const readContract = createReadContractMock();
    const adapter = new V2LiquidityAdapter({
      config: { ...config, supportsFeeOnTransferNativeRemoval: false },
      client: {
        call: createAggregateCallMock(readContract, v2PairAbi as unknown as Abi),
        readContract: readContract as never,
      },
      now: () => 1_700_000_000_000,
    });

    const tx = await adapter.buildRemoveLiquidityTx({
      chainId: 56,
      dexType: 'uniswap-v2',
      tokenA: bnb,
      tokenB: usdt,
      account,
      percentBps: 5000,
      slippageBps: 100,
    });

    expect(decodeFunctionData({ abi: v2RouterAbi, data: tx.data }).functionName).toBe(
      'removeLiquidityETH',
    );
  });

  it('keeps ERC-20/ERC-20 removal on removeLiquidity when the safe native capability is enabled', async () => {
    const tokenB: Token = {
      chainId: 56,
      address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
      symbol: 'USDC',
      decimals: 18,
    };
    const adapter = createAdapter(createReadContractMock({
      token0: usdt.address,
      token1: tokenB.address,
    }));

    const tx = await adapter.buildRemoveLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v2',
      tokenA: usdt,
      tokenB,
      account,
      percentBps: 5000,
      slippageBps: 100,
    });

    expect(decodeFunctionData({ abi: v2RouterAbi, data: tx.data }).functionName).toBe(
      'removeLiquidity',
    );
  });

  it('uses the Base Router02 and WETH normalization for native liquidity', async () => {
    const config = getLiquidityDexConfig(8453, 'uniswap-v2');
    if (!config) throw new Error('missing Base Uniswap V2 config');
    const adapter = new V2LiquidityAdapter({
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
      dexType: 'uniswap-v2',
      tokenA: eth,
      tokenB: usdc,
      account,
      amountA: '0.001',
      amountB: '2',
      slippageBps: 100,
    });
    const decoded = decodeFunctionData({ abi: v2RouterAbi, data: tx.data });

    expect(tx.to).toBe('0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24');
    expect(tx.value).toBe(1_000_000_000_000_000n);
    expect(decoded.functionName).toBe('addLiquidityETH');
    expect(decoded.args?.[0]).toBe(usdc.address);
  });
});
