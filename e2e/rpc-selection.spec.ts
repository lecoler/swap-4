import { expect, test } from '@playwright/test';
import { mockRouteFi } from './mocks/routefi';
import { installMockWallet } from './mocks/wallet';

test('runtime RPC selection sends four single eth_blockNumber probes without eth_chainId', async ({ page }) => {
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
  await expect.poll(
    () => methods.filter((method) => method === 'eth_blockNumber').length,
    { timeout: 8_000 },
  ).toBe(4);

  expect(methods.filter((method) => method === 'eth_chainId')).toHaveLength(0);
  expect(batchPayloadCount).toBe(0);
});
