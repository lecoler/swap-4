import { describe, expect, it } from 'vitest';
import { loadApprovalSpenderRegistry } from '../../src/ecosystems/evm/domains/wallet/approval-spender-registry';

describe('approval spender registry', () => {
  it('loads enabled swap and liquidity spenders without duplicate addresses', async () => {
    const registry = await loadApprovalSpenderRegistry(56);
    expect(new Set(registry.map((item) => item.address.toLowerCase())).size).toBe(registry.length);
    expect(registry.some((item) => item.roles.some((role) => role.kind === 'routefi-swap-executor'))).toBe(true);
    expect(registry.some((item) => item.roles.some((role) => (
      role.kind === 'routefi-swap-executor' && role.label === 'MuskSwap交易路由'
    )))).toBe(true);
    expect(registry.some((item) => item.roles.some((role) => role.kind === 'internal-swap'))).toBe(true);
    expect(registry.some((item) => item.roles.some((role) => role.kind === 'liquidity-v2-router'))).toBe(true);
    expect(registry.some((item) => item.roles.some((role) => role.kind === 'liquidity-v3-position-manager'))).toBe(true);
  });
});
