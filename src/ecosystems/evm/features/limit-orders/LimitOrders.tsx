import { useEffect, useRef, useState } from 'preact/hooks';
import type { Address, Hex } from 'viem';
import { t } from '../../../../shared/i18n';
import { Button } from '../../../../shared/components/Button';
import { BaseDialog } from '../../../../shared/components/BaseDialog';
import { notifyTxSubmitted } from '../../domains/tx/tx-notifications';
import { resolveTokenMetadataBatch } from '../../domains/tokens/token-metadata';
import type { Token } from '../../domains/trading/types';
import { ApiError, type OrderView } from '../../domains/limit-orders/client';
import { errorText, type LimitClient } from '../../domains/limit-orders/workflow';
import { firstOrderPage, orderInGroup, readOrderPage, type OrderGroup, type OrderPage, type OrderRow } from '../../domains/limit-orders/order-pages';
import { LimitOrderRow, OrderColumns } from './LimitOrderRow';
type Cancellation = { hash: Hex; orderHash?: Hex };
const reports = new Map<string, Cancellation>();

export function LimitOrders({ client, maker, tokens, revision, unauthorized }: {
  client?: LimitClient; maker?: Address; tokens: Token[]; revision: number; unauthorized: () => void;
}) {
  const [group, setGroup] = useState<OrderGroup>('active');
  const [history, setHistory] = useState<Record<OrderGroup, OrderPage[]>>(() => ({
    active: [firstOrderPage('active')], completed: [firstOrderPage('completed')], cancelled: [firstOrderPage('cancelled')],
  }));
  const pages = history[group];
  const [next, setNext] = useState<OrderPage>([]);
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [expanded, setExpanded] = useState<Hex>();
  const [detail, setDetail] = useState<OrderView>();
  const [metadata, setMetadata] = useState<Record<string, Token>>({});
  const [cancel, setCancel] = useState<OrderView | 'all'>();
  const [busy, setBusy] = useState(false), locked = useRef(false);
  const [error, setError] = useState(''), [actionError, setActionError] = useState('');
  const [refresh, setRefresh] = useState(0), [loading, setLoading] = useState(true);
  const owner = maker?.toLowerCase();
  const [report, setReport] = useState(owner ? reports.get(owner) : undefined);
  const page = pages[pages.length - 1];
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!client || !owner) return;
    let live = true, running = false, nextList = 0, retryAt = 0;
    setLoading(true); setError(''); setDetail(undefined);
    const run = async () => {
      if (running || document.hidden || Date.now() < retryAt) return;
      running = true;
      try {
        if (Date.now() >= nextList) {
          const result = await readOrderPage(client.list, owner, page);
          if (!live) return;
          setRows(result.rows); setNext(result.next); setLoading(false);
          nextList = Date.now() + 15000;
          const addresses = result.rows.flatMap((r) => [r.order.tokenIn, r.order.tokenOut]);
          const resolved = await resolveTokenMetadataBatch(56, addresses, { knownTokens: tokens });
          if (live) setMetadata(resolved);
        }
        if (live && expanded) {
          const row = await client.detail(expanded);
          if (row.order.maker.toLowerCase() !== owner || row.orderHash !== expanded) throw Error('ORDER_HASH_MISMATCH');
          if (live) {
            setDetail(row);
            if (orderInGroup(row.status, group)) {
              setRows((rs) => rs.map((r) => r.orderHash === expanded ? row : r));
            } else {
              setRows((rs) => rs.filter((r) => r.orderHash !== expanded));
              setExpanded(undefined);
            }
          }
        }
        if (live) setError('');
      } catch (e) {
        if (live) {
          if (e instanceof ApiError && e.status === 401) unauthorized();
          if (e instanceof ApiError && e.status === 429) retryAt = Date.now() + (Number(e.retryAfter) || 15) * 1000;
          setError(errorText(e)); setLoading(false);
        }
      } finally { running = false; }
    };
    void run(); const timer = window.setInterval(run, 5000);
    document.addEventListener('visibilitychange', run);
    return () => { live = false; clearInterval(timer); document.removeEventListener('visibilitychange', run); };
  }, [client, page, group, expanded, revision, refresh, owner, tokens, unauthorized]);
  const sendCancel = async () => {
    if (!client || !maker || !owner || locked.current || (!cancel && !report)) return;
    locked.current = true; setBusy(true); setActionError('');
    try {
      let item = report;
      if (!item && cancel) {
        const order = cancel === 'all' ? undefined : cancel;
        const hash = await client.cancel(maker, order);
        item = { hash, orderHash: order?.orderHash };
        reports.set(owner, item);
        notifyTxSubmitted({ id: 'limit:cancel:' + hash, chainId: 56, title: t('Cancellation transaction submitted'), txHash: hash });
        if (alive.current) { setReport(item); setCancel(undefined); }
      }
      if (item) {
        await client.reportCancel(item.hash, item.orderHash);
        reports.delete(owner);
        if (alive.current) { setReport(undefined); setRefresh((r) => r + 1); }
      }
    } catch (e) {
      if (alive.current) {
        if (e instanceof ApiError && e.status === 401) unauthorized();
        setActionError(errorText(e));
      }
    } finally { locked.current = false; if (alive.current) setBusy(false); }
  };
  const token = (address: Address) => metadata[address.toLowerCase()] ?? tokens.find((tok) => tok.address.toLowerCase() === address.toLowerCase());
  const clearPage = () => { setExpanded(undefined); setDetail(undefined); setRows([]); setNext([]); setError(''); setLoading(true); };
  const changePage = (newPages: OrderPage[]) => { clearPage(); setHistory((old) => ({ ...old, [group]: newPages })); };
  const labels = { active: t('In progress'), completed: t('Completed'), cancelled: t('Cancelled') };
  return <section class="limit-orders" aria-label={t('My orders')}>
    <header class="orders-heading"><h3>{t('My orders')}</h3>
      <div class="orders-tabs" role="tablist" aria-label={t('Order status')}>
        {(['active', 'completed', 'cancelled'] as const).map((key) => <button key={key} type="button" role="tab" id={'orders-tab-' + key}
          aria-selected={group === key} aria-controls="limit-orders-content"
          onClick={() => { if (key !== group) { clearPage(); setGroup(key); } }}>{labels[key]}</button>)}
      </div>
      {client && group === 'active' && rows.length > 0 && <Button size="sm" className="orders-cancel-all"
        disabled={busy || !!report} onClick={() => setCancel('all')}>{t('Cancel all orders')}</Button>}
    </header>
    <div class="limit-orders-list" role="tabpanel" id="limit-orders-content" aria-labelledby={'orders-tab-' + group} aria-busy={!!client && loading}>
      <OrderColumns group={group} />
      {!client ? <p class="orders-empty">{t('Sign in to view your orders.')}</p>
        : !rows.length && !error && <p class="orders-empty">{loading ? t('Loading') : t('No orders')}</p>}
      {rows.map((row) => <LimitOrderRow key={row.orderHash} row={row} detail={detail?.orderHash === row.orderHash ? detail : undefined}
        input={token(row.order.tokenIn)} output={token(row.order.tokenOut)} expanded={expanded === row.orderHash}
        onToggle={() => { setDetail(undefined); setExpanded(expanded === row.orderHash ? undefined : row.orderHash); }}
        cancelDisabled={busy || !!report} onCancel={setCancel} />)}
    </div>
    {client && (next.length > 0 || pages.length > 1) && <footer class="orders-pagination">
      <Button size="sm" disabled={loading || pages.length === 1} onClick={() => changePage(pages.slice(0, -1))}>{t('Previous')}</Button>
      <Button size="sm" disabled={loading || !next.length} onClick={() => changePage([...pages, next])}>{t('Next')}</Button>
    </footer>}
    {error && <p role="alert">{error} <button onClick={() => setRefresh((r) => r + 1)}>{t('Retry')}</button></p>}
    {actionError && report && !cancel && <p role="alert">{actionError}</p>}
    {report && <Button disabled={busy} onClick={() => void sendCancel()}>{t('Retry cancellation report')}</Button>}
    {cancel && <BaseDialog open mobileHeight="compact" title={cancel === 'all' ? t('Cancel all orders') : t('Cancel limit order')}
      onClose={() => { if (!busy) { setCancel(undefined); setActionError(''); } }} closeDisabled={busy}>
      <p>{cancel === 'all' ? t('Invalidate all open orders for this wallet on BSC?') : cancel.orderHash}</p>
      {actionError && <p role="alert">{actionError}</p>}
      <Button variant="danger" block loading={busy} disabled={busy} onClick={() => void sendCancel()}>{t('Confirm cancellation')}</Button>
    </BaseDialog>}
  </section>;
}
