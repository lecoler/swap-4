import { expect, test } from '@playwright/test';
import { getConfiguredRpcEndpoints } from '../src/ecosystems/evm/domains/rpc/rpc-config';
import { mockRouteFi } from './mocks/routefi';
import { installMockWallet } from './mocks/wallet';

test('runtime RPC selection sends one quick and four full eth_blockNumber probes per endpoint without eth_chainId', async ({ page }) => {
  const methods: string[] = [];
  let batchPayloadCount = 0;
  await installMockWallet(page, { mockRpc: false });
  await mockRouteFi(page, {
    onRpcPayload(requests, isBatch) {
      if (isBatch) batchPayloadCount += 1;
      for (const request of requests) methods.push(request.method ?? 'unknown');
    },
  });

  await page.goto('/');
  const expectedProbeCount = getConfiguredRpcEndpoints(56).length * 5;
  await expect.poll(
    () => methods.filter((method) => method === 'eth_blockNumber').length,
    { timeout: 8_000 },
  ).toBe(expectedProbeCount);

  expect(methods.filter((method) => method === 'eth_chainId')).toHaveLength(0);
  expect(batchPayloadCount).toBe(0);
});
