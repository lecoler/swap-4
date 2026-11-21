import { expect, it } from 'vitest';
import type { Hex } from 'viem';
import { firstOrderPage, readOrderPage, type OrderGroup, type OrderRow } from '../../src/ecosystems/evm/domains/limit-orders/order-pages';
import type { LimitClient } from '../../src/ecosystems/evm/domains/limit-orders/workflow';

it('paginates each group across interleaved single-status cursors without dropping partially consumed pages', async () => {
  const owner = '0x1111111111111111111111111111111111111111';
  const statuses: OrderRow['status'][] = ['WAITING', 'FILLED', 'CANCELLED', 'EXECUTING', 'WAITING', 'EXPIRED', 'CANCEL_PENDING', 'AUTO_PAUSED'];
  const orders: OrderRow[] = Array.from({ length: 56 }, (_, i) => ({
    orderHash: ('0x' + i.toString(16).padStart(64, '0')) as Hex, status: statuses[i % statuses.length],
    order: { maker: owner, tokenIn: owner, tokenOut: owner, amountIn: '1', minAmountOut: '1',
      createdAt: String(1000 - i), expiresAt: '2000', salt: String(i), nonce: '0' },
    chainStatus: 0, reason: null, updatedAt: 0, lastServerCheckedAt: 0,
  }));
  const list: LimitClient['list'] = async (cursor = '0', limit = 20, status) => {
    const offset = Number(cursor), source = orders.filter((row) => row.status === status);
    return { items: source.slice(offset, offset + limit), nextCursor: offset + limit < source.length ? String(offset + limit) : '' };
  };
  for (const group of ['active', 'completed', 'cancelled'] as OrderGroup[]) {
    let page = firstOrderPage(group);
    const expected = orders.filter((order) => page.some((p) => p.status === order.status));
    for (let offset = 0; offset < expected.length; offset += 5) {
      const result = await readOrderPage(list, owner, page);
      expect(result.rows).toEqual(expected.slice(offset, offset + 5));
      page = result.next;
    }
    expect(page).toEqual([]);
  }
  await expect(readOrderPage(list, 'another-wallet', firstOrderPage('active'))).rejects.toThrow('MAKER_MISMATCH');
});
