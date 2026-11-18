import { describe, expect, it, vi } from 'vitest';
import { decodeFunctionData, type Address, type Hex } from 'viem';
import vector from '../fixtures/limit-orders-v2/signing-vector.json';
import abi from '../../src/ecosystems/evm/domains/limit-orders/abi/MuskLimitOrder.frontend.json';
import { ApiError, createClient, LIMIT_CONTRACT, orderDigest, type Order, type OrderView, type Prepared } from '../../src/ecosystems/evm/domains/limit-orders/client';
import { deliverSignedOrder, prepareAttempt, type OrderAttempt } from '../../src/ecosystems/evm/domains/limit-orders/workflow';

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
    const attempt: OrderAttempt = { request, key: 'one-logical-attempt' };
    const prepare = vi.spyOn(client, 'prepare').mockRejectedValueOnce(Error('timeout')).mockResolvedValueOnce(prepared());
    await expect(prepareAttempt(client, order.maker, attempt)).rejects.toThrow('timeout');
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
