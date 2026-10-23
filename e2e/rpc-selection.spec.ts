import { expect, test } from '@playwright/test';
import { getConfiguredRpcEndpoints } from '../src/ecosystems/evm/domains/rpc/rpc-config';
import { mockAggregator } from './mocks/aggregator';
import { installMockWallet } from './mocks/wallet';

test('runtime RPC selection limits quick probes and still runs four full samples without eth_chainId', async ({ page }) => {
  const methods: string[] = [];
  let batchPayloadCount = 0;
  await installMockWallet(page, { mockRpc: false });
  await mockAggregator(page, {
    onRpcPayload(requests, isBatch) {
      if (isBatch) batchPayloadCount += 1;
      for (const request of requests) methods.push(request.method ?? 'unknown');
    },
  });

  await page.goto('/');
  const endpointCount = getConfiguredRpcEndpoints(56).length;
  const expectedProbeCount = Math.min(2, endpointCount) + (endpointCount * 4);
  await expect.poll(
    () => methods.filter((method) => method === 'eth_blockNumber').length,
    { timeout: 8_000 },
  ).toBe(expectedProbeCount);

  expect(methods.filter((method) => method === 'eth_chainId')).toHaveLength(0);
  expect(batchPayloadCount).toBe(0);
});
