import { useLayoutEffect, useMemo } from 'preact/hooks';
import type { WalletState } from '../wallet/wallet-types';
import { limitOrderApi } from './api-endpoint';

type Credentials = { token: string; expiresAt: number };
type CachedSession = Credentials & { owner: string };
const cacheKey = 'w.bscLimitSession.v1';
let nextSessionId = 0;

function validCredentials(value: Credentials | null | undefined): boolean {
  return typeof value?.token === 'string' && value.token.length > 0
    && Number.isFinite(value.expiresAt) && value.expiresAt > Date.now() / 1000;
}

function writeCache(entry?: CachedSession) {
  try {
    if (entry) window.sessionStorage.setItem(cacheKey, JSON.stringify(entry));
    else window.sessionStorage.removeItem(cacheKey);
  } catch {
    // 部分钱包浏览器限制标签页存储，当前页面仍可使用内存会话。
  }
}

function readCache(): CachedSession | undefined {
  try {
    const raw = window.sessionStorage.getItem(cacheKey);
    if (raw === null) return;
    const entry = JSON.parse(raw);
    if (typeof entry?.owner === 'string' && validCredentials(entry)) return entry;
  } catch {
    // 损坏或不可访问的记录不能用于恢复登录。
  }
  writeCache();
}

export function discardCachedLimitSession(cached = readCache()) {
  if (cached) {
    writeCache();
    void revokeLimitSession(cached.token);
  }
}

export async function revokeLimitSession(token: string, base?: string) {
  try {
    const response = await fetch(limitOrderApi('/auth/session', base), {
      method: 'DELETE', headers: { Authorization: 'Bearer ' + token },
      credentials: 'omit', redirect: 'error', cache: 'no-store', keepalive: true,
    });
    if (!response.ok && response.status !== 401) throw Error();
  } catch {
    console.warn('BSC limit order session revocation could not be confirmed.');
  }
}

export class LimitWalletSession {
  readonly id = ++nextSessionId;
  closed = false;
  private credentials?: Credentials;

  constructor(private readonly base?: string, private readonly owner?: string) {}

  restore() {
    if (!this.owner) return;
    const cached = readCache();
    if (!cached) return;
    if (cached.owner === this.owner) this.credentials = cached;
    else discardCachedLimitSession(cached);
  }

  get current() {
    if (this.credentials && this.credentials.expiresAt * 1000 <= Date.now()) this.clear();
    return this.credentials;
  }

  accept(credentials: Credentials) {
    if (!validCredentials(credentials)) throw Error('INVALID_SESSION');
    const previous = this.current;
    this.credentials = credentials;
    if (this.owner) writeCache({ ...credentials, owner: this.owner });
    if (previous && previous.token !== credentials.token) void revokeLimitSession(previous.token, this.base);
  }
  clear() {
    if (this.owner && this.credentials) writeCache();
    this.credentials = undefined;
  }

  close() {
    const previous = this.current;
    this.closed = true;
    this.clear();
    if (previous) void revokeLimitSession(previous.token, this.base);
  }
}

export function useLimitWalletSession(wallet?: WalletState, inherited?: LimitWalletSession) {
  const owner = wallet && [wallet.chainId, wallet.walletId, wallet.account.toLowerCase()].join(':');
  const session = useMemo(() => inherited ?? new LimitWalletSession(undefined, owner), [inherited, wallet?.provider, owner]);
  useLayoutEffect(() => {
    if (inherited) return;
    // 切换钱包时先执行旧实例的清理，再决定新实例能否恢复标签页会话。
    session.restore();
    return () => session.close();
  }, [inherited, session]);
  return session;
}
