import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getRouteFiOnchainConfig } from '../../src/ecosystems/evm/domains/routefi/onchain/config';
import {
  classifyRouteFiRpcFailure,
  callRouteFiRpcWithFailover,
  clearRouteFiQuoteRpcStateForTests,
  createRouteFiQuoteRpcClient,
} from '../../src/ecosystems/evm/domains/routefi/onchain/quote-rpc-client';
import { isRetryableRouteFiRpcError } from '../../src/ecosystems/evm/domains/routefi/onchain/rpc-error-policy';
import { clearPublicReadClientCacheForTests } from '../../src/ecosystems/evm/domains/rpc/public-read-client';
import {
  clearRpcSelectionForTests,
  setSelectedRpcEndpointsForTests,
  type RuntimeRpcEndpoint,
} from '../../src/ecosystems/evm/domains/rpc/rpc-selector';
import { executeAggregateReadPlan } from '../../src/ecosystems/evm/domains/rpc/aggregate-read-plan';
import {
  getActiveRpcEndpointId,
  getRpcEndpointRuntimeLatency,
} from '../../src/ecosystems/evm/domains/rpc/rpc-health-store';

const CHAIN_ID = 56;
const ROUTEFI_CONFIG = getRouteFiOnchainConfig(CHAIN_ID);
if (!ROUTEFI_CONFIG.enabled) throw new Error('RouteFi must be enabled for the BSC RPC failover tests');
const QUOTE_ENGINE = ROUTEFI_CONFIG.contracts.quoteEngine;

function endpoint(id: string, url: string): RuntimeRpcEndpoint {
  return {
    id,
    url: new URL(url).toString(),
    chainId: CHAIN_ID,
    kind: 'http',
    source: 'configured',
    label: 'Test HTTP',
    batchSupported: true,
  };
}

function rpcResponse(request: { id: number }, result: unknown): Response {
  return new Response(JSON.stringify({ id: request.id, jsonrpc: '2.0', result }), { status: 200 });
}

function rpcError(request: { id: number }, data: string): Response {
  return new Response(JSON.stringify({
    id: request.id,
    jsonrpc: '2.0',
    error: { code: 3, message: `execution reverted: ${data}`, data },
  }), { status: 200 });
}

describe('RouteFi quote RPC client', () => {
  beforeEach(() => {
    clearRpcSelectionForTests();
    clearPublicReadClientCacheForTests();
    clearRouteFiQuoteRpcStateForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('switches to the next endpoint on an empty execution revert and cools only the incompatible endpoint', async () => {
    const first = endpoint('routefi-limited', 'https://routefi-limited.example');
    const second = endpoint('routefi-compatible', 'https://routefi-compatible.example');
    setSelectedRpcEndpointsForTests(CHAIN_ID, [first, second]);
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { id: number };
      urls.push(String(url));
      return String(url) === first.url ? rpcError(request, '0x') : rpcResponse(request, '0x1234');
    }));

    const client = createRouteFiQuoteRpcClient(CHAIN_ID);
    await expect(client.call({ to: QUOTE_ENGINE, data: '0xabcd', batch: false }))
      .resolves.toEqual({ data: '0x1234' });
    expect(urls).toEqual([first.url, second.url]);
    expect(getActiveRpcEndpointId(CHAIN_ID)).toBe(second.id);
    expect(getRpcEndpointRuntimeLatency(CHAIN_ID, second.id)).toMatchObject({ sampleCount: 1 });
    expect(getRpcEndpointRuntimeLatency(CHAIN_ID, second.id)?.medianRttMs).toBeGreaterThanOrEqual(0);

    urls.length = 0;
    await expect(client.call({ to: QUOTE_ENGINE, data: '0xabcd', batch: false }))
      .resolves.toEqual({ data: '0x1234' });
    expect(urls).toEqual([second.url]);
  });

  it('passes the successful fallback payload into the aggregate read result', async () => {
    const first = endpoint('routefi-gas-cap', 'https://routefi-gas-cap.example');
    const second = endpoint('routefi-result', 'https://routefi-result.example');
    setSelectedRpcEndpointsForTests(CHAIN_ID, [first, second]);
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { id: number };
      if (String(url) === first.url) {
        return new Response(JSON.stringify({
          id: request.id,
          jsonrpc: '2.0',
          error: { code: -32000, message: 'gas cap exceeded' },
        }), { status: 200 });
      }
      return rpcResponse(request, '0x1234');
    }));

    const result = await executeAggregateReadPlan({
      chainId: CHAIN_ID,
      source: 'routefi:test:fallback-result',
      client: createRouteFiQuoteRpcClient(CHAIN_ID),
      plan: {
        items: [{
          id: 'routefi.quote',
          target: QUOTE_ENGINE,
          callData: '0xabcd',
          allowFailure: false,
          decode: (returnData) => returnData,
        }],
      },
    });

    expect(result.values['routefi.quote']).toBe('0x1234');
  });

  it('does not switch nodes for a revert carrying contract error data', async () => {
    const first = endpoint('routefi-business-error', 'https://routefi-business-error.example');
    const second = endpoint('routefi-unused', 'https://routefi-unused.example');
    setSelectedRpcEndpointsForTests(CHAIN_ID, [first, second]);
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { id: number };
      urls.push(String(url));
      return rpcError(request, '0x08c379a0');
    }));

    await expect(createRouteFiQuoteRpcClient(CHAIN_ID).call({
      to: QUOTE_ENGINE,
      data: '0xabcd',
      batch: false,
    })).rejects.toThrow();
    expect(urls).toEqual([first.url]);
  });

  it('does not cool every endpoint when all nodes return an empty execution revert', async () => {
    const first = endpoint('routefi-first', 'https://routefi-first.example');
    const second = endpoint('routefi-second', 'https://routefi-second.example');
    setSelectedRpcEndpointsForTests(CHAIN_ID, [first, second]);
    const urls: string[] = [];
    let allFail = true;
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as { id: number };
      urls.push(String(url));
      if (allFail) return rpcError(request, '0x');
      return rpcResponse(request, '0x5678');
    }));

    const client = createRouteFiQuoteRpcClient(CHAIN_ID);
    await expect(client.call({ to: QUOTE_ENGINE, data: '0xabcd', batch: false })).rejects.toThrow();
    expect(urls).toEqual([first.url, second.url]);

    allFail = false;
    urls.length = 0;
    await expect(client.call({ to: QUOTE_ENGINE, data: '0xabcd', batch: false }))
      .resolves.toEqual({ data: '0x5678' });
    expect(urls).toEqual([first.url]);
  });

  it('classifies empty reverts separately from deterministic contract reverts', () => {
    expect(classifyRouteFiRpcFailure({ code: 3, message: 'execution reverted: 0x', data: '0x' }))
      .toBe('incompatible');
    expect(classifyRouteFiRpcFailure({ code: 3, message: 'execution reverted', data: '0x08c379a0' }))
      .toBe('business');
    expect(classifyRouteFiRpcFailure(new Error('request timeout'))).toBe('transient');
  });

  it('forwards account, native value and explicit gas through a direct non-batched eth_call', async () => {
    const only = endpoint('routefi-account-call', 'https://routefi-account-call.example');
    setSelectedRpcEndpointsForTests(CHAIN_ID, [only]);
    let payload: { method?: string; params?: Array<Record<string, string>> } | undefined;
    vi.stubGlobal('fetch', vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      payload = JSON.parse(String(init?.body));
      return rpcResponse(payload as { id: number }, '0x1234');
    }));

    await callRouteFiRpcWithFailover(CHAIN_ID, {
      to: QUOTE_ENGINE,
      data: '0xabcd',
      account: '0x1111111111111111111111111111111111111111',
      value: 100n,
      gas: 12_000_000n,
    });

    expect(payload?.method).toBe('eth_call');
    expect(payload?.params?.[0]).toMatchObject({
      to: QUOTE_ENGINE,
      data: '0xabcd',
      from: '0x1111111111111111111111111111111111111111',
      value: '0x64',
      gas: '0xb71b00',
    });
  });

  it('retries viem RPC transport errors but not deterministic contract reverts', () => {
    expect(isRetryableRouteFiRpcError({
      name: 'RpcRequestError',
      message: 'RPC Request failed.',
      cause: { name: 'HttpRequestError', status: 503 },
    })).toBe(true);
    expect(isRetryableRouteFiRpcError({
      name: 'RpcRequestError',
      code: 3,
      message: 'execution reverted',
      data: '0x08c379a0',
    })).toBe(false);
  });
});
