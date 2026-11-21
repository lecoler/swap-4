import { encodeFunctionData, hashTypedData, toHex, type Abi, type Address, type Hex } from 'viem';
import limitAbi from './abi/MuskLimitOrder.frontend.json';
import { erc20Abi } from 'viem';
import { LIMIT_CONTRACT } from './contract';
import { LimitWalletSession, revokeLimitSession } from './wallet-session';
import { limitOrderApi } from './api-endpoint';
export { LIMIT_CONTRACT } from './contract';

export interface WalletProvider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}
export type Order = {
  maker: Address; tokenIn: Address; tokenOut: Address;
  amountIn: string; minAmountOut: string; createdAt: string; expiresAt: string; salt: string; nonce: string;
};
export const orderFields = [
  { name: 'maker', type: 'address' }, { name: 'tokenIn', type: 'address' }, { name: 'tokenOut', type: 'address' },
  { name: 'amountIn', type: 'uint256' }, { name: 'minAmountOut', type: 'uint256' },
  { name: 'createdAt', type: 'uint64' }, { name: 'expiresAt', type: 'uint64' },
  { name: 'salt', type: 'uint256' }, { name: 'nonce', type: 'uint256' },
] as const;
export type PrepareRequest = Pick<Order, 'tokenIn' | 'tokenOut' | 'amountIn' | 'minAmountOut'> & { lifetimeDays: 1 | 3 | 7 | 30 };
export type Prepared = {
  prepareId: string; orderHash: Hex; order: Order; prepareExpiresAt: string;
  typedData: { domain: { name: string; version: string; chainId: number; verifyingContract: Address }; primaryType: 'Order'; types: Record<string, { name: string; type: string }[]>; message: Order };
  approval: { token: Address; spender: Address; amount: string };
};
export type Transaction = { chainId: number; to: Address; data: Hex; value: string; notice: string };
export type OrderView = { orderHash: Hex; order: Order; status: 'WAITING' | 'EXECUTING' | 'FILLED' | 'CANCEL_PENDING' | 'CANCELLED' | 'EXPIRED' | 'AUTO_PAUSED'; chainStatus: number; reason: string | null; lastServerCheckedAt: number; updatedAt: number; transactions: { hash: Hex; state: string; blockNumber: string }[]; settlement?: Record<string, string> };
const domain = { name: 'MuskLimitOrder', version: '2', chainId: 56, verifyingContract: LIMIT_CONTRACT } as const;
const domainFields = [
  { name: 'name', type: 'string' }, { name: 'version', type: 'string' },
  { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' },
] as const;

export function orderDigest(order: Order) {
  return hashTypedData({
    domain, primaryType: 'Order', types: { Order: orderFields },
    message: { ...order, amountIn: BigInt(order.amountIn), minAmountOut: BigInt(order.minAmountOut),
      createdAt: BigInt(order.createdAt), expiresAt: BigInt(order.expiresAt), salt: BigInt(order.salt), nonce: BigInt(order.nonce) },
  });
}

export class ApiError extends Error {
  status: number; code: string; requestId: string; retryable: boolean; retryAfter: string | null;
  constructor(status: number, code: string, requestId: string, retryable: boolean, retryAfter: string | null) {
    super(code); this.status = status; this.code = code; this.requestId = requestId; this.retryable = retryable; this.retryAfter = retryAfter;
  }
}
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** All wallet writes are explicit calls. This module never auto-approves or auto-retries a transaction. */
export function createClient(wallet: WalletProvider, sendTransaction: (to: Address, data: Hex, check: () => void) => Promise<Hex>, current: () => boolean, base?: string, walletSession?: LimitWalletSession) {
  const session = walletSession ?? new LimitWalletSession(base);
  let disposed = false;
  const isCurrent = () => !disposed && !session.closed && current();
  async function request<T>(path: string, method: string, body?: unknown, key?: string): Promise<T> {
    const credential = session.current;
    const headers: Record<string, string> = {};
    if (credential) headers.Authorization = 'Bearer ' + credential.token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (key) headers['Idempotency-Key'] = key;
    if (!isCurrent()) throw Error('WALLET_CHANGED');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let response: Response, text: string;
    try {
      response = await fetch(limitOrderApi(path, base), { method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal });
      text = await response.text();
    } finally { clearTimeout(timeout); }
    if (response.status === 401 && session.current === credential) session.clear();
    let value: Record<string, unknown>;
    try { value = JSON.parse(text); } catch { throw new ApiError(response.status, 'NON_JSON_RESPONSE', response.headers.get('X-Correlation-ID') ?? '', false, null); }
    if (!response.ok) {
      throw new ApiError(response.status, String(value.code ?? 'HTTP_ERROR'), String(value.requestId ?? ''), value.retryable === true, response.headers.get('Retry-After'));
    }
    return value as T;
  }
  async function api<T>(path: string, method = 'GET', body?: unknown, key?: string): Promise<T> {
    const result = await request<T>(path, method, body, key);
    if (!isCurrent()) throw Error('WALLET_CHANGED');
    return result;
  }
  async function assertWallet(maker: Address) {
    const chain = await wallet.request({ method: 'eth_chainId' });
    const accounts = await wallet.request({ method: 'eth_accounts' }) as string[];
    if (!isCurrent() || Number(chain) !== 56 || !accounts[0] || !same(accounts[0], maker)) throw Error('WALLET_CHANGED');
  }
  function validatePrepared(p: Prepared, requested: PrepareRequest, maker: Address) {
    const d = p.typedData.domain;
    if (d.chainId !== 56 || d.name !== 'MuskLimitOrder' || d.version !== '2' || !same(d.verifyingContract, LIMIT_CONTRACT) || p.typedData.primaryType !== 'Order') throw Error('DOMAIN_MISMATCH');
    if (p.typedData.types.Order?.length !== orderFields.length || orderFields.some((field, i) =>
      p.typedData.types.Order[i].name !== field.name || p.typedData.types.Order[i].type !== field.type)) throw Error('ORDER_TYPE_MISMATCH');
    for (const { name } of orderFields) if (p.typedData.message[name] !== p.order[name]) throw Error('MESSAGE_MISMATCH');
    if (!same(p.order.maker, maker) || !same(p.order.tokenIn, requested.tokenIn) || !same(p.order.tokenOut, requested.tokenOut) || p.order.amountIn !== requested.amountIn || p.order.minAmountOut !== requested.minAmountOut) throw Error('USER_TERMS_CHANGED');
    if (BigInt(p.order.expiresAt) - BigInt(p.order.createdAt) !== BigInt(requested.lifetimeDays) * 86400n) throw Error('LIFETIME_MISMATCH');
    if (BigInt(p.prepareExpiresAt) * 1000n <= BigInt(Date.now())) throw Error('PREPARATION_EXPIRED');
    if (!same(p.approval.spender, LIMIT_CONTRACT) || !same(p.approval.token, p.order.tokenIn) || p.approval.amount !== p.order.amountIn) throw Error('APPROVAL_MISMATCH');
    const digest = orderDigest(p.order);
    if (!same(digest, p.orderHash)) throw Error('ORDER_HASH_MISMATCH');
  }
  async function send(maker: Address, to: Address, data: Hex, checkIntent?: () => void): Promise<Hex> {
    await assertWallet(maker);
    return sendTransaction(to, data, () => { if (!isCurrent()) throw Error('WALLET_CHANGED'); checkIntent?.(); });
  }
  return {
    api, assertWallet, validatePrepared,
    dispose() {
      disposed = true;
      if (!walletSession) session.close();
    },
    async login(maker: Address) {
      await assertWallet(maker);
      const c = await api<{ id: string; maker: Address; message: string; expiresAt: number }>('/auth/challenges', 'POST', { maker });
      if (!same(c.maker, maker)) throw Error('MAKER_MISMATCH');
      await assertWallet(maker);
      if (Date.now() >= c.expiresAt * 1000) throw Error('CHALLENGE_EXPIRED');
      const signature = await wallet.request({ method: 'personal_sign', params: [toHex(c.message), maker] });
      await assertWallet(maker);
      const s = await request<{ token: string; maker: Address; expiresAt: number }>('/auth/sessions', 'POST', { challengeId: c.id, signature });
      if (!isCurrent() || !same(s.maker, maker)) {
        void revokeLimitSession(s.token, base);
        throw Error(isCurrent() ? 'MAKER_MISMATCH' : 'WALLET_CHANGED');
      }
      session.accept({ token: s.token, expiresAt: s.expiresAt });
      return { maker: s.maker, expiresAt: s.expiresAt };
    },
    prepare(body: PrepareRequest, idempotencyKey: string) { return api<Prepared>('/orders/prepare', 'POST', body, idempotencyKey); },
    async signOrder(p: Prepared, request: PrepareRequest, maker: Address, checkIntent?: () => void): Promise<Hex> {
      await assertWallet(maker);
      validatePrepared(p, request, maker);
      checkIntent?.();
      const typedData = { domain, primaryType: 'Order', types: { EIP712Domain: domainFields, Order: orderFields }, message: p.order };
      return await wallet.request({ method: 'eth_signTypedData_v4', params: [maker, JSON.stringify(typedData)] }) as Hex;
    },
    submit(prepareId: string, signature: Hex) { return api<OrderView>('/orders', 'POST', { prepareId, signature }); },
    list(cursor = '0', limit = 20, status?: OrderView['status']) {
      const q = new URLSearchParams({ cursor, limit: String(limit) }); if (status) q.set('status', status);
      return api<{ items: Omit<OrderView, 'transactions' | 'settlement'>[]; nextCursor: string }>('/orders?' + q);
    },
    async detail(hash: Hex) {
      if (!/^0x[0-9a-f]{64}$/i.test(hash)) throw Error('ORDER_HASH_MISMATCH');
      const result = await api<OrderView>('/orders/' + hash);
      if (!same(result.orderHash, hash)) throw Error('ORDER_HASH_MISMATCH');
      return result;
    },
    async approve(p: Prepared, request: PrepareRequest, maker: Address, reset = false, checkIntent?: () => void) {
      validatePrepared(p, request, maker);
      return send(maker, p.approval.token, encodeFunctionData({ abi: erc20Abi as Abi, functionName: 'approve', args: [LIMIT_CONTRACT, reset ? 0n : BigInt(p.approval.amount)] }), checkIntent);
    },
    async cancel(maker: Address, detail?: OrderView) {
      if (detail && (!same(detail.order.maker, maker) || !same(orderDigest(detail.order), detail.orderHash))) throw Error('ORDER_HASH_MISMATCH');
      const data = encodeFunctionData({ abi: limitAbi as Abi, functionName: detail ? 'cancelOrder' : 'cancelAllOrders', args: detail ? [detail.order] : [] });
      return send(maker, LIMIT_CONTRACT, data);
    },
    reportCancel(transactionHash: Hex, orderHash?: Hex) { return api<{ recorded: true; final: false }>('/cancellation-reports', 'POST', { transactionHash, ...(orderHash ? { orderHash } : {}) }); },
  };
}
