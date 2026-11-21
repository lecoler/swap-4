import type { Address } from 'viem';
import { useMemo } from 'preact/hooks';
import { t } from '../../../../shared/i18n';
import { unitsToDecimal } from '../../../../shared/amount';
import { formatDisplayNumber } from '../../../../shared/format/number';
import { Button } from '../../../../shared/components/Button';
import { CopyIconButton } from '../../../../shared/components/CopyIconButton';
import { ExplorerIcon } from '../../../../shared/components/ExplorerIcon';
import { compactTxId } from '../../../../shared/tx/format';
import { TokenAvatar } from '../../components/TokenAvatar';
import { getBlockExplorerTxUrl } from '../../config/chains';
import { compactAddress } from '../../domains/tokens/address-format';
import type { Token } from '../../domains/trading/types';
import type { OrderView } from '../../domains/limit-orders/client';
import limitOrderAbi from '../../domains/limit-orders/abi/MuskLimitOrder.frontend.json';
import { orderInGroup, type OrderGroup, type OrderRow } from '../../domains/limit-orders/order-pages';
import { displayLimitPrice } from '../../domains/limit-orders/model';
import { readOrderTargetPrice } from '../../domains/limit-orders/target-price';
import { businessLabels } from '../../domains/limit-orders/workflow';

const reasons: Record<string, () => string> = {
  PRICE_NOT_MET: () => t('Target price not reached'), INSUFFICIENT_BALANCE: () => t('Insufficient balance'),
  INSUFFICIENT_ALLOWANCE: () => t('Insufficient allowance'), NO_ROUTE: () => t('No executable route'),
  BROADCAST_DISABLED: () => t('Automatic execution unavailable'), CONTRACT_PAUSED: () => t('Execution paused'),
  REORG_RECONCILING: () => t('Checking chain confirmation'), CANCELLATION_UNCONFIRMED: () => t('Cancellation pending'),
};

const executionBlockers = new Set([
  'INSUFFICIENT_ALLOWANCE', 'INSUFFICIENT_BALANCE', 'NO_ROUTE', 'BROADCAST_DISABLED',
  'CONTRACT_PAUSED', 'GAS_PRICE_BUDGET', 'GAS_COST_BUDGET',
  ...limitOrderAbi.filter((item) => item.type === 'error').map((item) => item.name),
]);

export function OrderColumns({ group }: { group: OrderGroup }) {
  const end = group === 'active' ? t('Expires at') : t('Updated at');
  return <div class="order-grid order-columns">
    <span class="order-pay">{t('Pay')}<span class="order-mobile">{t('Min. receive')}</span></span>
    <span class="order-receive order-desktop">{t('Min. receive')}</span>
    <span class="order-progress">{t('Progress')}</span>
    <span class="order-created">{t('Created at')}<span class="order-mobile">{end}</span></span>
    <span class="order-time order-desktop">{end}</span>
    <span class="order-status">{t('Status')}</span>
  </div>;
}

function OrderTime({ ms, cell }: { ms: number; cell: string }) {
  const date = new Date(ms);
  if (!ms || !Number.isFinite(date.getTime())) return <span class={cell}>—</span>;
  const two = (value: number) => String(value).padStart(2, '0');
  return <time class={cell} dateTime={date.toISOString()} title={date.toLocaleString()}>
    {two(date.getMonth() + 1)}/{two(date.getDate())} {two(date.getHours())}:{two(date.getMinutes())}
  </time>;
}

function exactAmount(value: string, address: Address, token?: Token) {
  return token ? unitsToDecimal(value, token.decimals) + ' ' + token.symbol : value + ' ' + t('base units') + ' · ' + address;
}

function OrderAmount({ value, address, token, cell }: { value: string; address: Address; token?: Token; cell: string }) {
  return <span class={cell + ' order-asset'} title={exactAmount(value, address, token)}>
    {token && <TokenAvatar token={token} size="sm" showChainBadge={false} />}
    <span>{token ? formatDisplayNumber(unitsToDecimal(value, token.decimals)) + ' ' + token.symbol : compactAddress(address)}</span>
  </span>;
}

function DetailAmount({ label, value, address, token }: { label: string; value: string; address: Address; token?: Token }) {
  return <div><dt>{label}</dt><dd>
    {token && <TokenAvatar token={token} size="sm" showChainBadge={false} />}
    <span>{exactAmount(value, address, token)}</span>
  </dd></div>;
}

export function LimitOrderRow({ row, detail, input, output, expanded, onToggle, onCancel, cancelDisabled }: {
  row: OrderRow; detail?: OrderView; input?: Token; output?: Token; expanded: boolean;
  onToggle: () => void; onCancel: (order: OrderView) => void; cancelDisabled: boolean;
}) {
  const { order } = row;
  const filled = row.status === 'FILLED';
  const active = orderInGroup(row.status, 'active');
  const statusLabel = row.chainStatus === 4 ? t('Invalidated') : businessLabels[row.status]();
  const reason = row.reason ? reasons[row.reason]?.() ?? row.reason : undefined;
  const hasBlockingReason = !!row.reason && executionBlockers.has(row.reason);
  const blocked = row.status === 'AUTO_PAUSED' || (active && hasBlockingReason);
  const rate = expanded && input && output && displayLimitPrice(BigInt(order.amountIn), BigInt(order.minAmountOut), input, output);
  const target = useMemo(() => expanded ? readOrderTargetPrice(order.maker, row.orderHash) : undefined,
    [expanded, order.maker, row.orderHash]);
  const targetToken = target?.tokenSide === 'tokenIn' ? input : output;
  const settlement = detail?.settlement;
  const region = 'limit-order-' + row.orderHash;
  return <article class="limit-order">
    <button type="button" class={'order-grid order-summary' + (blocked ? ' order-blocked' : '')} onClick={onToggle} aria-expanded={expanded}
      title={blocked ? reason ?? statusLabel : undefined} aria-controls={expanded ? region : undefined}
      aria-label={t('Order details') + ' · ' + exactAmount(order.amountIn, order.tokenIn, input) + ' → ' + exactAmount(order.minAmountOut, order.tokenOut, output) + ' · ' + statusLabel + (blocked && reason ? ' · ' + reason : '')}>
      <OrderAmount cell="order-pay" value={order.amountIn} address={order.tokenIn} token={input} />
      <OrderAmount cell="order-receive" value={order.minAmountOut} address={order.tokenOut} token={output} />
      <span class={'order-progress order-percent' + (filled ? ' is-filled' : '')}><i aria-hidden="true" />{filled ? '100%' : '0%'}</span>
      <OrderTime cell="order-created" ms={Number(order.createdAt) * 1000} />
      <OrderTime cell="order-time" ms={active ? Number(order.expiresAt) * 1000 : row.updatedAt} />
      <span class={'order-status limit-status-' + row.status.toLowerCase()}>{statusLabel}</span>
    </button>
    {expanded && <div class="order-detail" id={region} role="region" aria-label={t('Order details')}>
      <dl class="order-detail-amounts">
        <DetailAmount label={t('Pay')} value={order.amountIn} address={order.tokenIn} token={input} />
        <DetailAmount label={t('Minimum received')} value={order.minAmountOut} address={order.tokenOut} token={output} />
      </dl>
      {filled && (settlement?.inputDebited && settlement.outputReceived
        ? <dl class="order-detail-amounts order-settlement">
          <DetailAmount label={t('Actual payment')} value={settlement.inputDebited} address={order.tokenIn} token={input} />
          <DetailAmount label={t('Net received')} value={settlement.outputReceived} address={order.tokenOut} token={output} />
        </dl> : <p class="order-detail-note">{t('Waiting for settlement')}</p>)}
      <dl class="order-detail-meta">
        {target && <div><dt>{t('Target price')}</dt>
          <dd>${target.usd} / {targetToken?.symbol || compactAddress(order[target.tokenSide])}</dd></div>}
        {rate && input && output && <div><dt>{t('Limit exchange rate')}</dt>
          <dd>{rate} {output.symbol} / {input.symbol}</dd></div>}
        <div><dt>{t('Expiry')}</dt><dd>{new Date(Number(order.expiresAt) * 1000).toLocaleString()}</dd></div>
        <div><dt>{t('Order ID')}</dt><dd class="order-detail-reference">
          <span title={row.orderHash}>{compactTxId(row.orderHash)}</span>
          <CopyIconButton value={row.orderHash} ariaLabel={t('Copy order ID')} />
        </dd></div>
        {!!detail?.transactions?.length && <div><dt>{t('Transaction')}</dt><dd class="order-detail-transactions">
          {detail.transactions.map((tx) => <a key={tx.hash} class="order-detail-reference" href={getBlockExplorerTxUrl(56, tx.hash)}
            target="_blank" rel="noreferrer" title={tx.hash} aria-label={t('View transaction on block explorer') + ' · ' + tx.hash}>
            {compactTxId(tx.hash)} <ExplorerIcon />
          </a>)}
        </dd></div>}
      </dl>
      {reason && <p class={hasBlockingReason ? 'order-detail-note order-blocked-reason' : 'order-detail-note'}>{reason}</p>}
      {row.chainStatus === 4 && <p class="order-detail-note">{t('Invalidated by cancel all')}</p>}
      {detail && active && row.status !== 'CANCEL_PENDING' && <div class="order-detail-actions">
        <Button size="sm" disabled={cancelDisabled} onClick={() => onCancel(detail)}>{t('Cancel limit order')}</Button>
      </div>}
    </div>}
  </article>;
}
