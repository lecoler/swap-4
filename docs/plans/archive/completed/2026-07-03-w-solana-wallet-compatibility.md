# W Solana Wallet Compatibility Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 让 4.0 的 Solana Swap 在不引入新钱包 UI/adapter 依赖的前提下，覆盖 3.0 已配置的 Solflare、Phantom、TokenPocket、Trust Wallet、Coinbase Wallet、Bitget，并保留 4.0 现有 Backpack 与 generic injected 支持。

**2026-07-03 补充：** 后续已按各钱包最新官方文档复核 provider 识别，当前实现以 Wallet Standard/provider `name` 优先，TokenPocket 使用 `name: "TokenPocket"` / `"TP Wallet"` 优先于 Phantom-compatible flag；最新依据和 logo 来源见 `docs/solana-wallet-provider-compatibility.md`。

**Architecture:** 继续使用 4.0 当前 `src/ecosystems/solana/domains/wallet.ts` 的轻量注入 provider 抽象，而不是迁移 3.0 的 `@jup-ag/wallet-adapter` / `@solana/wallet-adapter-wallets`。新增一个显式 Solana wallet provider registry，集中描述 namespace、flag、label、priority、icon 和 public key 兼容逻辑；App 层网络探测只做只读注入检测，不连接、不请求账户，继续遵守首屏 runtime 边界。

**Tech Stack:** Preact、TypeScript、Vite、Vitest、Playwright、`@solana/web3.js`、现有 shared wallet dialog / Solana runtime。

---

## Context

3.0 项目 `D:\items\.tmp\musk-swap3.0\apps\web` 的 Solana 钱包入口在 `src/components/Solana/WalletProvider.tsx`，配置了：

- `SolflareWalletAdapter`
- `PhantomWalletAdapter`
- `TokenPocketWalletAdapter`
- `TrustWalletAdapter`
- `CoinbaseWalletAdapter`
- `BitgetWalletAdapter`

4.0 当前 `D:\items\swap-4` 的 Solana 钱包入口在 `src/ecosystems/solana/domains/wallet.ts`，只覆盖：

- `Phantom`
- `Backpack`
- `Solflare`
- `injected` / `window.solana`

需要补齐 3.0 的 `TokenPocket`、`Trust Wallet`、`Coinbase Wallet`、`Bitget`，同时不破坏当前 `Backpack` 支持。

## Constraints

- 不新增 `@jup-ag/wallet-adapter`、`@solana/wallet-adapter-wallets`、`@solana/wallet-adapter-react-ui` 等依赖。
- 不让 Solana SDK、Solana RPC endpoint、Solana wallet runtime 静态进入 `src/app/**` 或 `App-*.js` 首屏 chunk。
- App 层 `injected-network-probe.ts` 只能检测注入对象，不调用 `connect()`，不请求账户。
- Solana runtime 中可以使用 `@solana/web3.js`，但 `Buffer` shim 仍只能由 `SolanaShellEntry` 负责。
- 交易发送继续复用现有 `sendSolanaTransaction()`，只扩展 provider 能力兼容。
- UI 复用现有 `WalletDialogView` / `WalletDetailsDialogView`，不引入第三方钱包弹窗。

## Wallet Namespace Target

| Wallet | 4.0 id | Detection | Label | Notes |
| --- | --- | --- | --- | --- |
| Solflare | `solflare` | `window.solflare` or provider `isSolflare` | `Solflare` | 3.0 已支持，4.0 已支持 |
| Phantom | `phantom` | `window.phantom?.solana` or provider `isPhantom` | `Phantom` | 3.0 已支持，4.0 已支持 |
| Backpack | `backpack` | `window.backpack` or provider `isBackpack` | `Backpack` | 4.0 现有额外支持，保留 |
| TokenPocket | `tokenpocket` | `window.solana?.isTokenPocket` | `TokenPocket` | 3.0 adapter 使用 `window.solana?.isTokenPocket` |
| Trust Wallet | `trust` | `window.trustwallet?.solana?.isTrust` | `Trust Wallet` | 3.0 adapter 使用 `window.trustwallet?.solana?.isTrust` |
| Coinbase Wallet | `coinbase` | `window.coinbaseSolana` | `Coinbase Wallet` | 3.0 adapter 使用 `window.coinbaseSolana` |
| Bitget | `bitget` | `window.bitkeep?.solana?.isBitKeep` | `Bitget` | 3.0 package 中 Bitget 由 bitkeep adapter 兼容导出 |
| Generic | `injected` | fallback `window.solana` | `Solana Wallet` | 最后兜底 |

---

### Task 1: Add Failing Unit Tests For Solana Wallet Detection

**Files:**
- Modify: `tests/unit/solana-wallet.test.ts`

**Step 1: Add test for 3.0 wallet coverage plus Backpack**

Append a test inside `describe('solana wallet runtime', () => { ... })`:

```ts
it('detects 3.0 Solana wallet adapters plus Backpack without duplicates', () => {
  const phantom: SolanaWalletProvider = { isPhantom: true };
  const solflare: SolanaWalletProvider = { isSolflare: true };
  const backpack: SolanaWalletProvider = { isBackpack: true };
  const tokenPocket = { isTokenPocket: true } as SolanaWalletProvider;
  const trust = { isTrust: true } as SolanaWalletProvider;
  const coinbase = { publicKey: { toBase58: () => WALLET_ADDRESS } } as SolanaWalletProvider;
  const bitget = { isBitKeep: true } as SolanaWalletProvider;

  const providers = detectSolanaProviders({
    solana: tokenPocket,
    phantom: { solana: phantom },
    solflare,
    backpack,
    trustwallet: { solana: trust },
    coinbaseSolana: coinbase,
    bitkeep: { solana: bitget },
  });

  expect(providers.map((provider) => provider.id)).toEqual([
    'phantom',
    'backpack',
    'solflare',
    'tokenpocket',
    'trust',
    'coinbase',
    'bitget',
  ]);
  expect(providers.map((provider) => provider.label)).toEqual([
    'Phantom',
    'Backpack',
    'Solflare',
    'TokenPocket',
    'Trust Wallet',
    'Coinbase Wallet',
    'Bitget',
  ]);
});
```

**Step 2: Add test for `toBytes()` public key compatibility**

```ts
it('connects wallets whose public key only exposes toBytes', async () => {
  const publicKey = new PublicKey(WALLET_ADDRESS);
  const providerInfo = {
    id: 'tokenpocket' as const,
    label: 'TokenPocket',
    source: 'window.solana',
    priority: 40,
    provider: {
      connect: vi.fn(async () => ({ publicKey: { toBytes: () => publicKey.toBytes() } })),
    } as SolanaWalletProvider,
  };

  const connected = await connectSolanaWallet(providerInfo);

  expect(connected.address).toBe(WALLET_ADDRESS);
  expect(connected.providerLabel).toBe('TokenPocket');
});
```

**Step 3: Add test for `off()` event cleanup compatibility**

```ts
it('supports wallet providers that expose off for listener cleanup', () => {
  const off = vi.fn();
  const provider: SolanaWalletProvider = {
    on: vi.fn(),
    off,
  } as SolanaWalletProvider;

  expect(provider.off).toBe(off);
});
```

This test only locks the type surface. The real cleanup path is exercised by TypeScript and the Solana shell effect after implementation.

**Step 4: Run test to verify it fails**

Run:

```bash
pnpm vitest run tests/unit/solana-wallet.test.ts
```

Expected before implementation:

- TypeScript/test failure because `SolanaWalletProviderInfo['id']` does not include `tokenpocket` / `trust` / `coinbase` / `bitget`.
- Detection test fails because those namespaces are not returned.
- `toBytes()` public key test fails until `publicKeyToString()` supports it.

**Step 5: Commit after Task 2 passes**

Commit together with Task 2:

```bash
git add tests/unit/solana-wallet.test.ts src/ecosystems/solana/domains/wallet.ts
git commit -m "feat: expand solana wallet provider detection"
```

---

### Task 2: Expand Solana Wallet Provider Registry

**Files:**
- Modify: `src/ecosystems/solana/domains/wallet.ts`

**Step 1: Extend provider type and wallet ids**

Add compatibility fields:

```ts
export interface SolanaWalletProvider {
  isPhantom?: boolean;
  isBackpack?: boolean;
  isSolflare?: boolean;
  isTokenPocket?: boolean;
  isTrust?: boolean;
  isBitKeep?: boolean;
  isConnected?: boolean;
  publicKey?: unknown;
  connect?: (options?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey?: unknown } | void>;
  disconnect?: () => Promise<void> | void;
  signAndSendTransaction?: (transaction: SolanaTransactionForSigning) => Promise<string | { signature?: unknown }>;
  signTransaction?: (transaction: SolanaTransactionForSigning) => Promise<SolanaTransactionForSigning>;
  on?: (event: 'connect' | 'disconnect' | 'accountChanged', listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: 'connect' | 'disconnect' | 'accountChanged', listener: (...args: unknown[]) => void) => void;
  off?: (event: 'connect' | 'disconnect' | 'accountChanged', listener: (...args: unknown[]) => void) => void;
}

export interface SolanaWalletProviderInfo {
  id: 'phantom' | 'backpack' | 'solflare' | 'tokenpocket' | 'trust' | 'coinbase' | 'bitget' | 'injected';
  label: string;
  source: string;
  provider: SolanaWalletProvider;
  priority: number;
}
```

Extend `SolanaProviderWindow`:

```ts
interface SolanaProviderWindow extends Window {
  solana?: SolanaWalletProvider;
  phantom?: { solana?: SolanaWalletProvider };
  backpack?: SolanaWalletProvider;
  solflare?: SolanaWalletProvider;
  trustwallet?: { solana?: SolanaWalletProvider };
  coinbaseSolana?: SolanaWalletProvider;
  bitkeep?: { solana?: SolanaWalletProvider };
}
```

**Step 2: Make provider classification explicit**

Update `isSolanaWalletProvider()`:

```ts
function isSolanaWalletProvider(value: unknown): value is SolanaWalletProvider {
  return isRecord(value) && Boolean(
    value.isPhantom ||
      value.isBackpack ||
      value.isSolflare ||
      value.isTokenPocket ||
      value.isTrust ||
      value.isBitKeep ||
      value.publicKey ||
      typeof value.connect === 'function' ||
      typeof value.signTransaction === 'function' ||
      typeof value.signAndSendTransaction === 'function',
  );
}
```

Update `providerId()`:

```ts
function providerId(provider: SolanaWalletProvider, fallback: SolanaWalletProviderInfo['id']): SolanaWalletProviderInfo['id'] {
  if (provider.isPhantom) return 'phantom';
  if (provider.isBackpack) return 'backpack';
  if (provider.isSolflare) return 'solflare';
  if (provider.isTokenPocket) return 'tokenpocket';
  if (provider.isTrust) return 'trust';
  if (provider.isBitKeep) return 'bitget';
  return fallback;
}
```

Update labels:

```ts
function providerLabel(id: SolanaWalletProviderInfo['id']): string {
  if (id === 'phantom') return 'Phantom';
  if (id === 'backpack') return 'Backpack';
  if (id === 'solflare') return 'Solflare';
  if (id === 'tokenpocket') return 'TokenPocket';
  if (id === 'trust') return 'Trust Wallet';
  if (id === 'coinbase') return 'Coinbase Wallet';
  if (id === 'bitget') return 'Bitget';
  return 'Solana Wallet';
}
```

Update priority:

```ts
function providerPriority(id: SolanaWalletProviderInfo['id']): number {
  if (id === 'phantom') return 10;
  if (id === 'backpack') return 20;
  if (id === 'solflare') return 30;
  if (id === 'tokenpocket') return 40;
  if (id === 'trust') return 50;
  if (id === 'coinbase') return 60;
  if (id === 'bitget') return 70;
  return 100;
}
```

**Step 3: Support public keys that expose `toBytes()` only**

Update `publicKeyToString()`:

```ts
function publicKeyToString(publicKey: unknown): string | undefined {
  if (typeof publicKey === 'string') return publicKey;
  if (isRecord(publicKey) && typeof publicKey.toBase58 === 'function') {
    const value = publicKey.toBase58();
    return typeof value === 'string' ? value : undefined;
  }
  if (isRecord(publicKey) && typeof publicKey.toBytes === 'function') {
    const bytes = publicKey.toBytes();
    if (bytes instanceof Uint8Array) return new PublicKey(bytes).toBase58();
  }
  return undefined;
}
```

**Step 4: Expand candidate detection**

Use this candidate list:

```ts
const candidates: Array<[string, unknown, SolanaWalletProviderInfo['id']]> = [
  ['phantom.solana', win.phantom?.solana, 'phantom'],
  ['backpack', win.backpack, 'backpack'],
  ['solflare', win.solflare, 'solflare'],
  ['trustwallet.solana', win.trustwallet?.solana, 'trust'],
  ['coinbaseSolana', win.coinbaseSolana, 'coinbase'],
  ['bitkeep.solana', win.bitkeep?.solana, 'bitget'],
  ['window.solana', win.solana, 'injected'],
];
```

Keep the existing `seen` dedupe by provider object. This ensures Phantom injected at both `window.phantom.solana` and `window.solana` is shown once.

**Step 5: Adjust `getSolanaProviderLabel()`**

Replace the nested source fallback logic with source/id mapping that includes the new ids:

```ts
function fallbackIdFromSource(source: string): SolanaWalletProviderInfo['id'] {
  if (source === 'phantom.solana') return 'phantom';
  if (source === 'backpack') return 'backpack';
  if (source === 'solflare') return 'solflare';
  if (source === 'trustwallet.solana') return 'trust';
  if (source === 'coinbaseSolana') return 'coinbase';
  if (source === 'bitkeep.solana') return 'bitget';
  return 'injected';
}

export function getSolanaProviderLabel(provider: SolanaWalletProvider, source = ''): string {
  return providerLabel(providerId(provider, fallbackIdFromSource(source)));
}
```

**Step 6: Run tests**

Run:

```bash
pnpm vitest run tests/unit/solana-wallet.test.ts
```

Expected: PASS.

---

### Task 3: Persist New Solana Wallet IDs

**Files:**
- Modify: `src/ecosystems/solana/domains/wallet-persistence.ts`
- Modify: `tests/unit/solana-wallet.test.ts`

**Step 1: Add persistence whitelist test**

Extend the existing persistence test:

```ts
it('stores supported Solana wallet ids and rejects unknown ids', () => {
  localStorage.clear();
  for (const id of ['phantom', 'backpack', 'solflare', 'tokenpocket', 'trust', 'coinbase', 'bitget', 'injected'] as const) {
    storeSolanaWalletId(id);
    expect(getStoredSolanaWalletId()).toBe(id);
  }
  localStorage.setItem('w:solana:last-wallet-id', 'unknown');
  expect(getStoredSolanaWalletId()).toBeUndefined();
});
```

Remove or replace the narrower existing `stores the selected Solana wallet id` test to avoid duplicate intent.

**Step 2: Implement whitelist helper**

Update `wallet-persistence.ts`:

```ts
const SUPPORTED_SOLANA_WALLET_IDS = new Set<SolanaWalletProviderInfo['id']>([
  'phantom',
  'backpack',
  'solflare',
  'tokenpocket',
  'trust',
  'coinbase',
  'bitget',
  'injected',
]);

export function getStoredSolanaWalletId(storage: Pick<Storage, 'getItem'> = localStorage): SolanaWalletProviderInfo['id'] | undefined {
  const value = storage.getItem(STORAGE_KEY);
  return SUPPORTED_SOLANA_WALLET_IDS.has(value as SolanaWalletProviderInfo['id'])
    ? value as SolanaWalletProviderInfo['id']
    : undefined;
}
```

**Step 3: Run tests**

Run:

```bash
pnpm vitest run tests/unit/solana-wallet.test.ts
```

Expected: PASS.

**Step 4: Commit**

```bash
git add src/ecosystems/solana/domains/wallet-persistence.ts tests/unit/solana-wallet.test.ts
git commit -m "feat: persist expanded solana wallet ids"
```

---

### Task 4: Expand App-Level Solana Network Probe

**Files:**
- Modify: `src/app/network/injected-network-probe.ts`
- Create: `tests/unit/injected-network-probe.test.ts`

**Step 1: Write probe tests**

Create `tests/unit/injected-network-probe.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { probeInjectedNetworks } from '../../src/app/network/injected-network-probe';

function storage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
    clear: () => values.clear(),
    key: (index) => Array.from(values.keys())[index] ?? null,
    get length() { return values.size; },
  } as Storage;
}

describe('injected network probe', () => {
  it('detects Solana wallets from 3.0 provider namespaces without connecting', async () => {
    const connectCalls: string[] = [];
    const win = {
      setTimeout,
      clearTimeout,
      trustwallet: { solana: { isTrust: true, connect: () => connectCalls.push('trust') } },
      coinbaseSolana: { publicKey: { toBase58: () => '11111111111111111111111111111111' } },
      bitkeep: { solana: { isBitKeep: true } },
    } as unknown as Window;

    const result = await probeInjectedNetworks(win, storage());

    expect(result.solana).toMatchObject({
      kind: 'solana',
      detected: true,
      providerLabel: 'Trust Wallet',
      source: 'trustwallet.solana',
    });
    expect(connectCalls).toEqual([]);
  });

  it('detects Coinbase and Bitget when they are the first Solana providers', async () => {
    const coinbase = await probeInjectedNetworks({
      setTimeout,
      clearTimeout,
      coinbaseSolana: { publicKey: { toBase58: () => '11111111111111111111111111111111' } },
    } as unknown as Window, storage());

    expect(coinbase.solana?.providerLabel).toBe('Coinbase Wallet');
    expect(coinbase.solana?.source).toBe('coinbaseSolana');

    const bitget = await probeInjectedNetworks({
      setTimeout,
      clearTimeout,
      bitkeep: { solana: { isBitKeep: true } },
    } as unknown as Window, storage());

    expect(bitget.solana?.providerLabel).toBe('Bitget');
    expect(bitget.solana?.source).toBe('bitkeep.solana');
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm vitest run tests/unit/injected-network-probe.test.ts
```

Expected before implementation: FAIL because probe window types and candidate list do not include the new namespaces.

**Step 3: Extend probe types**

Update `SolanaLiteProvider`:

```ts
type SolanaLiteProvider = {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  isTokenPocket?: boolean;
  isTrust?: boolean;
  isBitKeep?: boolean;
  publicKey?: unknown;
  connect?: unknown;
};
```

Update `ProbeWindow`:

```ts
interface ProbeWindow extends Window {
  ethereum?: Eip1193LiteProvider;
  okxwallet?: Eip1193LiteProvider;
  tokenpocket?: { ethereum?: Eip1193LiteProvider } | Eip1193LiteProvider;
  binancew3w?: { ethereum?: Eip1193LiteProvider } | Eip1193LiteProvider;
  solana?: SolanaLiteProvider;
  phantom?: { solana?: SolanaLiteProvider };
  backpack?: SolanaLiteProvider;
  solflare?: SolanaLiteProvider;
  trustwallet?: { solana?: SolanaLiteProvider };
  coinbaseSolana?: SolanaLiteProvider;
  bitkeep?: { solana?: SolanaLiteProvider };
}
```

**Step 4: Extend detection**

Update `isSolanaProvider()`:

```ts
function isSolanaProvider(value: unknown): value is SolanaLiteProvider {
  if (!isRecord(value)) return false;
  return Boolean(
    value.isPhantom ||
      value.isSolflare ||
      value.isBackpack ||
      value.isTokenPocket ||
      value.isTrust ||
      value.isBitKeep ||
      value.publicKey ||
      value.connect,
  );
}
```

Update candidates:

```ts
const candidates: Array<[string, unknown, string]> = [
  ['phantom.solana', win.phantom?.solana, 'Phantom'],
  ['backpack', win.backpack, 'Backpack'],
  ['solflare', win.solflare, 'Solflare'],
  ['trustwallet.solana', win.trustwallet?.solana, 'Trust Wallet'],
  ['coinbaseSolana', win.coinbaseSolana, 'Coinbase Wallet'],
  ['bitkeep.solana', win.bitkeep?.solana, 'Bitget'],
  ['window.solana', win.solana, 'Solana Wallet'],
];
```

Update label selection:

```ts
const providerLabel = provider.isPhantom
  ? 'Phantom'
  : provider.isBackpack
    ? 'Backpack'
    : provider.isSolflare
      ? 'Solflare'
      : provider.isTokenPocket
        ? 'TokenPocket'
        : provider.isTrust
          ? 'Trust Wallet'
          : provider.isBitKeep
            ? 'Bitget'
            : fallbackLabel;
```

**Step 5: Run tests**

Run:

```bash
pnpm vitest run tests/unit/injected-network-probe.test.ts
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/app/network/injected-network-probe.ts tests/unit/injected-network-probe.test.ts
git commit -m "feat: detect expanded solana wallet namespaces"
```

---

### Task 5: Improve Wallet Dialog Labels And Icons

**Files:**
- Modify: `src/ecosystems/solana/SolanaShell.tsx`
- Optional modify/create assets under `public/assets/wallets/`

**Step 1: Keep icon handling dependency-free**

Do not add icon packages. Use existing assets first:

- `phantom`, `backpack`, `solflare`, `trust`, `coinbase`, `bitget`, `injected`: default to `/assets/fallback/wallet.svg` unless project assets are added.
- `tokenpocket`: use existing `/assets/wallets/tokenpocket.png`.

If copying legacy project-owned assets is approved during implementation, copy these from 3.0:

- `D:\items\.tmp\musk-swap3.0\apps\web\public\images\wallets\trust.png` -> `public/assets/wallets/trust.png`
- `D:\items\.tmp\musk-swap3.0\apps\web\public\images\wallets\coinbase.png` -> `public/assets/wallets/coinbase.png`

Do not block the feature on icons. Wallet support is functional provider support, not asset support.

**Step 2: Add icon helper**

In `SolanaShell.tsx`, add:

```ts
function solanaWalletIconSrc(id: SolanaWalletProviderInfo['id']): string {
  if (id === 'tokenpocket') return '/assets/wallets/tokenpocket.png';
  return '/assets/fallback/wallet.svg';
}
```

Update `providerToWalletOption()`:

```ts
function providerToWalletOption(provider: SolanaWalletProviderInfo): WalletOptionView {
  return {
    id: provider.id,
    label: provider.label,
    iconSrc: solanaWalletIconSrc(provider.id),
    detected: true,
    description: t('Browser injected wallet'),
  };
}
```

**Step 3: Use `off()` as listener cleanup fallback**

In the Solana wallet event effect cleanup, replace the current `removeListener`-only cleanup with:

```ts
const removeProviderListener = wallet.provider.removeListener ?? wallet.provider.off;
removeProviderListener?.('connect', onConnect);
removeProviderListener?.('disconnect', onDisconnect);
removeProviderListener?.('accountChanged', onAccountChanged);
```

This is needed because several Solana injected providers and wallet-adapter implementations expose `off()` instead of `removeListener()`.

**Step 4: Run existing component tests**

Run:

```bash
pnpm vitest run tests/unit/solana-shell.test.tsx tests/unit/wallet-dialog.test.tsx
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/ecosystems/solana/SolanaShell.tsx public/assets/wallets
git commit -m "feat: label solana wallet options"
```

If no new assets are added, omit `public/assets/wallets` from `git add`.

---

### Task 6: Add E2E Coverage For Multi-Wallet Solana Chooser

**Files:**
- Modify: `e2e/mocks/solana-wallet.ts`
- Modify: `e2e/solana-swap.spec.ts`

**Step 1: Add helper for extra injected providers**

Add to `e2e/mocks/solana-wallet.ts`:

```ts
export async function installMockSolanaWallets(page: Page) {
  await installMockSolanaWallet(page);
  await page.addInitScript(({ address }) => {
    const publicKey = {
      toBase58: () => address,
      toString: () => address,
      toBytes: () => new Uint8Array(32),
    };
    Object.defineProperty(window, 'trustwallet', {
      value: { solana: { isTrust: true, publicKey, connect: async () => ({ publicKey }) } },
      configurable: true,
    });
    Object.defineProperty(window, 'coinbaseSolana', {
      value: { publicKey, connect: async () => ({ publicKey }) },
      configurable: true,
    });
    Object.defineProperty(window, 'bitkeep', {
      value: { solana: { isBitKeep: true, publicKey, connect: async () => ({ publicKey }) } },
      configurable: true,
    });
  }, { address: MOCK_SOLANA_ADDRESS });
}
```

If `toBytes()` with zero bytes is too artificial for connection assertions, only use this helper to assert chooser rendering and keep actual connect path on Phantom.

**Step 2: Add e2e assertions**

In `e2e/solana-swap.spec.ts`, switch the install call at the top from:

```ts
await installMockSolanaWallet(page);
```

to:

```ts
await installMockSolanaWallets(page);
```

Then after opening the wallet dialog, add:

```ts
const connectDialog = page.getByRole('dialog', { name: 'Connect Wallet' });
await expect(connectDialog.getByRole('button', { name: /Phantom/ })).toBeVisible();
await expect(connectDialog.getByRole('button', { name: /Trust Wallet/ })).toBeVisible();
await expect(connectDialog.getByRole('button', { name: /Coinbase Wallet/ })).toBeVisible();
await expect(connectDialog.getByRole('button', { name: /Bitget/ })).toBeVisible();
await connectDialog.getByRole('button', { name: /Phantom/ }).click();
```

**Step 3: Run e2e test**

Because `playwright.config.ts` uses `vite preview` on `dist`, build before running the e2e test:

```bash
pnpm run build
```

Expected: PASS.

Run:

```bash
pnpm playwright test e2e/solana-swap.spec.ts
```

Expected: PASS.

**Step 4: Commit**

```bash
git add e2e/mocks/solana-wallet.ts e2e/solana-swap.spec.ts
git commit -m "test: cover expanded solana wallet chooser"
```

---

### Task 7: Update Runtime Boundary And Status Docs

**Files:**
- Modify: `docs/ecosystem-runtime-boundary.md`
- Modify: `docs/project-status.md`
- Modify: `docs/performance-budget.md`
- Modify: `docs/plans/README.md`

**Step 1: Update runtime boundary**

In `docs/ecosystem-runtime-boundary.md`, replace the Solana injection bullet with:

```md
- Solana 注入只检测 `window.phantom?.solana`、`window.backpack`、`window.solflare`、`window.trustwallet?.solana`、`window.coinbaseSolana`、`window.bitkeep?.solana`、`window.solana` 等对象，不连接、不请求账户；`window.solana` 作为 generic fallback 时会按 provider flag 区分 Phantom / TokenPocket 等钱包。
```

**Step 2: Update project status**

In `docs/project-status.md`, update the `Solana Swap` row so it says:

```md
Solana 注入钱包探测与连接/断开已覆盖 Phantom、Backpack、Solflare、TokenPocket、Trust Wallet、Coinbase Wallet、Bitget 和 generic injected fallback
```

Keep the rest of the existing row.

**Step 3: Update performance budget**

In `docs/performance-budget.md`, add a note under the Solana runtime section:

```md
- Solana 钱包兼容扩展继续使用自研 injected provider registry，不引入 `@jup-ag/wallet-adapter` 或 `@solana/wallet-adapter-wallets`，因此不增加 App 首屏依赖；新增检测只在 App 层读取公开注入对象，真实连接仍在 Solana runtime 内执行。
```

After running production build in Task 8, update any chunk sizes that changed.

**Step 4: Update plans index**

In `docs/plans/README.md`, add a row under 当前待执行计划:

```md
| `2026-07-03-w-solana-wallet-compatibility.md` | 待执行 | Solana 钱包兼容扩展；在不引入 3.0 wallet-adapter UI/依赖的前提下补齐 TokenPocket、Trust Wallet、Coinbase Wallet、Bitget，并保留 Phantom、Backpack、Solflare 和 generic injected。 |
```

**Step 5: Commit**

```bash
git add docs/ecosystem-runtime-boundary.md docs/project-status.md docs/performance-budget.md docs/plans/README.md
git commit -m "docs: document solana wallet compatibility"
```

---

### Task 8: Full Verification

**Files:**
- No direct edits expected unless verification finds issues.

**Step 1: Run targeted unit tests**

```bash
pnpm vitest run tests/unit/solana-wallet.test.ts tests/unit/injected-network-probe.test.ts tests/unit/solana-shell.test.tsx tests/unit/wallet-dialog.test.tsx
```

Expected: PASS.

**Step 2: Run targeted e2e**

```bash
pnpm playwright test e2e/solana-swap.spec.ts
```

Expected: PASS.

**Step 3: Run runtime boundary check**

```bash
pnpm run check:first-screen-runtime
```

Expected:

- `Solana imports EVM: none`
- no App chunk Solana SDK / endpoint violations
- no new forbidden App runtime symbols

**Step 4: Run build**

```bash
pnpm run build
```

Expected: PASS.

**Step 5: Run full check if time allows**

```bash
pnpm run check
```

Expected: PASS.

**Step 6: Review bundle output**

If `pnpm run build` changes documented sizes, update `docs/performance-budget.md`.

**Step 7: Final commit**

If verification required small fixes:

```bash
git add <changed-files>
git commit -m "fix: verify solana wallet compatibility"
```

---

### Task 9: Manual QA Matrix

**Files:**
- No edits expected.

**Step 1: Start dev server**

```bash
pnpm dev
```

Expected: Vite dev server starts.

**Step 2: Open in Chrome**

Use Chrome/Playwright/Control Chrome to open the dev URL.

**Step 3: Validate with mocked/injected providers**

For each provider namespace, inject or test in the matching wallet environment:

- `window.phantom.solana`: wallet dialog shows `Phantom`, connect succeeds.
- `window.backpack`: wallet dialog shows `Backpack`, connect succeeds.
- `window.solflare`: wallet dialog shows `Solflare`, connect succeeds.
- `window.solana.isTokenPocket`: wallet dialog shows `TokenPocket`, connect succeeds.
- `window.trustwallet.solana.isTrust`: wallet dialog shows `Trust Wallet`, connect succeeds.
- `window.coinbaseSolana`: wallet dialog shows `Coinbase Wallet`, connect succeeds.
- `window.bitkeep.solana.isBitKeep`: wallet dialog shows `Bitget`, connect succeeds.
- fallback `window.solana`: wallet dialog shows `Solana Wallet`, connect succeeds if provider supports connect/signing.

**Step 4: Validate transaction signing behavior**

Use mocked Solana swap APIs:

- Versioned swap transaction prefers `signTransaction` + `sendRawTransaction` when `signTransaction` exists.
- Legacy SOL/wSOL wrap can use `signAndSendTransaction` fallback when `signTransaction` is absent.
- Rejection surfaces the existing `Transaction rejected.` UX.

**Step 5: Validate no regression**

- Refresh after trusted wallet connect restores the same wallet id.
- Explicit disconnect clears stored wallet id and does not reconnect from provider events.
- History remains isolated by Solana wallet address.
- App initial network probe does not call `connect()`.

---

## Rollback Plan

If a wallet namespace causes false positives or breaks connection:

1. Remove only that wallet's candidate row from `detectSolanaProviders()`.
2. Remove the matching id from `wallet-persistence.ts` only if stored id restoration is broken.
3. Keep existing Phantom / Backpack / Solflare / injected paths untouched.
4. Re-run:

```bash
pnpm vitest run tests/unit/solana-wallet.test.ts tests/unit/injected-network-probe.test.ts
pnpm run check:first-screen-runtime
```

## Acceptance Criteria

- Wallet dialog can list and connect 3.0 supported wallets: Solflare、Phantom、TokenPocket、Trust Wallet、Coinbase Wallet、Bitget.
- Existing 4.0 Backpack support remains.
- Generic `window.solana` fallback remains.
- Solana App probe detects the expanded namespaces without connecting.
- No new wallet-adapter dependencies are added to `package.json`.
- `pnpm run check:first-screen-runtime` passes.
- Targeted unit tests and Solana e2e pass.
- Docs reflect the expanded Solana wallet compatibility.
