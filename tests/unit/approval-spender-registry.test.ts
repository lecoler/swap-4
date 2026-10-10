import { describe, expect, it } from 'vitest';
import { loadApprovalSpenderRegistry } from '../../src/ecosystems/evm/domains/wallet/approval-spender-registry';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { getAggregatorCoreDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/deployments';

describe('approval spender registry', () => {
  it('recognizes the active aggregator approval target only on its deployed chain', async () => {
    const executor = getAggregatorCoreDeployment(4663)!.contracts.SwapExecutor;
    const registry = await loadApprovalSpenderRegistry(4663);
    expect(registry.filter((item) => item.address.toLowerCase() === executor.toLowerCase())).toEqual([
      expect.objectContaining({ trustLevel: 'musk-official', roles: [{
        scope: 'swap', kind: 'swap-aggregator-executor', label: 'MuskSwap交易路由合约 V4',
      }] }),
    ]);
    for (const chainId of [1, 56, 8453, 42161, 196, 860621]) {
      expect((await loadApprovalSpenderRegistry(chainId)).some((item) => item.roles.some((role) => role.kind === 'swap-aggregator-executor'))).toBe(false);
    }
  });
  it('loads enabled swap and liquidity spenders without duplicate addresses', async () => {
    const registry = await loadApprovalSpenderRegistry(56);
    expect(new Set(registry.map((item) => item.address.toLowerCase())).size).toBe(registry.length);
    const routeFiSpenders = registry.filter((item) => (
      item.roles.some((role) => role.kind === 'routefi-swap-executor')
    ));
    expect(routeFiSpenders).toHaveLength(14);
    expect(routeFiSpenders).toEqual(expect.arrayContaining([
      expect.objectContaining({
        chainId: 56,
        address: '0x5676367988904FDc749ADC994686Bbb1DB2e2184',
        roles: expect.arrayContaining([{
          scope: 'swap',
          kind: 'routefi-swap-executor',
          label: 'MuskSwap交易路由',
        }]),
      }),
      expect.objectContaining({
        chainId: 56,
        address: '0xFfb3342C7f9d652ba94dC3828dAe522A36833Be7',
        roles: expect.arrayContaining([{
          scope: 'swap',
          kind: 'routefi-swap-executor',
          label: 'MuskSwap交易路由',
        }]),
      }),
      expect.objectContaining({
        chainId: 56,
        address: '0x7DFF5d775C1cAf95797F465fc09E1982F87a59e9',
        roles: expect.arrayContaining([{
          scope: 'swap',
          kind: 'routefi-swap-executor',
          label: 'MuskSwap交易路由',
        }]),
      }),
      expect.objectContaining({
        chainId: 56,
        address: '0x9120704eC1BB8c4A003a6C4ff2F5121A185a62cc',
        roles: expect.arrayContaining([{
          scope: 'swap',
          kind: 'routefi-swap-executor',
          label: 'MuskSwap交易路由',
        }]),
      }),
      expect.objectContaining({
        chainId: 56,
        address: '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6',
        roles: expect.arrayContaining([{
          scope: 'swap',
          kind: 'routefi-swap-executor',
          label: 'MuskSwap交易路由',
        }]),
      }),
      expect.objectContaining({ chainId: 56, address: '0x649924bC268F4fDbc75BAC26E6a5BA3e69c1afCC' }),
      expect.objectContaining({ chainId: 56, address: '0x713034FBfB494Fd0fFd1acf3AD79388431971417' }),
      expect.objectContaining({ chainId: 56, address: '0x131d9aBF313Ca1239F37649284a005c37BEd41C5' }),
      expect.objectContaining({ chainId: 56, address: '0xA6383c2da8AA2B7ab00e3B95ba01Efe0E68B9EE1' }),
      expect.objectContaining({ chainId: 56, address: '0x6bb474e4BCBCE51cC10B0be2F1D37B40AF43331b' }),
      expect.objectContaining({ chainId: 56, address: '0xF8B41A0Bdede24B4F40c91b57D092C9D45F18899' }),
      expect.objectContaining({ chainId: 56, address: '0x19F94f5636e308278fAf9CD4dB92D2030C2C16cf' }),
      expect.objectContaining({ chainId: 56, address: '0xf1Ab4B7AD1580e6A4E6ae25d20bBA2b294186755' }),
      expect.objectContaining({ chainId: 56, address: '0xbe28D06699150C25Ed2d40A4d4bA8db00824BDC4' }),
    ]));
    const unifiedSpender = routeFiSpenders.find((item) => (
      item.address.toLowerCase() === BSC_UNIFIED_V7_PROFILE.executor.toLowerCase()
    ));
    expect(unifiedSpender).toEqual(expect.objectContaining({
      chainId: 56,
      address: BSC_UNIFIED_V7_PROFILE.executor,
      trustLevel: 'musk-official',
      roles: expect.arrayContaining([{
        scope: 'swap',
        kind: 'routefi-swap-executor',
        label: 'MuskSwap交易路由',
      }]),
    }));
    expect(routeFiSpenders.some((item) => (
      item.address.toLowerCase() === '0xccb3bf1076c8cfe575d94d2afa923fd0ab862396'
    ))).toBe(false);
    expect(registry).toContainEqual(expect.objectContaining({
      chainId: 56,
      address: '0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4',
      roles: expect.arrayContaining([{
        scope: 'swap',
        kind: 'v2-swap-router',
        label: 'MuskSwap V2交易路由',
      }]),
    }));
    const internalSpenders = registry.filter((item) => (
      item.roles.some((role) => role.kind === 'internal-swap')
    ));
    expect(internalSpenders).toHaveLength(5);
    expect(internalSpenders).toEqual(expect.arrayContaining([
      ['0xEC4549caDcE5DA21Df6E6422d448034B5233bFbC', 'FourMeme'],
      ['0x5c952063c7fc8610FFDB798152D69F0B9550762b', 'FourMeme'],
      ['0xebe7b6C1089D9F72aD07f34E36d898e44E5e27f3', 'OpenFour'],
      ['0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0', 'Flap'],
      ['0xD9CcE715619fA9082d21375B6B37A3a0d99138F4', 'Cheese'],
    ].map(([address, label]) => expect.objectContaining({
      chainId: 56,
      address,
      roles: expect.arrayContaining([{
        scope: 'swap',
        kind: 'internal-swap',
        label,
      }]),
    }))));
    expect(registry).toContainEqual(expect.objectContaining({
      chainId: 56,
      address: '0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F',
      roles: expect.arrayContaining([{
        scope: 'swap',
        kind: 'internal-aggregator-swap-executor',
        label: '内盘聚合交易',
      }]),
    }));
    expect(registry.some((item) => item.roles.some((role) => role.kind === 'liquidity-v2-router'))).toBe(true);
    expect(registry.some((item) => item.roles.some((role) => role.kind === 'liquidity-v3-position-manager'))).toBe(true);
  });

  it.each([
    {
      chainId: 1,
      current: '0xE017950655792c18DA965De44394BB19eDa3d309',
      previous: '0xA0307F12D66F114465fFAE0De33041E22587812B',
    },
    {
      chainId: 196,
      current: '0xA9924b503955c82e665415c03Fd8BE4D0B4efB37',
      previous: '0xADf8b491D43E0Fce4596927427c51d263D4B61cb',
    },
    {
      chainId: 8453,
      current: '0xF497cD44341ECeb9127d5B63cf0823e34A7724F0',
      previous: '0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3',
    },
    {
      chainId: 42161,
      current: '0xa8215C372E9647834F6Ef22C33D5F58BBf97bC59',
      previous: '0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36',
    },
    {
      chainId: 860621,
      current: '0x4e5F22A5f904DA446113D6F489169fc488F523D4',
      previous: '0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e',
    },
  ])('loads current and previous RouteFi spenders on chain $chainId', async ({
    chainId,
    current,
    previous,
  }) => {
    const registry = await loadApprovalSpenderRegistry(chainId);
    const routeFiSpenders = registry.filter((item) => (
      item.roles.some((role) => role.kind === 'routefi-swap-executor')
    ));

    expect(routeFiSpenders).toHaveLength(2);
    expect(routeFiSpenders).toEqual(expect.arrayContaining([
      expect.objectContaining({ chainId, address: current }),
      expect.objectContaining({ chainId, address: previous }),
    ]));
    for (const spender of routeFiSpenders) {
      expect(spender.trustLevel).toBe('musk-official');
      expect(spender.roles).toContainEqual({
        scope: 'swap',
        kind: 'routefi-swap-executor',
        label: 'MuskSwap交易路由',
      });
    }
  });
});
