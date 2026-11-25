import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { t } from '../../../../shared/i18n';
import { notifyTxSubmitted } from '../../domains/tx/tx-notifications';
import { createClient, LIMIT_CONTRACT } from '../../domains/limit-orders/client';
import { limitOrderApi } from '../../domains/limit-orders/api-endpoint';
import { type LimitWalletSession, useLimitWalletSession } from '../../domains/limit-orders/wallet-session';
import type { Token } from '../../domains/trading/types';
import { BSC_WRAPPED_NATIVE_TOKEN } from '../../config/profiles/bsc/tokens';
import type { LimitDraft } from '../../domains/limit-orders/model';
import type { WalletState } from '../../domains/wallet/wallet-types';
import { sendTxPayload } from '../../domains/wallet/transactions';
import { switchWalletChain } from '../../domains/wallet/eip1193';
import { LimitOrderForm, type PairProps } from './LimitOrderForm';
import { LimitOrders } from './LimitOrders';
import './limit-orders.css';

interface Status { chainId: number; apiReady: boolean }

type PanelProps = PairProps & {
  ordersSlot?: HTMLDivElement | null;
  wallet?: WalletState; tokens: Token[]; connectWallet: () => Promise<WalletState>;
  onSelectWrappedPay: (token: Token) => void;
  onWalletChange: (wallet: WalletState) => void; onBusy: (busy: boolean) => void;
};

export function LimitPanel(props: PanelProps & { session?: LimitWalletSession }) {
  const session = useLimitWalletSession(props.wallet, props.session);
  return <WalletLimitPanel {...props} key={session.id} session={session} />;
}

function WalletLimitPanel(props: PanelProps & { session: LimitWalletSession }) {
  const { wallet } = props;
  const wrappedDraft = useRef<LimitDraft>();
  useLayoutEffect(() => { wrappedDraft.current = undefined; }, [props.tokenIn?.address, props.tokenOut?.address]);
  const live = useRef(true);
  useLayoutEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const client = useMemo(() => wallet?.chainId === 56 ? createClient(wallet.provider,
    (to, data, check) => sendTxPayload(wallet, { to, data, value: '0' }, { onWalletRequest: check }),
    () => live.current, undefined, props.session) : undefined, [props.session]);
  const [expiresAt, setExpiresAt] = useState(() => props.session.current?.expiresAt ?? 0);
  const [status, setStatus] = useState<Status>();
  const [revision, setRevision] = useState(0);
  const loggedIn = expiresAt > Date.now() / 1000;
  const syncSession = useCallback(() => setExpiresAt(props.session.current?.expiresAt ?? 0), [props.session]);
  useEffect(syncSession, [syncSession]);
  useEffect(() => {
    if (!expiresAt) return;
    const timer = window.setTimeout(syncSession, Math.max(0, Math.ceil(expiresAt * 1000 - Date.now())));
    return () => clearTimeout(timer);
  }, [expiresAt, syncSession]);
  useEffect(() => {
    let valid = true, checked = false, inFlight = false;
    const controller = new AbortController();
    const read = async (path: string) => {
      const response = await fetch(limitOrderApi('/' + path), { credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal });
      if (!response.ok) throw Error('SERVICE_UNAVAILABLE');
      return response.json();
    };
    const poll = async () => {
      if (document.hidden || inFlight) return;
      inFlight = true;
      try {
        if (!checked) {
          const config = await read('config');
          if (config.chainId !== 56 || config.contract?.toLowerCase() !== LIMIT_CONTRACT) throw Error('WRONG_DEPLOYMENT');
          checked = true;
        }
        const result: Status = await read('status');
        if (result.chainId !== 56) throw Error('WRONG_DEPLOYMENT');
        if (valid) setStatus(result);
      } catch { if (valid) setStatus(undefined); } finally { inFlight = false; }
    };
    void poll(); const timer = window.setInterval(poll, 15000);
    document.addEventListener('visibilitychange', poll);
    return () => { valid = false; controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', poll); client?.dispose(); };
  }, [client]);
  const login = async () => {
    if (!wallet) { const next = await props.connectWallet(); props.onWalletChange(next); return; }
    if (wallet.chainId !== 56) { await switchWalletChain(wallet.provider, 56); props.onWalletChange({ ...wallet, chainId: 56 }); return; }
    if (!client || !status?.apiReady) throw Error('SERVICE_UNAVAILABLE');
    const session = await client.login(wallet.account);
    if (live.current) setExpiresAt(session.expiresAt);
  };
  const orders = <LimitOrders key={loggedIn ? wallet?.account : 'guest'} client={loggedIn ? client : undefined}
    maker={wallet?.account} tokens={props.tokens} revision={revision} unauthorized={syncSession} />;
  return <div class="limit-panel">
    <LimitOrderForm {...props} key={props.tokenIn?.address + '/' + props.tokenOut?.address}
      initialDraft={props.tokenIn?.address === BSC_WRAPPED_NATIVE_TOKEN.address ? wrappedDraft.current : undefined}
      onWrapped={(draft) => { wrappedDraft.current = draft; props.onSelectWrappedPay(BSC_WRAPPED_NATIVE_TOKEN); }}
      client={client} loggedIn={loggedIn} ready={status?.apiReady === true} onLogin={login}
      onUnauthorized={syncSession} onAccepted={(hash) => {
        notifyTxSubmitted({ id: 'limit:order:' + hash, chainId: 56, title: t('Order accepted') });
        setRevision((r) => r + 1);
      }} />
    {props.ordersSlot ? createPortal(orders, props.ordersSlot) : orders}
  </div>;
}
