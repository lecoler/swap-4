import { describe, expect, it, vi } from 'vitest';
import { decodeFunctionData, type Address, type Hex } from 'viem';
import vector from '../fixtures/limit-orders-v2/signing-vector.json';
import abi from '../../src/ecosystems/evm/domains/limit-orders/abi/MuskLimitOrder.frontend.json';
import { ApiError, createClient, LIMIT_CONTRACT, orderDigest, type Order, type OrderView, type Prepared } from '../../src/ecosystems/evm/domains/limit-orders/client';
import { deliverSignedOrder, prepareAttempt, type OrderAttempt } from '../../src/ecosystems/evm/domains/limit-orders/workflow';
import { LimitWalletSession } from '../../src/ecosystems/evm/domains/limit-orders/wallet-session';
import { emptyLimitDraft, limitAmounts } from '../../src/ecosystems/evm/domains/limit-orders/model';

const order = vector.typedData.message as Order;
const request = { tokenIn: order.tokenIn, tokenOut: order.tokenOut, amountIn: order.amountIn, minAmountOut: order.minAmountOut, lifetimeDays: 1 as const };
const prepared = () => ({
  prepareId: 'p1', prepareExpiresAt: String(Math.floor(Date.now() / 1000) + 300),
  orderHash: vector.orderHash, order: { ...order }, typedData: structuredClone(vector.typedData),
  approval: { token: order.tokenIn, spender: LIMIT_CONTRACT, amount: order.amountIn },
}) as Prepared;
const longSignature = ('0x' + '34'.repeat(98)) as Hex;
function setup() {
  const rpc = vi.fn(async ({ method }: { method: string; params?: unknown[] }) => {
    if (method === 'eth_chainId') return '0x38';
    if (method === 'eth_accounts') return [order.maker];
    if (method === 'eth_signTypedData_v4') return longSignature;
    throw Error(method);
  });
  const send = vi.fn(async (_to: Address, _data: Hex) => vector.orderHash as Hex);
  const client = createClient({ request: rpc }, send, () => true);
  return { client, rpc, send };
}

describe('BSC v2 order protocol', () => {
  it('restores the original expiry on refresh and requires login at the exact server deadline', () => {
    const owner = '56:injected:' + order.maker.toLowerCase();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1800000000000);
    const issued = new LimitWalletSession('', owner);
    const restored = new LimitWalletSession('', owner);
    const credentials = { token: 'mock-session', expiresAt: 1800000600 };
    try {
      issued.accept(credentials);
      now.mockReturnValue(credentials.expiresAt * 1000 - 1);
      restored.restore();
      expect(restored.current?.expiresAt).toBe(credentials.expiresAt);
      now.mockReturnValue(credentials.expiresAt * 1000);
      const refreshed = new LimitWalletSession('', owner);
      refreshed.restore();
      expect(refreshed.current).toBeUndefined();
      expect(restored.current).toBeUndefined();
    } finally { issued.clear(); now.mockRestore(); }
  });

  it.each(['401', 'different wallet'])('discards a cached login after %s, including on a subsequent refresh', async (reason) => {
    const owner = '56:injected:' + order.maker.toLowerCase();
    const issued = new LimitWalletSession('', owner);
    const http = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: reason === '401' ? 401 : 204 }));
    try {
      issued.accept({ token: 'mock-session', expiresAt: Date.now() / 1000 + 3600 });
      const session = new LimitWalletSession('', reason === '401' ? owner : '56:injected:' + order.tokenIn.toLowerCase());
      session.restore();
      if (reason === '401') {
        const client = createClient({ request: vi.fn() }, vi.fn(), () => true, '', session);
        await expect(client.list()).rejects.toMatchObject({ status: 401 });
      } else {
        expect(http).toHaveBeenCalledWith('/api/v1/auth/session', expect.objectContaining({ method: 'DELETE' }));
      }
      expect(session.current).toBeUndefined();
      const refreshed = new LimitWalletSession('', owner);
      refreshed.restore();
      expect(refreshed.current).toBeUndefined();
    } finally { issued.clear(); http.mockRestore(); }
  });

  it('rounds the slippage-adjusted price only once, in favor of the maker on either input side', () => {
    const input = { chainId: 56, symbol: 'USD', address: order.tokenIn, decimals: 6 };
    const output = { chainId: 56, symbol: 'LOT', address: order.tokenOut, decimals: 0 };
    const draft = { ...emptyLimitDraft(), price: '1', quantity: '1' };
    const reverse = { ...draft, kind: 'EXACT_OUTPUT' as const };
    expect(limitAmounts(reverse, input, output, 100)).toEqual({ pay: 1010101n, receive: 1n });
    expect(limitAmounts({ ...draft, quantity: '1.010101' }, input, output, 100)).toEqual({ pay: 1010101n, receive: 1n });
    expect(limitAmounts({ ...draft, quantity: '1.010102' }, input, output, 100).receive).toBe(2n);
    expect(() => limitAmounts(reverse, input, output, 10000)).toThrow();
  });
  it('revokes a login response that arrives after the global wallet changed', async () => {
    const session = new LimitWalletSession();
    const provider = { request: async ({ method }: { method: string }) => {
      if (method === 'eth_accounts') return [order.maker];
      if (method === 'eth_chainId') return '0x38';
      if (method === 'personal_sign') return longSignature;
      throw Error(method);
    } };
    const client = createClient(provider, vi.fn(), () => true, '', session);
    const expiresAt = Math.floor(Date.now() / 1000) + 60;
    let finishExchange!: (response: Response) => void;
    const exchange = new Promise<Response>((resolve) => { finishExchange = resolve; });
    const http = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (url === '/api/v1/auth/challenges') return Response.json({ id: 'c', maker: order.maker, message: 'test challenge', expiresAt });
      if (url === '/api/v1/auth/sessions') return exchange;
      if (url === '/api/v1/auth/session' && init?.method === 'DELETE') return new Response(null, { status: 204 });
      throw Error('Unexpected request');
    });
    try {
      const login = client.login(order.maker);
      await vi.waitFor(() => expect(http).toHaveBeenCalledWith('/api/v1/auth/sessions', expect.anything()));
      session.close();
      finishExchange(Response.json({ maker: order.maker, token: 'late-test-session', expiresAt }));
      await expect(login).rejects.toThrow('WALLET_CHANGED');
      expect(session.current).toBeUndefined();
      expect(http).toHaveBeenCalledWith('/api/v1/auth/session', expect.objectContaining({
        method: 'DELETE', headers: { Authorization: 'Bearer late-test-session' },
      }));
      await expect(client.list()).rejects.toThrow('WALLET_CHANGED');
      expect(http).toHaveBeenCalledTimes(3);
    } finally { http.mockRestore(); }
  });

  it('matches the independent contract vector and preserves variable length wallet signatures', async () => {
    const { client, rpc, send } = setup();
    expect(orderDigest(order)).toBe(vector.orderHash);
    expect(await client.signOrder(prepared(), request, order.maker)).toBe(longSignature);
    const typed = JSON.parse(rpc.mock.calls[rpc.mock.calls.length - 1][0].params![1] as string);
    expect(typed.message).toEqual(order);
    expect(typed.domain).toEqual(vector.typedData.domain);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    (p: Prepared) => { p.typedData.domain.verifyingContract = order.tokenIn; },
    (p: Prepared) => { p.order.minAmountOut = '1'; p.typedData.message.minAmountOut = '1'; },
    (p: Prepared) => { p.approval.spender = order.maker; },
    (p: Prepared) => { p.typedData.message.nonce = '7'; },
    (p: Prepared) => { p.prepareExpiresAt = '1'; },
  ])('rejects changed terms before either signing or approving', async (mutate) => {
    const { client, rpc, send } = setup(), p = prepared(); mutate(p);
    await expect(client.signOrder(p, request, order.maker)).rejects.toThrow();
    await expect(client.approve(p, request, order.maker)).rejects.toThrow();
    expect(rpc.mock.calls.map(([r]) => r.method)).not.toContain('eth_signTypedData_v4');
    expect(send).not.toHaveBeenCalled();
  });

  it('retries a lost prepare response with the original key and suppresses stale wallet prompts', async () => {
    const { client, rpc } = setup();
    const originalKey = 'expired-attempt';
    const expired = { ...prepared(), prepareExpiresAt: '1' };
    const attempt: OrderAttempt = { request, key: originalKey, prepared: expired };
    const prepare = vi.spyOn(client, 'prepare').mockRejectedValueOnce(Error('timeout')).mockResolvedValueOnce(prepared());
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    try {
      await expect(prepareAttempt(client, order.maker, attempt)).rejects.toThrow('timeout');
      expect(attempt.key).not.toBe(originalKey);
    } finally { vi.unstubAllGlobals(); }
    const result = await prepareAttempt(client, order.maker, attempt);
    expect(prepare.mock.calls).toEqual([[request, attempt.key], [request, attempt.key]]);
    client.dispose();
    await expect(client.signOrder(result, request, order.maker)).rejects.toThrow('WALLET_CHANGED');
    expect(rpc.mock.calls.map(([r]) => r.method)).not.toContain('eth_signTypedData_v4');
  });

  it('encodes the verified complete order for one cancellation and a distinct call for all cancellations', async () => {
    const { client, send } = setup(), view = { order, orderHash: vector.orderHash } as OrderView;
    await client.cancel(order.maker, view); await client.cancel(order.maker);
    expect(send.mock.calls.map(([to, data]) => [to, decodeFunctionData({ abi, data }).functionName]))
      .toEqual([[LIMIT_CONTRACT, 'cancelOrder'], [LIMIT_CONTRACT, 'cancelAllOrders']]);
    await expect(client.cancel(order.maker, { ...view, orderHash: '0x00' })).rejects.toThrow('ORDER_HASH_MISMATCH');
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('recovers an uncertain submit by hash, then reuses the original signature only for a missing order', async () => {
    const { client } = setup();
    const saved: OrderAttempt = { request, key: 'persistent-key', prepared: prepared(), signature: longSignature };
    const existing = { orderHash: vector.orderHash } as OrderView;
    const detail = vi.spyOn(client, 'detail').mockResolvedValueOnce(existing);
    const submit = vi.spyOn(client, 'submit').mockResolvedValue(existing);
    await deliverSignedOrder(client, saved); expect(submit).not.toHaveBeenCalled();
    detail.mockRejectedValueOnce(new ApiError(404, 'ORDER_NOT_FOUND', '', false, null));
    await deliverSignedOrder(client, saved); expect(submit).toHaveBeenCalledExactlyOnceWith('p1', longSignature);
    detail.mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', '', true, null));
    await expect(deliverSignedOrder(client, saved)).rejects.toThrow(); expect(submit).toHaveBeenCalledTimes(1);
  });
});
