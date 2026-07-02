# W JSON Token List Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 为当前代币选择器接入项目自有 JSON token list，同时保持首屏轻、缓存可控、更新稳定，并继续避免旧 RouteFi 后端 token list 兼容逻辑。

**Architecture:** 使用 `/token-list/manifest.json` 作为小体积版本索引，单链 token 数据使用带 hash 的静态 JSON 文件。前端只认可当前 `Token` 模型字段，先读本地缓存，再在打开代币选择器或流动性页面后按需刷新 manifest 和链级 payload；刷新失败时继续使用旧缓存。

**Tech Stack:** Vite 静态资源、Preact、TypeScript、localStorage、Vitest、现有 `Token` 类型、现有 `load-token-list` / `buildTokenRegistry` / `swap-token-list-runtime`。

---

## Current Context

当前项目里的 `Token` 类型定义在 `src/ecosystems/evm/domains/routefi/types.ts`：

```ts
export interface Token {
  chainId: number;
  address: Address;
  symbol: string;
  name?: string;
  decimals: number;
  logoUrl?: string;
  imported?: boolean;
  importedAt?: number;
}
```

因此 JSON token list 第一版只允许写入这些实际被项目消费的字段：

- `address`
- `symbol`
- `name`
- `decimals`
- `logoUrl`

明确不要加入以下字段：

- `tags`
- `extensions`
- `risk`
- `price`
- `imported`
- `importedAt`

原因：

- `tags`、`extensions` 当前没有任何 UI、排序、筛选或交易路径使用。
- `risk` 已由 GoPlus 风险检测负责，不应由 token list 提供。
- `price` 已由 Handler / quote / GeckoTerminal 等独立数据源负责。
- `imported` 和 `importedAt` 只属于用户手动导入 token。

当前入口：

- `src/ecosystems/evm/domains/tokens/load-token-list.ts`：当前只返回 `commonTokens + customTokens`。
- `src/ecosystems/evm/features/swap/page/swap-token-list-runtime.ts`：Swap 页面按 runtime 懒加载 token list。
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`：首屏先用 `initialTokenList(chainId)`，随后 dynamic import `swap-token-list-runtime`。
- `src/ecosystems/evm/features/liquidity/use-liquidity-token-registry.ts`：Liquidity 页面读取 token list。
- `src/ecosystems/evm/domains/tokens/token-sort.ts`：排序当前分为余额、自定义、基础列表顺序。

## Data Contract

### Manifest

Path: `public/token-list/manifest.json`

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-06-30T00:00:00Z",
  "chains": {
    "56": {
      "version": "2026-06-30",
      "hash": "abc123",
      "url": "/token-list/56.abc123.json"
    }
  }
}
```

Rules:

- `schemaVersion` 固定为 `1`。
- `chains` key 使用十进制 chain id 字符串。
- `hash` 是缓存版本号和文件名的一部分，第一版不做运行时 digest 校验。
- `url` 必须是同源绝对路径，且以 `/token-list/` 开头。

### Chain Payload

Path example: `public/token-list/56.abc123.json`

```json
{
  "schemaVersion": 1,
  "chainId": 56,
  "version": "2026-06-30",
  "tokens": [
    {
      "address": "0x55d398326f99059ff775485246999027b3197955",
      "symbol": "USDT",
      "name": "Tether USD",
      "decimals": 18,
      "logoUrl": "/assets/tokens/56/usdt.svg"
    }
  ]
}
```

Rules:

- `tokens[]` 不带 `chainId`，因为 payload 本身已经限定链；进入项目后再补 `chainId`。
- `logoUrl` 使用当前项目字段名，不使用 `logoURI`。
- 原生币 `ZERO_ADDRESS` 不进入 JSON，继续由 `commonTokens` 管理。
- 每条链的 JSON 顺序就是基础列表顺序，常用 token 仍由 `commonTokens` 固定优先。

## Merge Order

最终 registry 的来源和顺序：

```txt
commonTokens
+ cached/refreshed JSON token list
+ customTokens
```

去重规则：

- 同链同地址只保留第一条。
- `commonTokens` 优先级最高，JSON 不覆盖 BNB / WBNB / USDT 等项目内固定基础 token。
- `customTokens` 继续保持当前行为：只补充不存在的地址，不覆盖已有基础 token。
- `imported/importedAt` 只保留在用户自定义 token 上。

## Cache Strategy

localStorage key 使用新的 `w.*` 命名空间：

```txt
w.tokenList.manifest.v1
w.tokenList.active.<chainId>.v1
w.tokenList.payload.<chainId>.<hash>.v1
```

读取策略：

1. 首屏仍只用 `commonTokens + customTokens` 或已存在的本地 JSON 缓存。
2. 不在首屏阻塞等待网络 token list。
3. 打开代币选择器时刷新 manifest 和链级 payload。
4. Liquidity 页面本身是路由懒加载，可以进入页面后刷新。
5. manifest hash 未变化时不下载链级 payload。
6. 新 payload 校验通过后，先写 `payload`，最后写 `active`，保证更新接近原子。
7. payload 校验失败、网络失败、localStorage quota 失败时，继续使用旧缓存。

部署建议：

```txt
/token-list/manifest.json        Cache-Control: max-age=60
/token-list/*.json               Cache-Control: max-age=31536000, immutable
```

## Validation Rules

进入项目前必须清洗：

- payload `schemaVersion === 1`
- payload `chainId === 当前 chainId`
- `address` 通过 `isHexAddress`
- `address !== ZERO_ADDRESS`
- `symbol.trim()` 长度 `1..24`
- `name.trim()` 长度 `1..80`，可选
- `decimals` 是整数，范围 `0..36`
- `logoUrl` 可选；只允许：
  - `/assets/...`
  - `/token-list/...`
  - `https://...`
- 同地址去重，保留第一条有效记录。
- 单链最大 token 数第一版建议限制为 `5000`，避免意外大文件撑爆 localStorage 和选择器渲染。

### Task 1: Add JSON Token List Parser And Cache Tests

**Files:**
- Create: `tests/unit/json-token-list.test.ts`

**Step 1: Write the failing test**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getCachedJsonTokenList,
  normalizeJsonTokenListPayload,
  refreshJsonTokenList,
  writeCachedJsonTokenList,
} from '../../src/ecosystems/evm/domains/tokens/json-token-list';

const validAddress = '0x1111111111111111111111111111111111111111';
const duplicateAddress = '0x2222222222222222222222222222222222222222';

describe('json token list', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('normalizes only fields used by the current Token model', () => {
    const tokens = normalizeJsonTokenListPayload(56, {
      schemaVersion: 1,
      chainId: 56,
      version: '2026-06-30',
      tokens: [
        {
          address: validAddress,
          symbol: ' ABC ',
          name: ' ABC Token ',
          decimals: 18,
          logoUrl: '/assets/tokens/56/abc.svg',
          tags: ['stablecoin'],
          imported: true,
        },
      ],
    });

    expect(tokens).toEqual([
      {
        chainId: 56,
        address: validAddress,
        symbol: 'ABC',
        name: 'ABC Token',
        decimals: 18,
        logoUrl: '/assets/tokens/56/abc.svg',
      },
    ]);
  });

  it('drops invalid, native, duplicate, and wrong-chain entries', () => {
    const tokens = normalizeJsonTokenListPayload(56, {
      schemaVersion: 1,
      chainId: 56,
      version: '2026-06-30',
      tokens: [
        { address: duplicateAddress, symbol: 'ONE', decimals: 18 },
        { address: duplicateAddress.toUpperCase(), symbol: 'TWO', decimals: 18 },
        { address: '0x0000000000000000000000000000000000000000', symbol: 'BNB', decimals: 18 },
        { address: '0x1234', symbol: 'BAD', decimals: 18 },
        { address: validAddress, symbol: '', decimals: 18 },
        { address: validAddress, symbol: 'BAD_DECIMALS', decimals: 99 },
      ],
    });

    expect(tokens).toEqual([
      {
        chainId: 56,
        address: duplicateAddress,
        symbol: 'ONE',
        decimals: 18,
      },
    ]);
  });

  it('returns an empty list for mismatched payloads instead of throwing', () => {
    expect(
      normalizeJsonTokenListPayload(56, {
        schemaVersion: 1,
        chainId: 1,
        version: '2026-06-30',
        tokens: [{ address: validAddress, symbol: 'ETH', decimals: 18 }],
      }),
    ).toEqual([]);
  });

  it('writes payload before switching the active hash', () => {
    const tokens = [{ chainId: 56, address: validAddress as `0x${string}`, symbol: 'ABC', decimals: 18 }];

    writeCachedJsonTokenList(56, 'abc123', tokens);

    expect(localStorage.getItem('w.tokenList.payload.56.abc123.v1')).toContain('"ABC"');
    expect(localStorage.getItem('w.tokenList.active.56.v1')).toBe('abc123');
    expect(getCachedJsonTokenList(56)).toEqual(tokens);
  });

  it('treats an empty cached payload as a valid active payload', async () => {
    writeCachedJsonTokenList(56, 'empty', []);
    const fetcher = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          schemaVersion: 1,
          updatedAt: '2026-06-30T00:00:00Z',
          chains: { '56': { version: '2026-06-30', hash: 'empty', url: '/token-list/56.empty.json' } },
        }),
      ),
    );

    await expect(refreshJsonTokenList(56, { fetcher })).resolves.toEqual([]);

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('refreshes from manifest only when the chain hash changes', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            schemaVersion: 1,
            updatedAt: '2026-06-30T00:00:00Z',
            chains: { '56': { version: '2026-06-30', hash: 'abc123', url: '/token-list/56.abc123.json' } },
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            schemaVersion: 1,
            chainId: 56,
            version: '2026-06-30',
            tokens: [{ address: validAddress, symbol: 'ABC', decimals: 18 }],
          }),
        ),
      );

    await expect(refreshJsonTokenList(56, { fetcher })).resolves.toEqual([
      { chainId: 56, address: validAddress, symbol: 'ABC', decimals: 18 },
    ]);

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher).toHaveBeenNthCalledWith(1, '/token-list/manifest.json', { cache: 'no-cache' });
    expect(fetcher).toHaveBeenNthCalledWith(2, '/token-list/56.abc123.json');
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm run test:unit -- tests/unit/json-token-list.test.ts`

Expected: FAIL because `src/ecosystems/evm/domains/tokens/json-token-list.ts` does not exist.

**Step 3: Commit the failing test only if working in strict TDD mode**

通常不提交红测；继续 Task 2 实现后再提交。

### Task 2: Implement JSON Token List Parser, Cache, And Refresh

**Files:**
- Create: `src/ecosystems/evm/domains/tokens/json-token-list.ts`
- Modify: `src/ecosystems/evm/domains/tokens/token-sort.ts`
- Test: `tests/unit/json-token-list.test.ts`

**Step 1: Write minimal implementation**

Create `src/ecosystems/evm/domains/tokens/json-token-list.ts`:

```ts
import { ZERO_ADDRESS } from '../../config/chains';
import type { Token } from '../routefi/types';
import { isHexAddress } from './address-format';

const MANIFEST_URL = '/token-list/manifest.json';
const STORAGE_PREFIX = 'w.tokenList';
const SCHEMA_VERSION = 1;
const MAX_TOKENS_PER_CHAIN = 5000;

export interface JsonTokenListManifest {
  schemaVersion: 1;
  updatedAt: string;
  chains: Record<string, JsonTokenListChainEntry>;
}

export interface JsonTokenListChainEntry {
  version: string;
  hash: string;
  url: string;
}

export interface JsonTokenListPayload {
  schemaVersion: 1;
  chainId: number;
  version: string;
  tokens: unknown[];
}

interface RefreshOptions {
  fetcher?: typeof fetch;
  storage?: Storage;
}

function defaultStorage(): Storage | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

function activeKey(chainId: number): string {
  return `${STORAGE_PREFIX}.active.${chainId}.v1`;
}

function payloadKey(chainId: number, hash: string): string {
  return `${STORAGE_PREFIX}.payload.${chainId}.${hash}.v1`;
}

function normalizeText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (!text || text.length > maxLength) return undefined;
  return text;
}

function normalizeLogoUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const url = value.trim();
  if (!url) return undefined;
  if (url.startsWith('/assets/') || url.startsWith('/token-list/') || url.startsWith('https://')) return url;
  return undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function normalizeChainEntry(value: unknown): JsonTokenListChainEntry | undefined {
  if (!isObject(value)) return undefined;
  const version = normalizeText(value.version, 40);
  const hash = normalizeText(value.hash, 80);
  const url = normalizeText(value.url, 240);
  if (!version || !hash || !url) return undefined;
  if (!url.startsWith('/token-list/')) return undefined;
  return { version, hash, url };
}

function parseManifest(value: unknown): JsonTokenListManifest | undefined {
  if (!isObject(value) || value.schemaVersion !== SCHEMA_VERSION || !isObject(value.chains)) return undefined;
  const chains: Record<string, JsonTokenListChainEntry> = {};
  for (const [chainId, entry] of Object.entries(value.chains)) {
    const normalized = normalizeChainEntry(entry);
    if (normalized) chains[chainId] = normalized;
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : '',
    chains,
  };
}

export function normalizeJsonTokenListPayload(chainId: number, value: unknown): Token[] {
  if (!isObject(value) || value.schemaVersion !== SCHEMA_VERSION || value.chainId !== chainId) return [];
  const rawTokens = Array.isArray(value.tokens) ? value.tokens.slice(0, MAX_TOKENS_PER_CHAIN) : [];
  const output: Token[] = [];
  const seen = new Set<string>();

  for (const rawToken of rawTokens) {
    if (!isObject(rawToken)) continue;
    const address = typeof rawToken.address === 'string' ? rawToken.address.toLowerCase() : '';
    if (!isHexAddress(address) || address === ZERO_ADDRESS || seen.has(address)) continue;
    const symbol = normalizeText(rawToken.symbol, 24);
    if (!symbol) continue;
    const decimals = rawToken.decimals;
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) continue;
    const name = normalizeText(rawToken.name, 80);
    const logoUrl = normalizeLogoUrl(rawToken.logoUrl);

    seen.add(address);
    output.push({
      chainId,
      address,
      symbol,
      ...(name ? { name } : {}),
      decimals,
      ...(logoUrl ? { logoUrl } : {}),
    });
  }

  return output;
}

export function getCachedJsonTokenList(
  chainId: number,
  storage: Storage | undefined = defaultStorage(),
): Token[] {
  return readCachedJsonTokenList(chainId, storage) ?? [];
}

function readCachedJsonTokenList(
  chainId: number,
  storage: Storage | undefined = defaultStorage(),
): Token[] | undefined {
  const hash = storage?.getItem(activeKey(chainId));
  if (!hash) return undefined;
  const raw = storage?.getItem(payloadKey(chainId, hash));
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Token[];
    return parsed.filter((token) => token.chainId === chainId && isHexAddress(token.address));
  } catch {
    return undefined;
  }
}

export function writeCachedJsonTokenList(
  chainId: number,
  hash: string,
  tokens: Token[],
  storage: Storage | undefined = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(payloadKey(chainId, hash), JSON.stringify(tokens));
    storage.setItem(activeKey(chainId), hash);
  } catch {
    // Quota or private-mode failures must not break token selection.
  }
}

export async function refreshJsonTokenList(
  chainId: number,
  options: RefreshOptions = {},
): Promise<Token[] | undefined> {
  const fetcher = options.fetcher ?? fetch;
  const storage = options.storage ?? defaultStorage();
  try {
    const manifestResponse = await fetcher(MANIFEST_URL, { cache: 'no-cache' });
    if (!manifestResponse.ok) return undefined;
    const manifest = parseManifest(await manifestResponse.json());
    const entry = manifest?.chains[String(chainId)];
    if (!entry) return undefined;

    const activeHash = storage?.getItem(activeKey(chainId));
    const cached = activeHash === entry.hash ? readCachedJsonTokenList(chainId, storage) : undefined;
    if (cached) return cached;

    const payloadResponse = await fetcher(entry.url);
    if (!payloadResponse.ok) return undefined;
    const tokens = normalizeJsonTokenListPayload(chainId, await payloadResponse.json());
    writeCachedJsonTokenList(chainId, entry.hash, tokens, storage);
    return tokens;
  } catch {
    return undefined;
  }
}
```

Modify `src/ecosystems/evm/domains/tokens/token-sort.ts` comment only, avoiding old backend wording:

```ts
// 选择器排序分三段：先余额、再自定义、最后基础列表原顺序，避免余额请求改变 token list 的稳定顺序。
```

**Step 2: Run test to verify it passes**

Run: `pnpm run test:unit -- tests/unit/json-token-list.test.ts`

Expected: PASS.

**Step 3: Commit**

```bash
git add src/ecosystems/evm/domains/tokens/json-token-list.ts src/ecosystems/evm/domains/tokens/token-sort.ts tests/unit/json-token-list.test.ts
git commit -m "feat: add json token list cache"
```

### Task 3: Integrate Cached JSON Tokens Into Token Registry

**Files:**
- Modify: `src/ecosystems/evm/domains/tokens/load-token-list.ts`
- Modify: `tests/unit/load-token-list.test.ts`

**Step 1: Write failing integration tests**

Extend `tests/unit/load-token-list.test.ts` by adding `vi` to the existing Vitest import and importing the cache helper:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { writeCachedJsonTokenList } from '../../src/ecosystems/evm/domains/tokens/json-token-list';
```

Add:

```ts
it('loads common, cached JSON, and custom tokens without letting JSON override common tokens', async () => {
  writeCachedJsonTokenList(56, 'abc123', [
    {
      chainId: 56,
      address: '0x55d398326f99059ff775485246999027b3197955',
      symbol: 'REMOTE_USDT',
      name: 'Wrong USDT',
      decimals: 18,
    },
    {
      chainId: 56,
      address: '0x3333333333333333333333333333333333333333',
      symbol: 'LST',
      name: 'Listed Token',
      decimals: 18,
      logoUrl: '/assets/tokens/56/lst.svg',
    },
  ]);
  saveCustomToken(customToken);

  const tokens = await loadTokenList(56);

  expect(tokens.find((token) => token.address === '0x55d398326f99059ff775485246999027b3197955')?.symbol).toBe('USDT');
  expect(tokens.some((token) => token.symbol === 'LST')).toBe(true);
  expect(tokens.some((token) => token.symbol === 'CUS')).toBe(true);
});
```

Add a refresh test:

```ts
it('refreshes JSON tokens and returns a merged registry when the payload is valid', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          schemaVersion: 1,
          updatedAt: '2026-06-30T00:00:00Z',
          chains: { '56': { version: '2026-06-30', hash: 'abc123', url: '/token-list/56.abc123.json' } },
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          schemaVersion: 1,
          chainId: 56,
          version: '2026-06-30',
          tokens: [{ address: '0x3333333333333333333333333333333333333333', symbol: 'LST', decimals: 18 }],
        }),
      ),
    );

  const tokens = await refreshTokenList(56, { fetcher });

  expect(tokens.some((token) => token.symbol === 'BNB')).toBe(true);
  expect(tokens.some((token) => token.symbol === 'LST')).toBe(true);
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm run test:unit -- tests/unit/load-token-list.test.ts`

Expected: FAIL because `refreshTokenList` and cached JSON merging are not implemented.

**Step 3: Implement minimal registry integration**

Modify `src/ecosystems/evm/domains/tokens/load-token-list.ts`:

```ts
import type { Token } from '../routefi/types';
import { getCustomTokens } from './custom-tokens';
import { getCommonTokens } from './common-tokens';
import { getCachedJsonTokenList, refreshJsonTokenList } from './json-token-list';
import { buildTokenRegistry } from './token-registry';

interface RefreshTokenListOptions {
  fetcher?: typeof fetch;
  storage?: Storage;
}

function mergeBaseTokens(chainId: number, listedTokens: Token[]): Token[] {
  const output: Token[] = [...getCommonTokens(chainId)];
  const known = new Set(output.map((token) => token.address.toLowerCase()));
  for (const token of listedTokens) {
    if (token.chainId !== chainId) continue;
    const key = token.address.toLowerCase();
    if (known.has(key)) continue;
    output.push(token);
    known.add(key);
  }
  return output;
}

function buildLoadedTokenList(chainId: number, listedTokens: Token[]): Token[] {
  return buildTokenRegistry(chainId, mergeBaseTokens(chainId, listedTokens), getCustomTokens(chainId)).tokens;
}

export function loadTokenList(chainId: number): Promise<Token[]> {
  return Promise.resolve(buildLoadedTokenList(chainId, getCachedJsonTokenList(chainId)));
}

export async function refreshTokenList(chainId: number, options: RefreshTokenListOptions = {}): Promise<Token[]> {
  const refreshed = await refreshJsonTokenList(chainId, options);
  return buildLoadedTokenList(chainId, refreshed ?? getCachedJsonTokenList(chainId));
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm run test:unit -- tests/unit/load-token-list.test.ts`

Expected: PASS.

**Step 5: Commit**

```bash
git add src/ecosystems/evm/domains/tokens/load-token-list.ts tests/unit/load-token-list.test.ts
git commit -m "feat: merge cached json token list"
```

### Task 4: Wire Lazy Refresh Into Swap And Liquidity

**Files:**
- Modify: `src/ecosystems/evm/features/swap/page/swap-token-list-runtime.ts`
- Modify: `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- Modify: `src/ecosystems/evm/features/liquidity/use-liquidity-token-registry.ts`
- Test: `tests/unit/swap-token-list-runtime.test.ts`
- Test: `tests/unit/swap-page.test.tsx` if needed

**Step 1: Write runtime export test**

Create `tests/unit/swap-token-list-runtime.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { loadSwapTokenList, refreshSwapTokenList } from '../../src/ecosystems/evm/features/swap/page/swap-token-list-runtime';

describe('swap token list runtime', () => {
  it('keeps both cached load and network refresh behind the lazy runtime boundary', () => {
    expect(loadSwapTokenList).toHaveLength(1);
    expect(refreshSwapTokenList).toHaveLength(1);
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm run test:unit -- tests/unit/swap-token-list-runtime.test.ts`

Expected: FAIL because `refreshSwapTokenList` does not exist.

**Step 3: Update runtime exports**

Modify `src/ecosystems/evm/features/swap/page/swap-token-list-runtime.ts`:

```ts
import { loadTokenList, refreshTokenList } from '../../../domains/tokens/load-token-list';
import type { Token } from '../../../domains/routefi/types';

export function loadSwapTokenList(chainId: number): Promise<Token[]> {
  return loadTokenList(chainId);
}

export function refreshSwapTokenList(chainId: number): Promise<Token[]> {
  return refreshTokenList(chainId);
}
```

**Step 4: Keep Swap first screen network-free**

In `src/ecosystems/evm/features/swap/page/SwapPage.tsx`:

- Keep the existing chain-change effect that loads cached tokens through `loadSwapTokenList(chainId)`.
- Do not call `refreshSwapTokenList` inside the first render path.
- Add a separate effect that only refreshes when the token selector opens:

```ts
useEffect(() => {
  if (selectorSide === null) return;
  let ignore = false;
  void import('./swap-token-list-runtime')
    .then((runtime) => runtime.refreshSwapTokenList(chainId))
    .then((merged) => {
      if (ignore) return;
      setTokens(merged);
      setTokenIn((current) => refreshTokenFromList(current, merged));
      setTokenOut((current) => refreshTokenFromList(current, merged));
    });
  return () => {
    ignore = true;
  };
}, [chainId, selectorSide]);
```

If this creates repeated fetches while switching pay/receive selectors, add a ref guard:

```ts
const tokenListRefreshKeyRef = useRef('');
```

and only refresh once per `chainId` per page session unless the chain changes.

**Step 5: Refresh inside Liquidity page**

In `src/ecosystems/evm/features/liquidity/use-liquidity-token-registry.ts`:

- Keep initial state as `common + custom`.
- `loadTokenList(chainId)` should apply cached JSON quickly.
- Then call `refreshTokenList(chainId)` because `/liquidity` is already a lazy route.

Expected flow:

```ts
loadTokenList(chainId).then((nextTokens) => {
  if (!ignore) setTokens(nextTokens);
});
refreshTokenList(chainId).then((nextTokens) => {
  if (!ignore) setTokens(nextTokens);
});
```

**Step 6: Run relevant tests**

Run:

```bash
pnpm run test:unit -- tests/unit/swap-token-list-runtime.test.ts tests/unit/load-token-list.test.ts
```

Expected: PASS.

If `SwapPage` behavior is covered, also run:

```bash
pnpm run test:unit -- tests/unit/swap-page.test.tsx
```

Expected: PASS.

**Step 7: Commit**

```bash
git add src/ecosystems/evm/features/swap/page/swap-token-list-runtime.ts src/ecosystems/evm/features/swap/page/SwapPage.tsx src/ecosystems/evm/features/liquidity/use-liquidity-token-registry.ts tests/unit/swap-token-list-runtime.test.ts
git commit -m "feat: refresh token list on demand"
```

### Task 5: Add Static Token List Files

**Files:**
- Create: `public/token-list/manifest.json`
- Create: `public/token-list/56.initial.json`
- Optional later create: `public/token-list/1.<hash>.json`
- Optional later create: `public/token-list/8453.<hash>.json`

**Step 1: Create initial manifest**

First implementation can ship with an empty or small curated BSC list. If real data is not ready, use an empty list so the feature path is live without changing product tokens.

`public/token-list/manifest.json`:

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-06-30T00:00:00Z",
  "chains": {
    "56": {
      "version": "2026-06-30",
      "hash": "initial",
      "url": "/token-list/56.initial.json"
    }
  }
}
```

`public/token-list/56.initial.json`:

```json
{
  "schemaVersion": 1,
  "chainId": 56,
  "version": "2026-06-30",
  "tokens": []
}
```

**Step 2: Add static asset test**

Create `tests/unit/token-list-static-assets.test.ts`:

```ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeJsonTokenListPayload } from '../../src/ecosystems/evm/domains/tokens/json-token-list';

describe('static token list assets', () => {
  it('points manifest entries at valid project token list payloads', () => {
    const manifest = JSON.parse(readFileSync(resolve(process.cwd(), 'public/token-list/manifest.json'), 'utf8'));
    const bsc = manifest.chains['56'];

    expect(bsc.url).toBe('/token-list/56.initial.json');

    const payload = JSON.parse(readFileSync(resolve(process.cwd(), `public${bsc.url}`), 'utf8'));
    expect(payload.chainId).toBe(56);
    expect(normalizeJsonTokenListPayload(56, payload)).toEqual([]);
  });
});
```

**Step 3: Run test**

Run: `pnpm run test:unit -- tests/unit/token-list-static-assets.test.ts`

Expected: PASS.

**Step 4: Commit**

```bash
git add public/token-list/manifest.json public/token-list/56.initial.json tests/unit/token-list-static-assets.test.ts
git commit -m "feat: add static token list files"
```

### Task 6: Update Docs And Verification

**Files:**
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/performance-budget.md`
- Modify: `docs/plans/README.md`
- Move after completion: `docs/plans/2026-06-30-w-json-token-list.md` to `docs/plans/archive/completed/2026-06-30-w-json-token-list.md`

**Step 1: Update project docs**

Record:

- Token list uses project-owned static JSON under `/token-list/`.
- Runtime only accepts current `Token` model fields and strips unknown fields.
- No `tags` / `extensions` / risk / price fields.
- Swap does not network-refresh token list on first screen; refresh happens when opening token selector.
- Liquidity route may refresh after route load.
- Cache keys are under `w.tokenList.*`.

**Step 2: Update performance docs**

After `pnpm run build`, update `docs/performance-budget.md` only if asset names or gzip numbers change.

Expected outcome:

- App chunk should not gain token list fetch/parse code because refresh stays behind `swap-token-list-runtime`.
- Static JSON files should not affect App chunk size.

**Step 3: Run full verification**

Run:

```bash
pnpm run check
```

Expected:

- Unit tests pass.
- i18n key check passes.
- TypeScript passes.
- Vite build passes.
- `check:first-screen-runtime --strict` still reports forbidden symbols: none.

**Step 4: Commit docs and archive**

```bash
git add docs/project-status.md docs/frontend-reuse-guide.md docs/performance-budget.md docs/plans/README.md docs/plans/archive/completed/2026-06-30-w-json-token-list.md
git commit -m "docs: document json token list integration"
```

## Final Acceptance Checklist

- JSON token list format only contains fields currently used by the project: `address`、`symbol`、`name`、`decimals`、`logoUrl`。
- No `tags`、`extensions`、`risk`、`price`、`imported`、`importedAt` in public token list files.
- `commonTokens` keep priority and fixed order.
- JSON token list appends additional known tokens without overriding common tokens.
- User custom tokens still use `w.customTokens.v1` and keep current behavior.
- Cache keys use `w.tokenList.*` only, with no old RouteFi storage namespace.
- Manifest refresh does not block first screen.
- Swap network refresh only starts after token selector opens.
- Liquidity refresh only happens after `/liquidity` route is loaded.
- Payload validation failure keeps old cache.
- `pnpm run check` passes.
