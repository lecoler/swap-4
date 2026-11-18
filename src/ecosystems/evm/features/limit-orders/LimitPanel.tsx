import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../../../../shared/i18n';
import { Button } from '../../../../shared/components/Button';
import { createClient, LIMIT_CONTRACT } from '../../domains/limit-orders/client';
import type { Token } from '../../domains/trading/types';
import type { WalletState } from '../../domains/wallet/wallet-types';
import { sendTxPayload } from '../../domains/wallet/transactions';
import { switchWalletChain } from '../../domains/wallet/eip1193';
import { errorText } from '../../domains/limit-orders/workflow';
import { LimitOrderForm, type PairProps } from './LimitOrderForm';
import { LimitOrders } from './LimitOrders';
import './limit-orders.css';

interface Status { chainId: number; ready: boolean; apiReady: boolean; executionReady: boolean; broadcastEnabled: boolean }

export function LimitPanel(props: PairProps & {
  wallet?: WalletState; tokens: Token[]; connectWallet: () => Promise<WalletState>;
  onWalletChange: (wallet: WalletState) => void; onBusy: (busy: boolean) => void;
}) {
  const { wallet } = props;
  const live = useRef(true);
  useLayoutEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const client = useMemo(() => wallet?.chainId === 56 ? createClient(wallet.provider,
    (to, data, check) => sendTxPayload(wallet, { to, data, value: '0' }, { onWalletRequest: check }),
    () => live.current) : undefined, [wallet?.provider, wallet?.chainId, wallet?.account]);
  const [expiresAt, setExpiresAt] = useState(0);
  const [status, setStatus] = useState<Status>();
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const loggedIn = expiresAt > Date.now() / 1000;
  const unauthorized = useCallback(() => { setExpiresAt(0); setNotice(t('Sign in with wallet')); }, []);
  useEffect(() => {
    if (!expiresAt) return;
    const timer = window.setTimeout(() => { client?.clearSession(); unauthorized(); }, Math.max(0, expiresAt * 1000 - Date.now()));
    return () => clearTimeout(timer);
  }, [client, expiresAt, unauthorized]);
  useEffect(() => {
    let valid = true, checked = false, inFlight = false;
    const controller = new AbortController();
    const read = async (path: string) => {
      const response = await fetch('/api/v1/' + path, { credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal });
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
    if (live.current) { setExpiresAt(session.expiresAt); setNotice(''); }
  };
  return <div class="limit-panel">
    <LimitOrderForm {...props} key={props.tokenIn?.address + '/' + props.tokenOut?.address}
      client={client} loggedIn={loggedIn} ready={status?.apiReady === true} onLogin={login}
      onUnauthorized={unauthorized} onAccepted={() => { setRevision((r) => r + 1); setNotice(t('Order accepted')); }} />
    <div class="limit-row"><p class="limit-note" role="status">{!status?.apiReady ? t('Order service unavailable.')
      : status.ready && status.executionReady && status.broadcastEnabled ? t('Automatic execution enabled') : t('Automatic execution unavailable')}</p>
      {loggedIn && client && <Button onClick={() => { void client.logout().catch((e) => setNotice(errorText(e))).finally(() => setExpiresAt(0)); }}>{t('Sign out')}</Button>}</div>
    {notice && <p role="status">{notice}</p>}
    {loggedIn && wallet && client && <LimitOrders client={client} maker={wallet.account} tokens={props.tokens} revision={revision} unauthorized={unauthorized} />}
  </div>;
}
