import type { Page } from '@playwright/test';
import { decodeFunctionData, encodeAbiParameters } from 'viem';
import { getRpcHttpUrls } from '../../src/ecosystems/evm/config/node';

const MULTICALL3_ADDRESS = '0xca11bde05977b3631167028862be2a173976ca11';
const USDT_ADDRESS = '0x55d398326f99059ff775485246999027b3197955';
const WBNB_ADDRESS = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
const BSC_RPC_URLS = getRpcHttpUrls(56);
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

export function uint256(value: bigint): `0x${string}` {
  return `0x${value.toString(16).padStart(64, '0')}`;
}

function mockCallReturnData(target: string, callData: string): `0x${string}` {
  if (callData.startsWith('0x4d2301cc')) return uint256(10_000_000_000_000_000_000n);
  if (callData.startsWith('0x06fdde03')) return encodeAbiParameters([{ type: 'string' }], ['Cysic Token']);
  if (callData.startsWith('0x95d89b41')) return encodeAbiParameters([{ type: 'string' }], ['CYS']);
  if (callData.startsWith('0x313ce567')) return uint256(18n);
  if (callData.startsWith('0x70a08231')) {
    return target === USDT_ADDRESS || target === WBNB_ADDRESS
      ? uint256(10_000_000_000_000_000_000n)
      : uint256(0n);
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
        returnData: mockCallReturnData(call.target.toLowerCase(), call.callData.toLowerCase()),
      })),
    ],
  );
}

export async function mockBscRpc(page: Page) {
  const rpcResponse = (request: Record<string, unknown>) => {
    const params = Array.isArray(request.params) ? request.params : [];
    const call = params[0] as Record<string, unknown> | undefined;
    const data = String(call?.data ?? '').toLowerCase();
    const to = String(call?.to ?? '').toLowerCase();
    let result: string = '0x';

    if (request.method === 'eth_call' && to === MULTICALL3_ADDRESS) {
      result = encodeMulticallResults(data);
    } else if (request.method === 'eth_getBalance') result = uint256(2_000_000_000_000_000_000n);
    else if (request.method === 'eth_chainId') result = '0x38';
    else if (request.method === 'eth_blockNumber') result = '0x1';
    else if (request.method === 'eth_gasPrice') result = '0x3b9aca00';
    if (request.method === 'eth_call' && data.startsWith('0x70a08231')) {
      result = to === USDT_ADDRESS || to === WBNB_ADDRESS ? uint256(10_000_000_000_000_000_000n) : uint256(0n);
    }
    if (request.method === 'eth_call' && data.startsWith('0x06fdde03')) {
      result = encodeAbiParameters([{ type: 'string' }], ['Cysic Token']);
    }
    if (request.method === 'eth_call' && data.startsWith('0x95d89b41')) {
      result = encodeAbiParameters([{ type: 'string' }], ['CYS']);
    }
    if (request.method === 'eth_call' && data.startsWith('0x313ce567')) result = uint256(18n);
    return { jsonrpc: '2.0', id: request.id, result };
  };

  await page.routeWebSocket('wss://bsc-mainnet.nodereal.io/**', (socket) => {
    socket.onMessage((message) => {
      const payload = JSON.parse(String(message)) as Record<string, unknown> | Record<string, unknown>[];
      const requests = Array.isArray(payload) ? payload : [payload];
      const responses = requests.map(rpcResponse);
      socket.send(JSON.stringify(Array.isArray(payload) ? responses : responses[0]));
    });
  });
  const handleRoute: Parameters<Page['route']>[1] = async (route) => {
    const payload = route.request().postDataJSON();
    const requests = Array.isArray(payload) ? payload : [payload];
    const responses = requests.map(rpcResponse);

    await route.fulfill({ json: Array.isArray(payload) ? responses : responses[0] });
  };
  await page.route(
    (url) => BSC_RPC_URLS.some((baseUrl) => url.href === baseUrl || url.href.startsWith(`${baseUrl}/`)),
    handleRoute,
  );
}
