import { describe, expect, it } from 'vitest';
import { loadApprovalSpenderRegistry } from '../../src/ecosystems/evm/domains/wallet/approval-spender-registry';

describe('approval spender registry', () => {
  it('loads enabled swap and liquidity spenders without duplicate addresses', async () => {
    const registry = await loadApprovalSpenderRegistry(56);
    expect(new Set(registry.map((item) => item.address.toLowerCase())).size).toBe(registry.length);
    const routeFiSpenders = registry.filter((item) => (
      item.roles.some((role) => role.kind === 'routefi-swap-executor')
    ));
    expect(routeFiSpenders).toHaveLength(3);
    expect(routeFiSpenders).toEqual(expect.arrayContaining([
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
    ]));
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
    expect(registry.some((item) => item.roles.some((role) => role.kind === 'internal-swap'))).toBe(true);
    expect(registry.some((item) => item.roles.some((role) => role.kind === 'liquidity-v2-router'))).toBe(true);
    expect(registry.some((item) => item.roles.some((role) => role.kind === 'liquidity-v3-position-manager'))).toBe(true);
  });
});
