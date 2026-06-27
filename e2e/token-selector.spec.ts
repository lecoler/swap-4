import { expect, test } from '@playwright/test';
import { decodeFunctionData, encodeAbiParameters } from 'viem';
import { mockRouteFi } from './mocks/routefi';
import { connectMockWallet, installMockWallet } from './mocks/wallet';

const MULTICALL3_ADDRESS = '0xca11bde05977b3631167028862be2a173976ca11';
const USDT_ADDRESS = '0x55d398326f99059ff775485246999027b3197955';
const MULTICALL3_AGGREGATE3_ABI = [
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

function uint256(value: bigint): `0x${string}` {
  return `0x${value.toString(16).padStart(64, '0')}`;
}

function mockCallReturnData(target: string, callData: string): `0x${string}` {
  if (callData.startsWith('0x06fdde03')) return encodeAbiParameters([{ type: 'string' }], ['Cysic Token']);
  if (callData.startsWith('0x95d89b41')) return encodeAbiParameters([{ type: 'string' }], ['CYS']);
  if (callData.startsWith('0x313ce567')) return uint256(18n);
  if (callData.startsWith('0x70a08231')) {
    return target === USDT_ADDRESS ? uint256(10_000_000_000_000_000_000n) : uint256(0n);
  }
  return uint256(0n);
}

function encodeMulticallResults(data: string): `0x${string}` {
  const decoded = decodeFunctionData({ abi: MULTICALL3_AGGREGATE3_ABI, data: data as `0x${string}` });
  const [calls] = decoded.args;
  return encodeAbiParameters(
    [
      {
        type: 'tuple[]',
        components: [
          { name: 'success', type: 'bool' },
          { name: 'returnData', type: 'bytes' },
        ],
      },
    ],
    [
      calls.map((call) => ({
        success: true,
        // 根据 selector 返回 mock 结果，避免 Multicall3 队列长度或顺序变化影响 e2e。
        returnData: mockCallReturnData(call.target.toLowerCase(), call.callData.toLowerCase()),
      })),
    ],
  );
}

async function mockBscRpc(page: Parameters<typeof mockRouteFi>[0]) {
  await page.route('https://bsc-dataseed.binance.org/**', async (route) => {
    const payload = route.request().postDataJSON();
    const requests = Array.isArray(payload) ? payload : [payload];
    const responses = requests.map((request) => {
      const call = request.params?.[0];
      const data = String(call?.data ?? '').toLowerCase();
      const to = String(call?.to ?? '').toLowerCase();
      let result: string = '0x';

      if (request.method === 'eth_call' && to === MULTICALL3_ADDRESS) {
        result = encodeMulticallResults(data);
      }
      else if (request.method === 'eth_getBalance') result = uint256(2_000_000_000_000_000_000n);
      else if (request.method === 'eth_chainId') result = '0x38';
      else if (request.method === 'eth_blockNumber') result = '0x1';
      else if (request.method === 'eth_gasPrice') result = '0x3b9aca00';
      if (request.method === 'eth_call' && data.startsWith('0x70a08231')) {
        result =
          to === USDT_ADDRESS
            ? uint256(10_000_000_000_000_000_000n)
            : uint256(0n);
      }
      if (request.method === 'eth_call' && data.startsWith('0x06fdde03')) {
        result = encodeAbiParameters([{ type: 'string' }], ['Cysic Token']);
      }
      if (request.method === 'eth_call' && data.startsWith('0x95d89b41')) {
        result = encodeAbiParameters([{ type: 'string' }], ['CYS']);
      }
      if (request.method === 'eth_call' && data.startsWith('0x313ce567')) result = uint256(18n);

      return { jsonrpc: '2.0', id: request.id, result };
    });

    await route.fulfill({ json: Array.isArray(payload) ? responses : responses[0] });
  });
}

test('pancake-style token selector supports search, balances, copy address, manage entry, and inline import', async ({ page }) => {
  await mockRouteFi(page);
  await installMockWallet(page, { mockRpc: false });
  await mockBscRpc(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'routefi.customTokens.v1',
      JSON.stringify({
        56: [
          {
            chainId: 56,
            address: '0x1111111111111111111111111111111111111111',
            symbol: 'W',
            name: 'W Custom',
            decimals: 18,
            imported: true,
            importedAt: 1770000000000,
          },
        ],
      }),
    );
  });

  await page.goto('/');
  await connectMockWallet(page);
  await expect(page.getByRole('button', { name: /0x1111/ })).toBeVisible();
  await page.locator('.token-button').first().click();

  const dialog = page.getByRole('dialog', { name: '选择支付代币' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('搜索名称或合约地址')).toBeFocused();
  await expect(dialog.getByText('常用代币')).toBeVisible();
  await expect(dialog.getByRole('button', { name: '管理代币' })).toBeVisible();
  await expect(dialog.locator('.token-avatar-chain').first()).toBeVisible();

  await dialog.getByLabel('搜索名称或合约地址').fill('USDT');
  const usdtRow = dialog.locator('.token-row').filter({ hasText: 'USDT' });
  await expect(usdtRow).toBeVisible();
  await expect(usdtRow).toContainText('0x55d3...b3197955');
  await expect(usdtRow.locator('.token-balance')).toHaveText(/\d/);
  await expect(usdtRow.getByRole('button', { name: '复制合约地址' })).toBeVisible();
  await expect(dialog.locator('.token-row strong').filter({ hasText: /^BNB$/ })).toHaveCount(0);
  await usdtRow.click();

  await expect(page.locator('.token-button').first()).toContainText('USDT');

  await page.locator('.token-button').first().click();
  await dialog.getByLabel('搜索名称或合约地址').fill('custom');
  await expect(dialog.getByAltText('W', { exact: true })).toBeVisible();
  await expect(dialog.locator('.token-row').filter({ hasText: '自定义' })).toBeVisible();
  await expect(dialog.locator('.token-row').filter({ hasText: '0x1111...11111111' })).toContainText('W');

  await dialog.getByLabel('搜索名称或合约地址').fill('0x2222222222222222222222222222222222222222');
  await expect(dialog.getByText('CYS')).toBeVisible();
  await expect(dialog.getByText('未找到代币')).toHaveCount(0);
  await dialog.getByRole('button', { name: '导入' }).click();
  await expect(page.locator('.token-button').first()).toContainText('CYS');

  await page.locator('.token-button').first().click();
  await page.mouse.click(12, 12);
  await expect(dialog).toHaveCount(0);
});

test('token selector remains usable on mobile viewport', async ({ page }) => {
  await mockRouteFi(page);
  await page.setViewportSize({ width: 390, height: 740 });

  await page.goto('/');
  await page.locator('.token-button').first().click();

  const dialog = page.getByRole('dialog', { name: '选择支付代币' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('搜索名称或合约地址')).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box?.width ?? 999).toBeLessThanOrEqual(390);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(700);
});
