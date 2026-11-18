import { useEffect, useRef, useState } from 'preact/hooks';
import type { Address, Hex } from 'viem';
import { t } from '../../../../shared/i18n';
import { unitsToDecimal } from '../../../../shared/amount';
import { Button } from '../../../../shared/components/Button';
import { BaseDialog } from '../../../../shared/components/BaseDialog';
import { SelectControl } from '../../../../shared/components/SelectControl';
import { getBlockExplorerTxUrl } from '../../config/chains';
import { resolveTokenMetadataBatch } from '../../domains/tokens/token-metadata';
import type { Token } from '../../domains/trading/types';
import { displayLimitPrice } from '../../domains/limit-orders/model';
import { ApiError, type OrderView } from '../../domains/limit-orders/client';
import { businessLabels, errorText, type LimitClient } from '../../domains/limit-orders/workflow';

const reasons: Record<string, () => string> = {
  PRICE_NOT_MET: () => t('Target price not reached'), INSUFFICIENT_BALANCE: () => t('Insufficient balance'),
  INSUFFICIENT_ALLOWANCE: () => t('Insufficient allowance'), NO_ROUTE: () => t('No executable route'),
  BROADCAST_DISABLED: () => t('Automatic execution unavailable'), CONTRACT_PAUSED: () => t('Execution paused'),
  REORG_RECONCILING: () => t('Checking chain confirmation'), CANCELLATION_UNCONFIRMED: () => t('Cancellation pending'),
};
const reasonLabel = (reason: string) => reasons[reason]?.() ?? reason;

type OrderRow = Omit<OrderView, 'transactions' | 'settlement'>;
type Cancellation = { hash: Hex; orderHash?: Hex };
const reports = new Map<string, Cancellation>();

export function LimitOrders({ client, maker, tokens, revision, unauthorized }: {
  client: LimitClient; maker: Address; tokens: Token[]; revision: number; unauthorized: () => void;
}) {
  const [filter, setFilter] = useState<OrderView['status'] | ''>('');
  const [pages, setPages] = useState(['0']);
  const [next, setNext] = useState('');
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [expanded, setExpanded] = useState<Hex>();
  const [detail, setDetail] = useState<OrderView>();
  const [metadata, setMetadata] = useState<Record<string, Token>>({});
  const [cancel, setCancel] = useState<OrderView | 'all'>();
  const [busy, setBusy] = useState(false), locked = useRef(false);
  const [error, setError] = useState(''), [actionError, setActionError] = useState('');
  const [refresh, setRefresh] = useState(0), [loading, setLoading] = useState(true);
  const owner = maker.toLowerCase();
  const [report, setReport] = useState(reports.get(owner));
  const [pendingHash, setPendingHash] = useState<Hex>();
  const cursor = pages[pages.length - 1];
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let live = true, running = false, nextList = 0, retryAt = 0;
    setLoading(true); setError(''); setDetail(undefined);
    const run = async () => {
      if (running || document.hidden || Date.now() < retryAt) return;
      running = true;
      try {
        if (Date.now() >= nextList) {
          const result = await client.list(cursor, 5, filter || undefined);
          if (!live) return;
          if (result.items.some((r) => r.order.maker.toLowerCase() !== owner)) throw Error('MAKER_MISMATCH');
          setRows(result.items); setNext(result.nextCursor); setLoading(false);
          nextList = Date.now() + 15000;
          const addresses = result.items.flatMap((r) => [r.order.tokenIn, r.order.tokenOut]);
          const resolved = await resolveTokenMetadataBatch(56, addresses, { knownTokens: tokens });
          if (live) setMetadata(resolved);
        }
        if (live && expanded) {
          const row = await client.detail(expanded);
          if (row.order.maker.toLowerCase() !== owner || row.orderHash !== expanded) throw Error('ORDER_HASH_MISMATCH');
          if (live) { setDetail(row); setRows((rs) => rs.map((r) => r.orderHash === expanded ? row : r)); }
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
  }, [client, cursor, filter, expanded, revision, refresh, owner, tokens, unauthorized]);
  const sendCancel = async () => {
    if (locked.current || (!cancel && !report)) return;
    locked.current = true; setBusy(true); setActionError('');
    try {
      let item = report;
      if (!item && cancel) {
        const order = cancel === 'all' ? undefined : cancel;
        const hash = await client.cancel(maker, order);
        item = { hash, orderHash: order?.orderHash };
        reports.set(owner, item);
        if (alive.current) { setReport(item); setCancel(undefined); setPendingHash(hash); }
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
  const amount = (value: string, address: Address) => {
    const token = metadata[address.toLowerCase()] ?? tokens.find((tok) => tok.address.toLowerCase() === address.toLowerCase());
    return token ? unitsToDecimal(value, token.decimals) + ' ' + token.symbol : value + ' ' + t('base units') + ' · ' + address;
  };
  const hashLink = (hash: Hex) => <a href={getBlockExplorerTxUrl(56, hash)} target="_blank" rel="noreferrer">{hash}</a>;
  const changePage = (newPages: string[]) => { setPages(newPages); setExpanded(undefined); setRows([]); setNext(''); };
  return <section class="limit-orders" aria-label={t('My orders')}>
    <div class="limit-row"><h3>{t('My orders')}</h3><Button disabled={busy || !!report} onClick={() => setCancel('all')}>{t('Cancel all orders')}</Button></div>
    <SelectControl ariaLabel={t('Order status')} value={filter}
      options={[{ value: '', label: t('All orders') }, ...Object.entries(businessLabels).map(([value, name]) => ({ value, label: name() }))]}
      onChange={(v) => { setFilter(v as typeof filter); changePage(['0']); }} />
    {error && <p role="alert">{error} <button onClick={() => setRefresh((r) => r + 1)}>{t('Retry')}</button></p>}
    {actionError && <p role="alert">{actionError}</p>}
    {pendingHash && <p class="limit-note">{t('Cancellation transaction submitted')} {hashLink(pendingHash)}</p>}
    {report && <Button disabled={busy} onClick={() => void sendCancel()}>{t('Retry cancellation report')}</Button>}
    <div class="limit-orders-list" aria-busy={loading}>
      {!rows.length && !error && <p>{loading ? t('Loading') : t('No orders')}</p>}
      {rows.map((row) => {
        const input = metadata[row.order.tokenIn.toLowerCase()], output = metadata[row.order.tokenOut.toLowerCase()];
        const target = input && output && displayLimitPrice(BigInt(row.order.amountIn), BigInt(row.order.minAmountOut), input, output);
        const shown = expanded === row.orderHash;
        const full = shown && detail?.orderHash === row.orderHash ? detail : undefined;
        return <article class="limit-order" key={row.orderHash}>
          <div class="limit-row limit-order-heading"><strong>{amount(row.order.amountIn, row.order.tokenIn)} → {amount(row.order.minAmountOut, row.order.tokenOut)}</strong>
            <span class={`limit-status limit-status-${row.status.toLowerCase()}`}>{businessLabels[row.status]?.() ?? row.status}</span></div>
          <button aria-expanded={shown} onClick={() => { setDetail(undefined); setExpanded(shown ? undefined : row.orderHash); }}>{t('Order details')}</button>
          {shown && <div><p>{t('Order ID')} · {row.orderHash}</p><p>{t('Expiry')} · {new Date(Number(row.order.expiresAt) * 1000).toLocaleString()}</p>
            {target && <p>{t('Minimum received')} · {target} {output.symbol} / {input.symbol}</p>}
            {row.reason && <p>{reasonLabel(row.reason)}</p>}
            {row.chainStatus === 4 && <p>{t('Invalidated by cancel all')}</p>}
            {row.status === 'FILLED' && (full?.settlement?.outputReceived && full.settlement.inputDebited
              ? <p>{t('Actual payment')} · {amount(full.settlement.inputDebited, row.order.tokenIn)}<br/>
                {t('Net received')} · {amount(full.settlement.outputReceived, row.order.tokenOut)}</p> : <p>{t('Waiting for settlement')}</p>)}
            {full?.transactions?.map((tx) => <p key={tx.hash}>{hashLink(tx.hash)}</p>)}
            {full && ['WAITING', 'EXECUTING', 'AUTO_PAUSED'].includes(full.status) &&
              <Button disabled={busy || !!report} onClick={() => setCancel(full)}>{t('Cancel limit order')}</Button>}
          </div>}
        </article>;
      })}
    </div>
    <div class="limit-row"><Button disabled={pages.length === 1} onClick={() => changePage(pages.slice(0, -1))}>{t('Previous')}</Button>
      <Button disabled={!next} onClick={() => changePage([...pages, next])}>{t('Next')}</Button></div>
    {cancel && <BaseDialog open mobileHeight="compact" title={cancel === 'all' ? t('Cancel all orders') : t('Cancel limit order')}
      onClose={() => { if (!busy) setCancel(undefined); }} closeDisabled={busy}>
      <p>{cancel === 'all' ? t('Invalidate all open orders for this wallet on BSC?') : cancel.orderHash}</p>
      {actionError && <p role="alert">{actionError}</p>}
      <Button variant="danger" block loading={busy} disabled={busy} onClick={() => void sendCancel()}>{t('Confirm cancellation')}</Button>
    </BaseDialog>}
  </section>;
}
