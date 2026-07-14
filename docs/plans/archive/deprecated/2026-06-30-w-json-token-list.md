# W Same-Origin JSON Token List Implementation Plan

> **2026-07-12 状态更新：本计划已废弃，不得执行。** 后端契约已升级为一个稳定 `/manifest.json` 直接索引多链 tokenLists、按 chain id 拆分的 tokenRankings、所有链共用的 banners 等内容寻址 JSON；当前链包含 BSC `56` 与 Solana `-1`，且不设置 token-list 子 Manifest。以下 EVM-only、`/token-list/manifest.json` 和强制同源设计均为历史方案；替代计划已完成并归档至 `docs/plans/archive/completed/2026-07-12-w-static-json-data-frontend-integration.md`。

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 为当前 EVM 代币选择器接入由后端/内容发布服务维护、通过每个站点域名同源提供的 JSON token list，同时保持首屏无新增网络请求、缓存更新可回滚，并继续禁止旧 RouteFi 报价/签名/token API 回流。

**Architecture:** 前端按需读取 `/token-list/manifest.json`，再读取 manifest 指向的 SHA-256 内容寻址链级 payload；通过浏览器 Web Crypto 校验 payload 原始字节 hash，严格解析为当前 `Token` 模型后写入 `w.tokenList.*` 缓存。Swap 只在打开代币选择器时刷新，Liquidity 只在懒加载路由进入后刷新；生产 token list 由后端/CDN 发布并在所有部署域名下同源暴露，前端仓库不内置会被误当成生产数据的 `public/token-list/*.json`。

**Tech Stack:** Vite、Preact、TypeScript、同源 HTTP 静态 JSON、Web Crypto SHA-256、localStorage、Vitest、现有 `Token` / `buildTokenRegistry` / `swap-token-list-runtime`。

---

## 0. 2026-07-12 Review Decision

### 0.1 Confirmed Scope

- v1 只接入 EVM token list；当前生产链只要求 BNB Smart Chain `chainId=56`。
- Solana token list、token 搜索接口、分页接口、管理后台 UI 和上币审核流程不在本计划内。
- 后端职责仅是生成和发布 token list 内容；不会恢复旧 RouteFi Java API 的询价、签名、session 或 calldata 服务。
- 所有部署域名都通过同源 `/token-list/*` 访问同一份发布契约，不在前端硬编码 API 域名，不增加 `TOKEN_LIST_BASE_URL`。
- 后端正式对接规范见 `docs/backend/static-json-data-backend-integration.md`；接口字段、缓存响应头和发布顺序必须以该文档为准。

### 0.2 Risks Fixed By This Revision

旧计划存在以下隐患，本版本已修正：

- 旧计划把生产数据写成前端 `public/token-list/` 文件，与“交由后端维护并在多域名发布”的实际职责不一致。
- `normalizeJsonTokenListPayload()` 对错误 schema、错误 chain 和合法空列表都返回 `[]`，刷新逻辑可能把无效 payload 当成空列表并覆盖旧缓存。
- 只把 hash 当文件名版本，没有校验响应字节的 SHA-256，无法识别 CDN 错配或发布顺序错误。
- 未限制 manifest/payload 响应大小，异常文件可能造成内存和 localStorage 压力。
- 更新后不删除旧 hash payload，长期刷新会持续累积 localStorage 数据。
- Swap 与 Liquidity 并发刷新没有同 chain in-flight 去重。
- cache strategy 声明了 `w.tokenList.manifest.v1`，但实现没有消费它；v1 不缓存 manifest，删除该无效 key。
- hash、payload URL、HTTP header 和“先 payload、后 manifest”的原子发布规则不够严格，后端难以稳定实现。

---

## 1. Current Project Context

当前 `Token` 类型位于 `src/ecosystems/evm/domains/routefi/types.ts`：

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

当前相关入口：

- `src/ecosystems/evm/domains/tokens/load-token-list.ts`：只返回 common + custom。
- `src/ecosystems/evm/features/swap/page/swap-token-list-runtime.ts`：Swap token list 懒加载边界。
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`：首屏使用 `initialTokenList(chainId)`，随后动态加载本地 token list。
- `src/ecosystems/evm/features/liquidity/use-liquidity-token-registry.ts`：Liquidity 路由加载 token registry。
- `src/ecosystems/evm/domains/tokens/token-sort.ts`：余额、自定义、基础列表三段排序。

JSON v1 只消费以下 token 字段：

- `address`
- `symbol`
- `name`（可选）
- `decimals`
- `logoUrl`（可选）

禁止把以下字段写入生产 payload：

- `chainId`（由 payload 顶层统一提供）
- `tags`
- `extensions`
- `risk`
- `price`
- `imported`
- `importedAt`

风险、价格和用户导入状态继续由各自现有模块负责，token list 不得成为这些数据的新来源。

---

## 2. Backend Contract Summary

### 2.1 Manifest

Same-origin path: `GET /token-list/manifest.json`

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-07-12T00:00:00Z",
  "chains": {
    "56": {
      "version": "2026-07-12.1",
      "hash": "<64 lowercase hexadecimal SHA-256 characters>",
      "url": "/token-list/56.<same-hash>.json"
    }
  }
}
```

Manifest rules:

- `schemaVersion` 必须是数字 `1`。
- `updatedAt` 必须是 UTC ISO-8601 字符串。
- `chains` key 必须是十进制正整数 chain id 字符串。
- `hash` 必须是 payload 原始响应字节的 SHA-256 小写十六进制值，共 64 字符。
- `url` 必须严格匹配 `/token-list/<chainId>.<hash>.json`，不得包含 query、fragment、`..` 或跨域 URL。

### 2.2 Chain Payload

Same-origin path: `GET /token-list/<chainId>.<sha256>.json`

```json
{
  "schemaVersion": 1,
  "chainId": 56,
  "version": "2026-07-12.1",
  "tokens": []
}
```

Token record template（仅表示字段，不是可直接发布的数据）：

```jsonc
{
  "address": "<42-character EVM token contract address>",
  "symbol": "<1-24 characters>",
  "name": "<optional, 1-80 characters>",
  "decimals": 18,
  "logoUrl": "<optional HTTPS URL or same-origin /assets/... or /token-list/... path>"
}
```

Payload rules:

- 原生币地址不进入 payload，原生币继续由 `commonTokens` 管理。
- `tokens` 是该 chain 的完整、有序快照，不是增量、分页或删除补丁；数组顺序就是 common token 之后的基础列表顺序。
- 单链最多 5000 条，未压缩 JSON 原始字节不超过 2 MiB。
- EVM 地址必须是完整 42 字符十六进制合约地址；同链按地址大小写不敏感去重。
- `decimals` 必须是 `0..36` 的整数。
- payload 中任一已知字段无效、地址重复或顶层 envelope 无效时，前端拒绝整份新 payload并继续使用旧缓存。
- 未知字段不进入 `Token`，但后端不得依赖前端忽略未知字段来扩展 v1；新增字段必须先升级 schema。

### 2.3 HTTP And Publication Rules

- Manifest: `Content-Type: application/json; charset=utf-8`，`Cache-Control: public, max-age=60, must-revalidate`。
- Hashed payload: `Content-Type: application/json; charset=utf-8`，`Cache-Control: public, max-age=31536000, immutable`。
- 必须先上传并验证 hashed payload，再原子替换 manifest；不得先发布 manifest。
- 同一 hash URL 的字节永远不可修改；内容变化必须生成新 hash 和新 URL。
- 回滚只需把 manifest 指回上一条已存在的 hash entry。
- 详细上线检查、PowerShell 验证命令和失败语义见 `docs/backend/static-json-data-backend-integration.md`。

---

## 3. Frontend Runtime Invariants

### 3.1 Merge Order

```text
commonTokens
+ cached/refreshed JSON tokens
+ customTokens
```

- 同链同地址只保留第一条。
- `commonTokens` 优先级最高，后端 JSON 不覆盖固定基础 token。
- `customTokens` 继续只补充不存在的地址，不覆盖 common 或 JSON token。
- `imported/importedAt` 只存在于用户自定义 token。

### 3.2 Cache Keys

v1 只使用：

```text
w.tokenList.active.<chainId>.v1
w.tokenList.payload.<chainId>.<hash>.v1
```

不创建 `w.tokenList.manifest.v1`。Manifest 使用 HTTP revalidation，不在 localStorage 复制一份容易过期的索引。

更新顺序：

1. 校验 manifest entry、payload 大小、payload SHA-256 和完整 JSON schema。
2. 写入新 payload key。
3. 写入 active hash。
4. active 切换成功后删除该 chain 的旧 payload key；删除失败不影响当前数据。
5. 任一步失败均不改变旧 active hash。

### 3.3 Fetch Timing

- 首屏继续只使用 common + custom + 已存在的本地 JSON 缓存，不等待网络。
- Swap 只有 `selectorSide !== null` 时才调用刷新；domain runtime 对同 chain 的 manifest revalidation 做 60 秒节流，长时间打开页面仍能获得后续更新。
- Liquidity 路由已经懒加载，进入路由后先应用缓存，再主动刷新一次。
- `refreshJsonTokenList(chainId)` 使用 module-level in-flight map；同 chain 并发调用共享同一个 Promise。
- 同 chain 成功或未变化的刷新 60 秒内直接返回当前缓存；失败尝试只节流 10 秒，避免故障时每次开弹层都打满服务，同时允许较快恢复。
- 网络错误、超时、非 2xx、错误 JSON、hash 不匹配或 schema 无效都返回旧缓存，不清空列表。

---

### Task 1: Add Strict Parser, Digest, Cache And Refresh Tests

**Files:**

- Create: `tests/unit/json-token-list.test.ts`
- Create later in Task 2: `src/ecosystems/evm/domains/tokens/json-token-list.ts`

**Step 1: Write the failing tests**

覆盖以下行为：

```ts
const validAddress = `0x${'1'.repeat(40)}` as `0x${string}`;

it('distinguishes a valid empty payload from an invalid envelope', () => {
  expect(parseJsonTokenListPayload(56, {
    schemaVersion: 1,
    chainId: 56,
    version: '2026-07-12.1',
    tokens: [],
  })).toEqual([]);

  expect(parseJsonTokenListPayload(56, {
    schemaVersion: 1,
    chainId: 1,
    version: '2026-07-12.1',
    tokens: [],
  })).toBeUndefined();
});

it('rejects the whole payload when a known token field or duplicate address is invalid', () => {
  expect(parseJsonTokenListPayload(56, {
    schemaVersion: 1,
    chainId: 56,
    version: '2026-07-12.1',
    tokens: [
      { address: validAddress, symbol: 'ABC', decimals: 18 },
      { address: validAddress.toUpperCase(), symbol: 'DUP', decimals: 18 },
    ],
  })).toBeUndefined();
});

it('does not switch active cache when payload digest or schema validation fails', async () => {
  writeCachedJsonTokenList(56, previousHash, previousTokens);
  await refreshJsonTokenList(56, { fetcher });
  expect(localStorage.getItem('w.tokenList.active.56.v1')).toBe(previousHash);
  expect(getCachedJsonTokenList(56)).toEqual(previousTokens);
});

it('writes the new payload before active and removes the old chain payload after success', () => {
  writeCachedJsonTokenList(56, previousHash, previousTokens);
  writeCachedJsonTokenList(56, nextHash, nextTokens);
  expect(localStorage.getItem(`w.tokenList.payload.56.${nextHash}.v1`)).not.toBeNull();
  expect(localStorage.getItem('w.tokenList.active.56.v1')).toBe(nextHash);
  expect(localStorage.getItem(`w.tokenList.payload.56.${previousHash}.v1`)).toBeNull();
});

it('deduplicates concurrent refreshes for the same chain', async () => {
  const first = refreshJsonTokenList(56, { fetcher });
  const second = refreshJsonTokenList(56, { fetcher });
  await Promise.all([first, second]);
  expect(fetcher).toHaveBeenCalledTimes(2); // one manifest + one payload
});

it('throttles unchanged/success refreshes for 60 seconds and failures for 10 seconds', async () => {
  // Inject a clock so the test advances time without real timers.
  // Reopening the selector inside the window must return cache without another fetch.
});
```

同时测试：

- manifest 超过 128 KiB 时拒绝。
- payload 超过 2 MiB 或超过 5000 token 时拒绝。
- hash 不是 64 位小写 hex 时拒绝。
- URL 与 chain/hash 不一致、包含 query/fragment/`..` 或非同源路径时拒绝。
- payload 合法时只保留当前 `Token` 字段，剥离未知字段。
- 合法空列表可以成为 active payload。
- localStorage 缺失、损坏、quota error 时不抛出到 UI。

**Step 2: Run the focused test and verify RED**

```powershell
pnpm exec vitest run tests/unit/json-token-list.test.ts
```

Expected: FAIL because `json-token-list.ts` does not exist.

### Task 2: Implement Strict JSON Token List Runtime

**Files:**

- Create: `src/ecosystems/evm/domains/tokens/json-token-list.ts`
- Modify: `src/ecosystems/evm/domains/tokens/token-sort.ts`
- Test: `tests/unit/json-token-list.test.ts`

**Step 1: Implement the exported contract**

```ts
export interface JsonTokenListChainEntry {
  version: string;
  hash: string;
  url: string;
}

export interface RefreshTokenListOptions {
  fetcher?: typeof fetch;
  storage?: Storage;
  cryptoSubtle?: SubtleCrypto;
  now?: () => number;
}

export function parseJsonTokenListPayload(chainId: number, value: unknown): Token[] | undefined;
export function getCachedJsonTokenList(chainId: number, storage?: Storage): Token[];
export function writeCachedJsonTokenList(chainId: number, hash: string, tokens: Token[], storage?: Storage): void;
export function refreshJsonTokenList(
  chainId: number,
  options?: RefreshTokenListOptions,
): Promise<Token[] | undefined>;
```

Implementation requirements:

- `parseJsonTokenListPayload()` 对合法空列表返回 `[]`，对任一 envelope/known-field/duplicate error 返回 `undefined`。
- 用 `Response.arrayBuffer()` 读取 payload，先检查 byte length，再用 `crypto.subtle.digest('SHA-256', bytes)` 校验 manifest hash，最后用 `TextDecoder` + `JSON.parse`。
- Manifest body 先限制为 128 KiB；payload 限制为 2 MiB。
- Manifest 也用 `arrayBuffer()` 读取并按原始 byte length 限制，再用 `TextDecoder` 解析；不要用 JavaScript string length 代替字节上限。
- Manifest request 使用 `{ cache: 'no-cache', signal }` 触发 HTTP revalidation；hashed payload 使用默认缓存语义和 abort signal。
- URL validator 只接受 `/token-list/<chainId>.<hash>.json` 精确格式。
- 通过 `AbortController` 给 manifest 和 payload 各设置 8 秒 timeout，并在 `finally` 清理 timer。
- 同 chain refresh Promise 存入 module-level `Map<number, Promise<Token[] | undefined>>`，完成后删除。
- 用可注入 clock 记录同 chain 最近完成状态：成功/未变化 60 秒内、失败 10 秒内直接回退缓存。
- active hash 相同且缓存可读时只请求 manifest，不重复下载 payload。
- 写缓存遵循 payload → active → cleanup old payload 的顺序。
- 如果 payload 写入后 active 写入失败，立即删除刚写入的新 payload；active 成功后扫描并删除该 chain 除新 hash 外的旧/orphan payload key。
- 缓存读取也重新验证 chain、地址、字段范围，不直接信任 `JSON.parse(raw) as Token[]`。
- Payload 顶层 `version` 必须与 manifest entry `version` 一致。
- `token-sort.ts` 把“后端原顺序”改成“基础列表原顺序”，不恢复旧 RouteFi backend 语义。

**Step 2: Run focused tests and verify GREEN**

```powershell
pnpm exec vitest run tests/unit/json-token-list.test.ts
```

Expected: PASS.

**Step 3: Commit**

```powershell
git add src/ecosystems/evm/domains/tokens/json-token-list.ts src/ecosystems/evm/domains/tokens/token-sort.ts tests/unit/json-token-list.test.ts
git commit -m "feat(tokens): add verified json token list cache"
```

### Task 3: Merge Cached And Refreshed Tokens Into The Registry

**Files:**

- Modify: `src/ecosystems/evm/domains/tokens/load-token-list.ts`
- Modify: `tests/unit/load-token-list.test.ts`

**Step 1: Add failing registry tests**

Test these exact boundaries:

- `loadTokenList(chainId)` returns common + cached JSON + custom.
- JSON cannot override a common token at the same address.
- Custom token cannot override common or JSON at the same address.
- `refreshTokenList(chainId)` returns the refreshed merged registry on success.
- Refresh failure returns merged registry from the previous cache.
- A valid empty remote list removes the old remote additions but keeps common + custom.

**Step 2: Run and verify RED**

```powershell
pnpm exec vitest run tests/unit/load-token-list.test.ts
```

Expected: FAIL because cached JSON merge and `refreshTokenList` do not exist.

**Step 3: Implement the loader boundary**

```ts
export function loadTokenList(chainId: number): Promise<Token[]>;
export function refreshTokenList(
  chainId: number,
  options?: RefreshTokenListOptions,
): Promise<Token[]>;
```

Use one private `buildLoadedTokenList(chainId, listedTokens)` helper so cached and refreshed paths share the same merge order. Do not duplicate common/custom merge rules in page components.

**Step 4: Run and verify GREEN**

```powershell
pnpm exec vitest run tests/unit/json-token-list.test.ts tests/unit/load-token-list.test.ts
```

Expected: PASS.

**Step 5: Commit**

```powershell
git add src/ecosystems/evm/domains/tokens/load-token-list.ts tests/unit/load-token-list.test.ts
git commit -m "feat(tokens): merge project json token list"
```

### Task 4: Keep Network Refresh Behind Lazy UI Boundaries

**Files:**

- Modify: `src/ecosystems/evm/features/swap/page/swap-token-list-runtime.ts`
- Modify: `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- Modify: `src/ecosystems/evm/features/liquidity/use-liquidity-token-registry.ts`
- Create: `tests/unit/swap-token-list-runtime.test.ts`
- Modify: `tests/unit/swap-page.test.tsx`
- Create or modify: `tests/unit/use-liquidity-token-registry.test.tsx`

**Step 1: Add failing lazy-boundary tests**

Verify:

- `swap-token-list-runtime` exports cached load and network refresh functions.
- Swap mount/chain change applies cached tokens but does not fetch `/token-list/manifest.json`。
- Opening either token selector triggers one refresh for the current chain。
- Closing/reopening or switching pay/receive selector inside the 60-second domain throttle window does not duplicate fetch。
- Advancing beyond the throttle window and reopening the selector performs manifest revalidation。
- Liquidity mount applies cache then refreshes once because the whole route is already lazy。

**Step 2: Run and verify RED**

```powershell
pnpm exec vitest run tests/unit/swap-token-list-runtime.test.ts tests/unit/swap-page.test.tsx tests/unit/use-liquidity-token-registry.test.tsx
```

Expected: FAIL on missing refresh export/behavior.

**Step 3: Implement the lazy flow**

- `swap-token-list-runtime.ts` delegates to `loadTokenList` and `refreshTokenList`。
- Preserve the existing Swap chain-change effect for cached loading。
- Call refresh only after `selectorSide !== null`; do not add a page-lifetime one-shot ref because the domain runtime owns 60-second success and 10-second failure throttling。
- After merge, use `refreshTokenFromList()` for selected token objects without changing user selection。
- Liquidity performs cached load and remote refresh in the existing effect with the same `ignore` cleanup guard。
- Rejections must be caught inside domain loader; page effects must not create unhandled promises。

**Step 4: Run and verify GREEN**

```powershell
pnpm exec vitest run tests/unit/swap-token-list-runtime.test.ts tests/unit/swap-page.test.tsx tests/unit/use-liquidity-token-registry.test.tsx tests/unit/load-token-list.test.ts
```

Expected: PASS.

**Step 5: Commit**

```powershell
git add src/ecosystems/evm/features/swap/page/swap-token-list-runtime.ts src/ecosystems/evm/features/swap/page/SwapPage.tsx src/ecosystems/evm/features/liquidity/use-liquidity-token-registry.ts tests/unit/swap-token-list-runtime.test.ts tests/unit/swap-page.test.tsx tests/unit/use-liquidity-token-registry.test.tsx
git commit -m "feat(tokens): refresh token list on demand"
```

### Task 5: Validate The Backend Handoff Without Shipping Production Fixtures

**Files:**

- Use and maintain: `docs/backend/static-json-data-backend-integration.md`
- Create: `tests/fixtures/token-list/manifest.json`
- Create: `tests/fixtures/token-list/56.payload.json`
- Create: `tests/unit/token-list-contract.test.ts`
- Must not create: `public/token-list/manifest.json`
- Must not create: `public/token-list/56.*.json`

**Step 1: Add contract fixtures**

Fixtures are test-only：链级 JSON fixture 使用合法空列表，token record 测试在 TypeScript 中动态生成格式正确的 dummy address，不写入任何生产 token 地址。测试在运行时对 fixture 原始字节计算 hash 并构造匹配的 manifest entry，因此陈旧的硬编码 hash 无法通过。

**Step 2: Add the contract test**

Verify:

- Fixture 与 frontend parser 在 schema、limits 和 URL/hash pattern 上一致；帮助文档的 header/publish rules 由本任务的人工 contract checklist 复核，不让单元测试解析 Markdown 文案。
- Exact fixture bytes produce the manifest hash accepted by the runtime。
- Payload parser returns the expected normalized `Token[]`。
- No production `/public/token-list/` fixture exists in the frontend build。

**Step 3: Run the contract test**

```powershell
pnpm exec vitest run tests/unit/token-list-contract.test.ts
```

Expected: PASS.

**Step 4: Backend integration gate**

After the backend exposes a staging data origin, run the PowerShell validation procedure in `docs/backend/static-json-data-backend-integration.md` against that origin. This is a read-only GET/HEAD check and must not depend on a connected wallet.

**Step 5: Commit**

```powershell
git add docs/backend/static-json-data-backend-integration.md tests/fixtures/token-list tests/unit/token-list-contract.test.ts
git commit -m "test(tokens): lock backend token list contract"
```

### Task 6: Update Active Docs, Verify And Archive

**Files:**

- Modify: `docs/backend-integration-check.md`
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify if measured values change: `docs/performance-budget.md`
- Modify: `docs/plans/README.md`
- Move after completion: `docs/plans/2026-06-30-w-json-token-list.md` → `docs/plans/archive/completed/2026-06-30-w-json-token-list.md`

**Step 1: Run focused tests**

```powershell
pnpm exec vitest run tests/unit/json-token-list.test.ts tests/unit/load-token-list.test.ts tests/unit/swap-token-list-runtime.test.ts tests/unit/swap-page.test.tsx tests/unit/use-liquidity-token-registry.test.tsx tests/unit/token-list-contract.test.ts
```

Expected: PASS.

**Step 2: Build and inspect the boundary**

```powershell
pnpm run build
if (Test-Path public/token-list) { throw 'production token-list fixtures must not be bundled by the frontend' }
rg -n 'token-list/manifest|w\.tokenList' dist/assets --glob 'App-*.js'
if ($LASTEXITCODE -eq 0) { throw 'token list runtime leaked into the first-screen App chunk' }
if ($LASTEXITCODE -gt 1) { exit $LASTEXITCODE }
```

Expected:

- Build succeeds。
- Frontend production assets do not contain built-in production token list data。
- Token list fetch/cache runtime stays outside `App-*.js` first-screen chunk。

**Step 3: Run the full gate**

```powershell
pnpm run check
```

Expected: unit tests, i18n, TypeScript, Vite build, production log and strict first-screen runtime checks pass.

**Step 4: Update docs and archive**

- Record the same-origin backend/CDN token list contract and frontend fallback behavior。
- Add the new loader/cache exports to `docs/frontend-reuse-guide.md`。
- Only update performance numbers if the fresh build changed them。
- Move this plan into `docs/plans/archive/completed/` only after code and backend contract tests pass。

**Step 5: Commit**

```powershell
git add docs/backend-integration-check.md docs/project-status.md docs/frontend-reuse-guide.md docs/performance-budget.md docs/plans/README.md docs/plans/2026-06-30-w-json-token-list.md docs/plans/archive/completed/2026-06-30-w-json-token-list.md
git commit -m "docs(tokens): record json token list integration"
```

---

## Final Acceptance Checklist

- [ ] Production token list is owned by the backend/content publishing pipeline, not committed under frontend `public/token-list/`。
- [ ] Every site domain exposes the same-origin `/token-list/manifest.json` and hashed payload path。
- [ ] Manifest hash is the SHA-256 of exact payload response bytes and is verified by the frontend。
- [ ] Hashed payload is published before manifest and is immutable。
- [ ] Payload contains only `address`、`symbol`、`name`、`decimals`、`logoUrl`。
- [ ] Native currency, risk, price, tags, extensions and imported state are absent from payload。
- [ ] Invalid envelope, token record, duplicate, oversize response or hash mismatch preserves the old active cache。
- [ ] Valid empty payload is distinguishable from invalid payload and may intentionally clear remote additions。
- [ ] Cache update follows payload → active → old-payload cleanup and does not accumulate stale hashes。
- [ ] Common tokens keep highest priority; custom token behavior and `w.customTokens.v1` remain unchanged。
- [ ] Manifest refresh does not block first screen or enter the App chunk。
- [ ] Swap refresh only begins after token selector opens; Liquidity refresh begins only after route load。
- [ ] Same-chain concurrent refreshes share one in-flight Promise。
- [ ] Same-chain refresh uses 60-second success/unchanged and 10-second failure throttling without becoming stale for the whole page session。
- [ ] Old RouteFi Java token API and cache namespace are not restored。
- [ ] Backend staging contract validation and `pnpm run check` pass before archive。
