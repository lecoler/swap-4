import type { Hex } from 'viem';
import type { OrderView } from './client';
import type { LimitClient } from './workflow';

export type OrderRow = Omit<OrderView, 'transactions' | 'settlement'>;
export type OrderGroup = 'active' | 'completed' | 'cancelled';
const statuses: Record<OrderGroup, OrderView['status'][]> = {
  active: ['WAITING', 'EXECUTING', 'CANCEL_PENDING', 'AUTO_PAUSED'],
  completed: ['FILLED'],
  cancelled: ['CANCELLED', 'EXPIRED'],
};
const pageSize = 5;

// Each status has its own opaque API cursor. A UI page may use only part of
// an API page, so remember which rows of that page have already been shown.
type Position = { status: OrderView['status']; cursor: string; shown: Hex[] };
export type OrderPage = Position[];
export function orderInGroup(status: OrderView['status'], group: OrderGroup) {
  return statuses[group].includes(status);
}
export function firstOrderPage(group: OrderGroup): OrderPage {
  return statuses[group].map((status) => ({ status, cursor: '0', shown: [] }));
}

async function readStatus(list: LimitClient['list'], owner: string, start: Position) {
  const entries: { row: OrderRow; after?: Position }[] = [];
  let { cursor, shown } = start;
  while (cursor && entries.length < pageSize) {
    const { items, nextCursor } = await list(cursor, pageSize, start.status);
    if (items.some((row) => row.order.maker.toLowerCase() !== owner)) throw Error('MAKER_MISMATCH');
    const remaining = items.filter((row) => row.status === start.status && !shown.includes(row.orderHash));
    for (const [index, row] of remaining.entries()) {
      shown = [...shown, row.orderHash];
      const after = index < remaining.length - 1 ? { ...start, cursor, shown }
        : nextCursor ? { ...start, cursor: nextCursor, shown: [] } : undefined;
      entries.push({ row, after });
    }
    cursor = nextCursor;
    shown = [];
  }
  return entries;
}

export async function readOrderPage(list: LimitClient['list'], owner: string, page: OrderPage) {
  const streams = await Promise.all(page.map(async (position) => ({
    position, entries: await readStatus(list, owner, position),
  })));
  const rows: OrderRow[] = [];
  const next = new Map(streams.filter((s) => s.entries.length).map((s) => [s.position.status, s.position]));
  while (rows.length < pageSize) {
    // Preserve backend ordering within each status and merge the newest heads first.
    const source = streams.filter((s) => s.entries.length).sort((a, b) =>
      Number(b.entries[0].row.order.createdAt) - Number(a.entries[0].row.order.createdAt))[0];
    if (!source) break;
    const { row, after } = source.entries.shift()!;
    if (after) next.set(source.position.status, after);
    else next.delete(source.position.status);
    if (!rows.some((item) => item.orderHash === row.orderHash)) rows.push(row);
  }
  return { rows, next: [...next.values()] };
}
